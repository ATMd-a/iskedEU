import time
import dataclasses
from agents import subject_agent
from services.metrics import SYSTEM_METRICS, reset_metrics

from agents.faculty_agent import bid
from agents.subject_agent import SubjectAgent
from agents.room_agent import RoomAgent

from core.csp import CSP, ROTC_NSTP_CODES, PE_CODES
from core.heuristics import score_slot, COMPOUND_DAYS
from core.models import Assignment, TimeRange, to_tag_list
from core.builder import ordered_rooms_for_subject, ordered_faculty_for_subject


# A faculty member's teaching day (earliest start to latest end, on any one
# real weekday) shouldn't sprawl across the whole day -- e.g. a 7:00 start
# should be done by 15:00, not stretch to a 19:00 evening class with dead
# time in between. Soft preference like the GE/Major day-cluster rule
# above: _schedule_one's Step 3 tries hard to keep every faculty within
# this span, but falls back to violating it rather than manufacturing a
# fresh NO_FACULTY_AVAILABLE conflict when no compliant option exists.
FACULTY_MAX_DAY_SPAN_MINUTES = 8 * 60


# Each day pattern's operating window — how early a meeting can start and
# how late it can end. No class starts before 07:30 on any day; weekday
# patterns run until 20:00, Saturday/Sunday close earlier. Solo weekday
# codes (M/T/W/TH) are listed alongside their compound-pattern counterparts
# because the PE and 1-unit-subject once-a-week rules generate timeslots
# one solo day at a time (see get_timeslots_for_subject) -- without an
# entry here they'd silently fall back to generate_timeslots_for_day()'s
# default window instead of this one.
DAY_WINDOWS = {
    "MW": ("07:30", "20:00"),
    "TTH": ("07:30", "20:00"),
    "F": ("07:30", "20:00"),
    "M": ("07:30", "20:00"),
    "T": ("07:30", "20:00"),
    "W": ("07:30", "20:00"),
    "TH": ("07:30", "20:00"),
    "SAT": ("07:30", "18:00"),
    "SUN": ("07:30", "16:00"),
}

# MW/TTH meet on both constituent days each week; every other pattern meets
# once. This is what turns a subject's total weekly units into a per-meeting
# duration: units=3 on MW -> 1.5h x 2 meetings = 3h/week; units=3 on F ->
# one 3h sitting.
_MEETINGS_PER_WEEK = {"MW": 2, "TTH": 2, "F": 1, "SAT": 1, "SUN": 1}

_LUNCH_START_MIN = 12 * 60
_LUNCH_END_MIN = 13 * 60
_STEP_MINUTES = 30
_DEFAULT_UNITS = 3  # fallback for subjects with missing/zero units data

# Dwarfs score_slot()'s normal few-points range so a block's GE/Major day
# preference always wins the ordering, while remaining a soft preference
# (not a hard filter) -- the "wrong" day is still picked if it's ever the
# only option with a valid room+faculty. Applied per rank in the subject's
# day priority order (see _block_day_preference) -- the 1st-choice day costs
# 0, the 2nd-choice day costs this once, a 3rd-choice day costs it twice --
# so a block still fills its overflow onto its OWN second-favorite day
# before a flat, undifferentiated "any wrong day is equally bad" penalty
# would have let a same-scoring cross-department room win instead.
_DAY_CLUSTER_MISMATCH_PENALTY = 1000



def _time_to_minutes(t):
    h, m = map(int, t.split(":"))
    return h * 60 + m


def _minutes_to_time(m):
    return f"{m // 60:02d}:{m % 60:02d}"


def generate_timeslots_for_day(day_code, units):
    """
    Builds every candidate (day, start, end) slot for one day pattern where
    the meeting is exactly as long as the subject's units require it to be
    — not a fixed 1.5h/2h table lookup. A slot's length = (units hours,
    total per week) / (how many days that pattern meets per week), rounded
    to a clean 30-min boundary. Candidates are generated every 30 minutes
    across the pattern's operating window so score_slot() still has several
    real options to rank (time-of-day preference, gap minimization) — this
    only changes how long each candidate class runs, not the scheduler's
    ability to pick a good time for it.
    """
    meetings = _MEETINGS_PER_WEEK.get(day_code, 1)
    total_minutes = round((units or _DEFAULT_UNITS) * 60)
    per_meeting = max(_STEP_MINUTES, round(total_minutes / meetings / _STEP_MINUTES) * _STEP_MINUTES)

    window_start, window_end = DAY_WINDOWS.get(day_code, ("07:30", "20:00"))
    start_min = _time_to_minutes(window_start)
    end_min = _time_to_minutes(window_end)

    slots = []
    t = start_min
    while t + per_meeting <= end_min:
        slot_end = t + per_meeting
        # A meeting can't straddle the lunch break — it has to fit entirely
        # before or entirely after it.
        if not (t < _LUNCH_END_MIN and slot_end > _LUNCH_START_MIN):
            slots.append((day_code, _minutes_to_time(t), _minutes_to_time(slot_end)))
        t += _STEP_MINUTES
    return slots


def is_ge_subject(subject):
    return (subject.priority or "").strip().lower() == "ge"


# OJT/internship/practicum/apprenticeship-style subjects happen off-campus
# (a workplace, a ship, a field site), never in a department's own
# classrooms -- requires_scheduling=False is supposed to be set per-subject
# for exactly these, but that's a per-row Excel flag a real upload can get
# wrong (confirmed this session: AACE1A1/AACE1B1 "Art Apprenticeship",
# SBT412 "Apprenticeship/Shipboard Training" all had it left True, and kept
# generating permanent, unfixable conflicts run after run). Rather than
# trust the flag alone, also recognize the real-world keyword patterns
# this project's actual subject data uses for this category, so a future
# row with the same mistake is caught automatically instead of silently
# scheduling something that was never supposed to need a room at all.
_OFF_CAMPUS_NAME_KEYWORDS = (
    "ojt", "on-the-job", "on the job", "on-job-training",
    "internship", "intern ", "apprenticeship", "practicum",
    "field study", "fieldwork", "shipboard training",
)


def _is_off_campus_by_name(name):
    lowered = (name or "").strip().lower()
    return any(kw in lowered for kw in _OFF_CAMPUS_NAME_KEYWORDS)


def _subject_requires_scheduling(subject):
    # units<=0 belongs in this same gate, not treated as "missing" via
    # generate_timeslots_for_day's `units or _DEFAULT_UNITS` fallback --
    # that fallback only exists for a genuinely absent value, but Subject
    # objects always carry a real int (loader.py/admin_router.py coerce a
    # blank Excel cell to 0 already), so an explicit 0 silently became a
    # fabricated 3-hour slot that consumed a real room/faculty but never
    # counted against anyone's load (current_load += 0). Treated the same
    # as an off-campus subject: skip it entirely rather than inventing a
    # duration nobody actually assigned it.
    return subject.requires_scheduling and not _is_off_campus_by_name(subject.name) and subject.units > 0


# Subjects with their own hardcoded day rule (ROTC/NSTP's fixed Saturday
# slot, PE's once-a-week weekday rule, any 1-unit subject's once-a-week
# weekday rule) don't participate in the GE-day/Major-day split below --
# they already have a fixed day story of their own.
def _is_day_cluster_exempt(subject):
    return subject.code in ROTC_NSTP_CODES or subject.code in PE_CODES or subject.units == 1


def _block_day_preference(block_subjects):
    """
    A block whose curriculum mixes GE and Major subjects gets one weekday
    pattern reserved for GE and a different one reserved for Major, so the
    week reads as "a day full of GE, a day full of majors" -- a block with
    only one of the two categories (all-GE, or no GE at all) gets no
    preference here, i.e. full freedom across MW/TTH/F as before.

    Each category's value is a full priority order, not just a single
    favorite day: once a category's own day is full, overflow should land
    on the OTHER category's day next (within the same department's rooms --
    see the own-department-first search in _schedule_one) rather than
    jumping straight to Friday or another department's classroom. Friday is
    always last since it's nobody's preferred day.
    """
    clusterable = [s for s in block_subjects if _subject_requires_scheduling(s) and not _is_day_cluster_exempt(s)]
    has_ge = any(is_ge_subject(s) for s in clusterable)
    has_major = any(not is_ge_subject(s) for s in clusterable)
    if has_ge and has_major:
        return {"major": ["MW", "TTH", "F"], "ge": ["TTH", "MW", "F"]}
    return None


def _lecture_lab_pairs(block_subjects):
    """
    Detects lecture/lab pairs within one block's curriculum that share a
    base code, e.g. "ACHM1101" (lecture) + "ACHM1101L" (lab), or "HIS101" +
    "HIS101L" -- really one course split into two class types, so both
    halves must land with the same instructor. Returns a dict covering
    both directions ({lecture_code: lab_code, lab_code: lecture_code}) so
    whichever half is scheduled first can be looked up from the other.
    """
    codes = {s.code for s in block_subjects}
    pairs = {}
    for code in codes:
        if code.endswith("L") and len(code) > 1:
            base = code[:-1]
            if base in codes:
                pairs[code] = base
                pairs[base] = code
    return pairs


def get_timeslots_for_subject(subject, dept_config, pattern):
    """
    Returns allowed timeslots for a subject based on:
    - ROTC/NSTP hardcoded Saturday 7:30-12:00 (see ROTC_NSTP_CODES)
    - PE hardcoded once-a-week, full duration, weekday-only (see PE_CODES)
    - 1-unit subjects hardcoded to once-a-week, full 1-hour sitting
    - SAT/SUN override (secretary-marked subjects)
    - lecture/lab split pattern (admin-assigned)
    - standard fallback (MW + TTH + F)
    Every candidate's duration is derived from the subject's units (see
    generate_timeslots_for_day) rather than a fixed table, so a 3-unit
    subject always totals 3 hours/week and a 5-unit subject 5 hours/week,
    regardless of which day pattern it lands on.
    """
    code = subject.code
    subject_type = (subject.subject_type or "lecture").strip().lower()
    units = subject.units

    # NROTC/NSTP are a hardcoded special case, not the units-based duration
    # every other subject gets: they're mandated GE requirements taught as
    # one shared Saturday formation, always in exactly the same 7:30-12:00
    # window regardless of unit count -- see ROTC_NSTP_CODES in core/csp.py
    # for the matching room/block double-booking exemption that lets many
    # blocks' sections co-occur in the gym during that window.
    if code in ROTC_NSTP_CODES:
        return [("SAT", "07:30", "12:00")]

    # PE activity subjects (see PE_CODES in core/csp.py) are the second
    # hardcoded special case: exactly one meeting a week, the full
    # unit-derived duration in a single sitting -- never split across two
    # days like the standard MW/TTH compound patterns -- and only on a
    # weekday. generate_timeslots_for_day() already treats an unrecognized
    # day code as a single weekly meeting by default, so a solo "M"/"T"/
    # "W"/"TH"/"F" code naturally produces one full-duration slot per day
    # without needing any table changes.
    if code in PE_CODES:
        slots = []
        for day in ("M", "T", "W", "TH", "F"):
            slots.extend(generate_timeslots_for_day(day, units))
        return slots

    # Third hardcoded rule: any 1-unit subject meets exactly once a week
    # for the full hour, never split into two 30-min sittings. The
    # standard MW/TTH compound patterns below both meet twice a week, so
    # a 1-unit subject landing on one of them would otherwise get sliced
    # into two 30-min halves (1 unit = 60 min / 2 meetings = 30 min each)
    # instead of one real 1-hour class.
    if units == 1:
        slots = []
        for day in ("M", "T", "W", "TH", "F"):
            slots.extend(generate_timeslots_for_day(day, units))
        return slots

    sat_subjects = dept_config.get("saturday_subjects", [])
    sun_subjects = dept_config.get("sunday_subjects", [])

    # SAT/SUN overrides take priority over everything
    if code in sat_subjects:
        return generate_timeslots_for_day("SAT", units)
    if code in sun_subjects:
        return generate_timeslots_for_day("SUN", units)

    if pattern == "lecture_lab_split":
        is_lab = subject_type in ("laboratory", "lab")
        allowed_days = dept_config.get("lab_days", ["MW", "TTH", "F"]) if is_lab \
                       else dept_config.get("lecture_days", ["MW", "TTH", "F"])
    else:
        # standard — MW, TTH, F
        allowed_days = ["MW", "TTH", "F"]

    slots = []
    for day in allowed_days:
        slots.extend(generate_timeslots_for_day(day, units))
    return slots if slots else generate_timeslots_for_day("F", units)


def _faculty_day_span_violation(faculty, slot_time, state):
    """
    Would adding slot_time push this faculty's day span -- earliest start to
    latest end, on whichever real weekday(s) the slot touches -- beyond
    FACULTY_MAX_DAY_SPAN_MINUTES? Checked per real weekday (a slot on "MW"
    is checked against Monday's existing assignments and Wednesday's
    separately), same expansion csp.py's own availability check uses.
    """
    existing = state["faculty"].get(faculty.faculty_code, [])
    cand_days = set(COMPOUND_DAYS.get(slot_time.day, [slot_time.day]))
    cand_start, cand_end = _time_to_minutes(slot_time.start), _time_to_minutes(slot_time.end)

    for day in cand_days:
        day_start, day_end = cand_start, cand_end
        for a in existing:
            a_days = set(COMPOUND_DAYS.get(a.time.day, [a.time.day]))
            if day not in a_days:
                continue
            day_start = min(day_start, _time_to_minutes(a.time.start))
            day_end = max(day_end, _time_to_minutes(a.time.end))
        if day_end - day_start > FACULTY_MAX_DAY_SPAN_MINUTES:
            return True
    return False


def _schedule_one(block, subject, ordered_faculty, ordered_rooms, timeslots, state,
                   trace, conflicts, subject_dept, room_agent,
                   record_conflict=True, allow_cross_dept=True):
    """
    Room/timeslot first, faculty last: finds the best-scoring valid
    room+timeslot for this (block, subject) pair WITHOUT reference to any
    specific faculty member, then — only once that slot is fixed — picks
    the highest-utility faculty (specialization overlap + fair-load
    discount, same formula as before) who's actually free at that exact
    slot. On success, records it into `state` and returns the winning
    Assignment. Extracted so it can be reused for a plain single-block
    subject, a linked child scheduled independently, and a linked-pair GE
    merge attempt (called once against a transient combined-enrollment
    block) without duplicating this search three times.
    """
    # --- Step 1: who could even teach this subject, roster-wide? A cheap,
    # slot-independent fact — if nobody has the right specialization at
    # all, there's no point enumerating rooms/timeslots.
    bids = []
    for f in ordered_faculty:
        b = bid(f, subject)
        if b:
            bids.append(b)
            trace.append({
                "event": "BID_SUBMITTED",
                "block": block.block_code,
                "subject": subject.code,
                "faculty": f.faculty_code,
                "faculty_name": f.name,
                "utility": b["utility"],
                "rationale": b.get("rationale", "")
            })

    if not bids:
        if record_conflict:
            conflicts.append({
                "block": block.block_code,
                "subject": subject.code,
                "reason": "NO_BIDS"
            })
        return None

    # Cross-department teaching is allowed (ordered_faculty already includes
    # every department's roster), but a faculty member's own department must
    # always outrank an outsider regardless of utility score — an own-dept
    # bid, however marginal, is tried against every candidate slot before
    # any other-dept bid gets a turn. Only when no own-dept bidder can take
    # the subject (no bid at all, or none free at any valid slot) does an
    # other-dept faculty member ever end up teaching it.
    #
    # Contractual faculty get the same treatment one tier down: they exist
    # as backup capacity for when a regular (fulltime/part-time) bidder
    # isn't available, never as a preferred pick even if their utility
    # score would otherwise win. A Contractual bid is only ever tried
    # against a slot once every non-Contractual bid (own-dept or not) has
    # already failed CSP at that slot.
    #
    # A real institutional rule sits one tier below that: a Full-time
    # faculty member isn't genuinely full-time unless they carry at least
    # 18 units, so a Full-time bidder still under that floor is preferred
    # over an equally-ranked one who's already cleared it -- purely a
    # ranking nudge, same as the two tiers above it. It never removes a
    # bid, so a run still completes normally if there simply isn't enough
    # matching coursework to get everyone to 18.
    bids.sort(key=lambda x: (
        x["faculty"].dept_code == subject_dept,
        x["faculty"].type != "Contractual",
        x["faculty"].type == "Full-time" and x["faculty"].current_load < 18,
        x["utility"]
    ), reverse=True)

    # --- Step 2: enumerate every valid room+timeslot for this subject/block,
    # entirely independent of which faculty ends up teaching it. Scored the
    # same way as before (time-of-day preference, same-day gap avoidance).
    #
    # score_slot() never looks at the room, so two different rooms at the
    # identical time always tie on score -- today that tie is broken purely
    # by `ordered_rooms`'s own-dept-then-other-dept order, which says
    # nothing about room TYPE. Many rooms carry more than one capability
    # (e.g. a CS computer lab is tagged ["lab_room", "lecture_room"] since
    # it can host a lecture too), so a GE subject -- which only ever needs
    # "lecture_room" -- ties with, and under plain list order often loses
    # to, a hybrid lab room. A room's first tag is its PRIMARY purpose (see
    # dev_data: pure lecture rooms list only ["lecture_room"]; hybrid rooms
    # list ["lab_room", ...] first), so for a GE subject only, search
    # lecture-primary rooms before everything else -- this changes nothing
    # about score (so it can never outrank a genuinely better time/day) and
    # nothing about CSP eligibility, just which room wins a tie, with every
    # hybrid room still tried right after if no lecture-primary room works
    # out at any time.
    rooms_to_search = ordered_rooms
    if is_ge_subject(subject):
        rooms_to_search = sorted(
            ordered_rooms,
            key=lambda r: 0 if (to_tag_list(r.room_tag) or [""])[0].strip().lower() == "lecture_room" else 1
        )

    # A department's OWN rooms are searched to exhaustion -- every day
    # pattern (including the block's non-preferred day), every bidder, even
    # a faculty day-span-violating last resort -- before a single other
    # department's room is ever tried. Previously, own-vs-other-department
    # was only a tiebreak between two candidates that scored identically;
    # a cross-department room on the block's preferred day would then
    # legitimately outscore (and so win over) an own-department room on the
    # overflow day, which is exactly backwards from "use our own classrooms
    # first." Splitting the search into two hard tiers instead of one
    # scored list fixes that: cross-department rooms are only even
    # considered once every own-department option -- across every day --
    # has genuinely been exhausted.
    own_rooms = [r for r in rooms_to_search if r.dept_code == subject_dept]
    cross_rooms = [r for r in rooms_to_search if r.dept_code != subject_dept]

    day_pref = state["block_day_pref"].get(block.block_code)
    priority_order = day_pref["ge" if is_ge_subject(subject) else "major"] if day_pref else None

    def _day_rank_penalty(day):
        # Soft preference, not a hard filter: a slot on a lower-priority day
        # for this block's GE/Major split is still usable if it's ever the
        # best (or only) option -- this penalty just makes every
        # higher-priority day get tried first, since score_slot() sorts
        # ascending (lower = better) and this dwarfs its normal few-points
        # scoring range. Graduated by rank (0 for 1st choice, the penalty
        # once for 2nd choice, twice for 3rd, ...) rather than a flat
        # "wrong day" so a block fills its own overflow day before anything
        # else outranks it.
        if not priority_order:
            return 0
        rank = priority_order.index(day) if day in priority_order else len(priority_order)
        return rank * _DAY_CLUSTER_MISMATCH_PENALTY

    def _commit(faculty, room, slot_time, b, rationale):
        candidate = Assignment(
            faculty=faculty, subject=subject, room=room, time=slot_time, block=block
        )
        state["faculty"].setdefault(faculty.faculty_code, []).append(candidate)
        state["room"].setdefault(room.room_code, []).append(candidate)
        state["block"].setdefault(block.block_code, []).append(candidate)
        # Accumulate load for the rest of THIS run — previously never
        # updated, which silently neutered both the hard overload cap in
        # CSP.validate and the load-based bid discount, letting one
        # faculty member absorb far more than their fair share before
        # anyone else got a look-in.
        faculty.current_load += subject.units
        SYSTEM_METRICS["assignments"] += 1

        # Fired here (at actual commit time, with the real winner) rather
        # than at bid-sort time — the AI Insights panel renders this
        # event as fact, and under room-first ordering the highest
        # utility bidder isn't always who ends up with the slot.
        trace.append({
            "event": "CNP_WINNER_SELECTED",
            "block": block.block_code,
            "subject": subject.code,
            "faculty": faculty.faculty_code,
            "faculty_name": faculty.name,
            "utility": b["utility"],
            "rationale": rationale
        })
        return candidate

    def _search_rooms(room_list):
        """
        Builds and walks the scored candidate list for exactly this room
        pool (own-department or cross-department, never mixed -- see
        above). Returns (assignment_or_None, had_any_candidate_slot) so the
        caller can tell "no room/time at all worked in this tier" apart
        from "slots existed but no bidder was free for any of them", and
        combine that correctly across both tiers for the final conflict
        reason if every tier fails.
        """
        candidate_slots = []
        for room in room_list:
            if not room_agent.is_valid(room, subject, block, subject_dept):
                continue
            for day, start, end in timeslots:
                slot_time = TimeRange(day, start, end)
                valid, _ = CSP.validate_room_time(subject, room, block, slot_time, state)
                if not valid:
                    continue
                score = score_slot(
                    subject, room, slot_time,
                    state["block"].get(block.block_code, [])
                )
                score += _day_rank_penalty(slot_time.day)
                candidate_slots.append((score, room, slot_time))

        if not candidate_slots:
            return None, False

        candidate_slots.sort(key=lambda x: x[0])

        # Walk slots best-first, faculty utility-first, take the first
        # (room, time, faculty) combination that actually holds up AND
        # keeps this faculty's day compact. A combination that would blow a
        # faculty's day span is remembered as a fallback but not taken
        # immediately — every other slot/faculty pairing in THIS tier gets
        # first crack, so the span cap only actually gets violated when
        # nothing else in this department's own rooms works either.
        fallback = None
        for score, room, slot_time in candidate_slots:
            for b in bids:
                faculty = b["faculty"]
                valid, _ = CSP.validate_faculty(faculty, subject, slot_time, state)
                if not valid:
                    continue

                if _faculty_day_span_violation(faculty, slot_time, state):
                    if fallback is None:
                        fallback = (faculty, room, slot_time, b)
                    continue

                return _commit(faculty, room, slot_time, b, "highest utility available at the chosen slot, within day-span limit"), True

        if fallback is not None:
            faculty, room, slot_time, b = fallback
            return _commit(faculty, room, slot_time, b, "only option available — faculty day-span limit could not be kept"), True

        return None, True

    # --- Step 3: own department first, to exhaustion; another department's
    # rooms are only ever tried once every option above -- across every day
    # pattern and every bidder -- has genuinely failed. allow_cross_dept=False
    # (used for run_cnp's network-wide Pass 1 -- see below) stops here and
    # never even looks at cross_rooms, so a subject that fails its own
    # department's rooms doesn't grab another department's room before that
    # department has had its own first crack at every one of ITS subjects.
    result, own_had_slots = _search_rooms(own_rooms)
    if result:
        return result

    if not allow_cross_dept:
        if record_conflict:
            conflicts.append({
                "block": block.block_code,
                "subject": subject.code,
                "reason": "NO_VALID_SLOT" if not own_had_slots else "NO_FACULTY_AVAILABLE"
            })
        return None

    result, cross_had_slots = _search_rooms(cross_rooms)
    if result:
        return result

    if record_conflict:
        reason = "NO_VALID_SLOT" if not (own_had_slots or cross_had_slots) else "NO_FACULTY_AVAILABLE"
        conflicts.append({
            "block": block.block_code,
            "subject": subject.code,
            "reason": reason
        })
    return None


def _schedule_with_pairing(block, subject, paired_code, ordered_faculty, ordered_rooms, timeslots,
                            state, trace, conflicts, subject_dept, room_agent,
                            record_conflict=True, allow_cross_dept=True):
    """
    Schedules subject for block, honoring a lecture/lab pairing (see
    _lecture_lab_pairs) if this subject has a paired code and that other
    half has already been placed for this exact block: tries ONLY that
    same faculty member first, since a lecture and its lab are really one
    course and should be taught by the same instructor. Falls back to the
    normal full faculty pool if that specific person genuinely can't take
    the second half (already fully booked at every slot, etc.) rather than
    manufacturing a fresh conflict over it — same soft-preference/fallback
    pattern as the faculty day-span and GE/Major day-cluster rules above.
    """
    required_faculty = None
    if paired_code:
        for a in state["block"].get(block.block_code, []):
            if a.subject.code == paired_code:
                required_faculty = a.faculty
                break

    if required_faculty:
        result = _schedule_one(
            block, subject, [required_faculty], ordered_rooms, timeslots,
            state, trace, conflicts, subject_dept, room_agent, record_conflict=False,
            allow_cross_dept=allow_cross_dept
        )
        if result:
            return result

    return _schedule_one(
        block, subject, ordered_faculty, ordered_rooms, timeslots,
        state, trace, conflicts, subject_dept, room_agent,
        record_conflict=record_conflict, allow_cross_dept=allow_cross_dept
    )


def run_cnp(subjects, faculty_by_dept, rooms_by_dept, blocks, curricula, semester, dept_configs=None):

    print("START CNP")
    print(f"[run_cnp] subjects={len(subjects)} blocks={len(blocks)} curricula={len(curricula)} semester={semester}")

    # Thread-pool threads are reused across requests -- without this a run
    # could silently inherit stale counts left over from a previous,
    # unrelated run that happened to land on the same thread.
    reset_metrics()
    SYSTEM_METRICS["schedule_start"] = time.time()

    if dept_configs is None:
        dept_configs = {}

    subject_agent = SubjectAgent()
    room_agent = RoomAgent()

    assignments = []
    trace = []
    conflicts = []

    state = {
        "faculty": {},
        "room": {},
        "block": {},
        # Per-block day-pattern preference: {block_code: {"major": "MW", "ge": "TTH"}}
        # -- populated below, once per block, before any of its subjects are
        # scheduled. See _schedule_one()'s scoring step for how this is used.
        "block_day_pref": {}
    }

    PRIORITY_MAP = {
        "major": 1,
        "ge": 2,
        "elective": 3
    }

    subject_map = {s.code: s for s in subjects}
    filtered_curricula = [c for c in curricula if c.semester == semester]
    curriculum_map = {c.curriculum_code: c for c in filtered_curricula}

    # A child is always handled alongside its parent (below) so the two are
    # scheduled back-to-back regardless of list order — it never gets its
    # own top-level iteration.
    children_by_parent_code = {
        b.parent_block_code: b for b in blocks if b.is_linked_child and b.parent_block_code
    }

    # Per-block setup (curriculum lookup, day-pref, lecture/lab pairing,
    # ordered faculty/rooms) happens once per block and is stashed here,
    # keyed by block_code, so the two phases below can both reuse it
    # without recomputing or duplicating any of this.
    block_contexts = []

    for block in blocks:
        if block.is_linked_child:
            continue

        trace.append({
            "event": "BLOCK_START",
            "block": block.block_code,
            "curriculum": block.curriculum_code,
            "students": block.students
        })

        curriculum = curriculum_map.get(block.curriculum_code)

        if not curriculum:
            conflicts.append({
                "block": block.block_code,
                "reason": "CURRICULUM_NOT_FOUND"
            })
            continue

        block_subjects = []
        for code in curriculum.subject_codes:
            s = subject_map.get(code)
            if s:
                block_subjects.append(s)
            else:
                conflicts.append({
                    "block": block.block_code,
                    "subject": code,
                    "reason": "SUBJECT_NOT_FOUND"
                })

        block_subjects.sort(key=lambda s: PRIORITY_MAP.get((s.priority or "").lower(), 99))

        day_pref = _block_day_preference(block_subjects)
        if day_pref:
            state["block_day_pref"][block.block_code] = day_pref

        lecture_lab_pairs = _lecture_lab_pairs(block_subjects)

        subject_dept = block.dept_code
        dept_cfg = dept_configs.get(subject_dept, {})
        pattern = dept_cfg.get("pattern", "standard")

        ordered_rooms = ordered_rooms_for_subject(subject_dept, rooms_by_dept)
        ordered_faculty = ordered_faculty_for_subject(subject_dept, faculty_by_dept)

        child = children_by_parent_code.get(block.block_code)
        if child and day_pref:
            # The child is sometimes scheduled independently under its own
            # block_code (see below) rather than through the shared merge
            # attempt, which only registers the parent's code — register
            # the same preference under the child's code too so it isn't
            # left with no clustering at all in that fallback path.
            state["block_day_pref"][child.block_code] = day_pref

        # Looked up once per block (not per subject below) so checking
        # whether a given subject is shared with the child is a cheap
        # membership test instead of a dict lookup on every single
        # (block, subject) pair this block has.
        child_curriculum = curriculum_map.get(child.curriculum_code) if child else None

        block_contexts.append({
            "block": block, "block_subjects": block_subjects,
            "lecture_lab_pairs": lecture_lab_pairs, "subject_dept": subject_dept,
            "dept_cfg": dept_cfg, "pattern": pattern,
            "ordered_rooms": ordered_rooms, "ordered_faculty": ordered_faculty,
            "child": child, "child_curriculum": child_curriculum
        })

    # (block_code, subject.code) pairs already committed into `assignments`
    # -- lets _process_subject be called more than once for the same
    # subject (once per network-wide pass, see below) without ever
    # re-scheduling, and thus duplicating, a unit that already succeeded.
    done = set()

    def _process_subject(ctx, subject, allow_cross_dept, record_conflict, announce):
        block, child = ctx["block"], ctx["child"]
        ordered_faculty, ordered_rooms = ctx["ordered_faculty"], ctx["ordered_rooms"]
        subject_dept, dept_cfg, pattern = ctx["subject_dept"], ctx["dept_cfg"], ctx["pattern"]

        if not _subject_requires_scheduling(subject):
            # OJT, internships, practicums, field study — these don't
            # happen in a department's own classrooms, so there's
            # nothing to search a room/faculty/timeslot for. Skipped
            # entirely: not an assignment, not a conflict.
            if announce:
                trace.append({
                    "event": "SKIPPED_NO_SCHEDULING",
                    "block": block.block_code,
                    "subject": subject.code
                })
            return

        parent_done = (block.block_code, subject.code) in done
        child_done = child is None or (child.block_code, subject.code) in done
        if parent_done and child_done:
            # Already fully placed in an earlier pass -- nothing left to
            # retry for this (block, subject) pair.
            return

        if announce:
            subject_agent.announce(subject)
            trace.append({
                "event": "ANNOUNCE",
                "block": block.block_code,
                "subject": subject.code,
                "priority": subject.priority
            })

        # get allowed timeslots for this subject
        timeslots = get_timeslots_for_subject(subject, dept_cfg, pattern)

        # Merge eligibility used to be "GE only" (GE subjects are common
        # to every curriculum by nature, so no explicit check was needed).
        # Opened up to ANY subject now, GE or Major — the one thing that
        # must still hold is that the CHILD's own curriculum actually
        # requires this subject too, not just the parent's. Without that
        # check, two linked blocks from different programs would get
        # merged into the same room for a major subject the child block
        # never signed up to learn. Only attempted while NEITHER half has
        # been placed yet -- once either half is already committed
        # (independently, from an earlier pass), merging now would
        # double-book it.
        child_needs_subject = ctx["child_curriculum"] and subject.code in ctx["child_curriculum"].subject_codes
        if child and child_needs_subject and not parent_done and not child_done:
            # Try one shared section covering both groups' combined
            # enrollment before falling back to scheduling them apart.
            merged_block = dataclasses.replace(block, students=block.students + child.students)
            merged_candidate = _schedule_one(
                merged_block, subject, ordered_faculty, ordered_rooms, timeslots,
                state, trace, conflicts, subject_dept, room_agent,
                record_conflict=False, allow_cross_dept=allow_cross_dept
            )
            if merged_candidate:
                parent_assignment = dataclasses.replace(
                    merged_candidate, block=block, merged_block_code=child.block_code
                )
                child_assignment = dataclasses.replace(
                    merged_candidate, block=child, merged_block_code=block.block_code
                )
                assignments.append(parent_assignment)
                assignments.append(child_assignment)
                # The merge search only registered the parent's block
                # code as busy at this slot (merged_block shares the
                # parent's block_code) — register the child's too, so a
                # later subject can't double-book it at the same time.
                state["block"].setdefault(child.block_code, []).append(child_assignment)
                done.add((block.block_code, subject.code))
                done.add((child.block_code, subject.code))
                return
            # No room fit the combined headcount — fall through and
            # schedule parent and child independently, same as Major.

        # Major (or any non-GE subject), or a GE merge that didn't fit:
        # parent and child are scheduled completely independently. Each
        # half is skipped here if an earlier pass already placed it.
        paired_code = ctx["lecture_lab_pairs"].get(subject.code)
        if not parent_done:
            result = _schedule_with_pairing(
                block, subject, paired_code, ordered_faculty, ordered_rooms, timeslots,
                state, trace, conflicts, subject_dept, room_agent,
                record_conflict=record_conflict, allow_cross_dept=allow_cross_dept
            )
            if result:
                assignments.append(result)
                done.add((block.block_code, subject.code))

        if child and not child_done:
            child_result = _schedule_with_pairing(
                child, subject, paired_code, ordered_faculty, ordered_rooms, timeslots,
                state, trace, conflicts, subject_dept, room_agent,
                record_conflict=record_conflict, allow_cross_dept=allow_cross_dept
            )
            if child_result:
                assignments.append(child_result)
                done.add((child.block_code, subject.code))

    # NROTC/NSTP go first, across EVERY block in the run, before any other
    # subject anywhere gets a turn -- not just ahead of Major/GE within
    # their own block. Each department typically has exactly one
    # Contractual faculty member qualified for these (military_science/
    # nstp), and per this project's own convention that same person is
    # also the department's catch-all backup for every other narrow-
    # specialization subject. If that shared capacity were claimed block
    # by block in the normal single pass, an earlier block's unrelated
    # subjects (which only that same person could also cover) could
    # exhaust their load before a later block's mandatory, hardcoded-
    # Saturday NROTC/NSTP session ever got a turn -- reserving it
    # network-wide first, in its own pass, fixes that. It's exempt from
    # the own-department-first split below -- it's a shared formation, not
    # ordinary classroom competition, so cross-dept is always allowed.
    for ctx in block_contexts:
        for subject in ctx["block_subjects"]:
            if subject.code in ROTC_NSTP_CODES:
                _process_subject(ctx, subject, allow_cross_dept=True, record_conflict=True, announce=True)

    # Everything else gets two network-wide passes, not one:
    #
    # Pass 1 -- every department, every block, every subject, restricted to
    # ONLY that subject's own department's rooms. A subject that can't fit
    # anywhere in its own rooms is left unresolved here rather than
    # immediately spilling into another department's room -- so a
    # department whose blocks happen to be processed later still gets a
    # genuinely fair first shot at its own classrooms, instead of losing
    # them to an earlier department's overflow.
    #
    # Pass 2 -- only the subjects still unresolved after EVERY department
    # has had that full first shot get to borrow another department's
    # room, and only now are real conflicts recorded. This is what makes
    # cross-department room sharing a true last resort network-wide,
    # rather than merely a last resort for whichever department happened
    # to be scheduled first.
    for ctx in block_contexts:
        for subject in ctx["block_subjects"]:
            if subject.code not in ROTC_NSTP_CODES:
                _process_subject(ctx, subject, allow_cross_dept=False, record_conflict=False, announce=True)

    for ctx in block_contexts:
        for subject in ctx["block_subjects"]:
            if subject.code not in ROTC_NSTP_CODES:
                _process_subject(ctx, subject, allow_cross_dept=True, record_conflict=True, announce=False)

    SYSTEM_METRICS["schedule_end"] = time.time()

    runtime = round(SYSTEM_METRICS["schedule_end"] - SYSTEM_METRICS["schedule_start"], 3)

    print("END CNP")

    return assignments, trace, conflicts, {
        "runtime_seconds": runtime,
        "assignments": SYSTEM_METRICS["assignments"],
        "conflicts": len(conflicts),
        "bids": SYSTEM_METRICS["bids"],
        "csp_checks": SYSTEM_METRICS["csp_checks"]
    }
