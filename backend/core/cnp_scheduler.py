import time
import dataclasses
from agents import subject_agent
from services.metrics import SYSTEM_METRICS, reset_metrics

from agents.faculty_agent import bid
from agents.subject_agent import SubjectAgent
from agents.room_agent import RoomAgent

from core.csp import CSP, ROTC_NSTP_CODES, PE_CODES
from core.heuristics import score_slot, COMPOUND_DAYS
from core.models import Assignment, TimeRange, to_tag_list, generate_section_code
from core.builder import ordered_rooms_for_subject, ordered_faculty_for_subject


# Soft cap on how long a faculty's teaching day can span (prefer compact days).
FACULTY_MAX_DAY_SPAN_MINUTES = 8 * 60


# Each day pattern's earliest start / latest end.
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

# How many times per week each day pattern meets.
_MEETINGS_PER_WEEK = {"MW": 2, "TTH": 2, "F": 1, "SAT": 1, "SUN": 1}

_LUNCH_START_MIN = 12 * 60
_LUNCH_END_MIN = 13 * 60
_STEP_MINUTES = 30
_DEFAULT_UNITS = 3  # fallback for missing/zero units

# Soft penalty for landing on a block's non-preferred GE/Major day, scaled by preference rank.
_DAY_CLUSTER_MISMATCH_PENALTY = 1000



def _time_to_minutes(t):
    h, m = map(int, t.split(":"))
    return h * 60 + m


def _minutes_to_time(m):
    return f"{m // 60:02d}:{m % 60:02d}"


def generate_timeslots_for_day(day_code, units):
    """Builds every candidate (day, start, end) slot for one day pattern, sized from the subject's units."""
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
        # must not straddle lunch
        if not (t < _LUNCH_END_MIN and slot_end > _LUNCH_START_MIN):
            slots.append((day_code, _minutes_to_time(t), _minutes_to_time(slot_end)))
        t += _STEP_MINUTES
    return slots


def is_ge_subject(subject):
    return (subject.priority or "").strip().lower() == "ge"


# Keyword fallback for off-campus subjects (OJT, internships, etc) that got requires_scheduling=True by mistake.
_OFF_CAMPUS_NAME_KEYWORDS = (
    "ojt", "on-the-job", "on the job", "on-job-training",
    "internship", "intern ", "apprenticeship", "practicum",
    "field study", "fieldwork", "shipboard training",
)


def _is_off_campus_by_name(name):
    lowered = (name or "").strip().lower()
    return any(kw in lowered for kw in _OFF_CAMPUS_NAME_KEYWORDS)


def _subject_requires_scheduling(subject):
    # also skips off-campus subjects and ones with 0 units
    return subject.requires_scheduling and not _is_off_campus_by_name(subject.name) and subject.units > 0


# Subjects with their own hardcoded day rule (ROTC/NSTP, PE, 1-unit) are exempt from the GE/Major day split.
def _is_day_cluster_exempt(subject):
    return subject.code in ROTC_NSTP_CODES or subject.code in PE_CODES or subject.units == 1


def _block_day_preference(block_subjects):
    """For a block mixing GE and Major subjects, returns a preferred day-priority order for each category."""
    clusterable = [s for s in block_subjects if _subject_requires_scheduling(s) and not _is_day_cluster_exempt(s)]
    has_ge = any(is_ge_subject(s) for s in clusterable)
    has_major = any(not is_ge_subject(s) for s in clusterable)
    if has_ge and has_major:
        return {"major": ["MW", "TTH", "F"], "ge": ["TTH", "MW", "F"]}
    return None


def _lecture_lab_pairs(block_subjects):
    """Maps lecture/lab code pairs (e.g. "HIS101" <-> "HIS101L") both ways, so they share an instructor."""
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
    """Returns allowed timeslots for a subject: ROTC/NSTP, PE, 1-unit, SAT/SUN override, lecture/lab split, or standard MW/TTH/F."""
    code = subject.code
    subject_type = (subject.subject_type or "lecture").strip().lower()
    units = subject.units

    # ROTC/NSTP: fixed Saturday formation, same window regardless of units.
    if code in ROTC_NSTP_CODES:
        return [("SAT", "07:30", "12:00")]

    # PE: once a week, full duration, weekday only.
    if code in PE_CODES:
        slots = []
        for day in ("M", "T", "W", "TH", "F"):
            slots.extend(generate_timeslots_for_day(day, units))
        return slots

    # 1-unit subjects: once a week, full hour, not split across MW/TTH.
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

AUTO_MERGE_ENABLED = True
AUTO_MERGE_MAX_STUDENTS = 40
def _schedule_one(block, subject, ordered_faculty, ordered_rooms, timeslots, state,
                   trace, conflicts, subject_dept, room_agent,
                   record_conflict=True, allow_cross_dept=True):
    """Finds the best room+timeslot for (block, subject), then the highest-utility free faculty for it."""
    # Step 1: who could teach this subject at all.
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

    # Rank bids: own-department first, then non-Contractual, then Full-time under 18 units, then utility.
    bids.sort(key=lambda x: (
        x["faculty"].dept_code == subject_dept,
        x["faculty"].type != "Contractual",
        x["faculty"].type == "Full-time" and x["faculty"].current_load < 18,
        x["utility"]
    ), reverse=True)

    # Step 2: enumerate valid room+timeslot candidates. For GE subjects, try lecture-primary rooms before hybrid ones.
    rooms_to_search = ordered_rooms
    if is_ge_subject(subject):
        rooms_to_search = sorted(
            ordered_rooms,
            key=lambda r: 0 if (to_tag_list(r.room_tag) or [""])[0].strip().lower() == "lecture_room" else 1
        )

    # Own-department rooms are tried to exhaustion before any cross-department room.
    own_rooms = [r for r in rooms_to_search if r.dept_code == subject_dept]
    cross_rooms = [r for r in rooms_to_search if r.dept_code != subject_dept]

    day_pref = state["block_day_pref"].get(block.block_code)
    priority_order = day_pref["ge" if is_ge_subject(subject) else "major"] if day_pref else None

    def _day_rank_penalty(day):
        # Graduated penalty by day-preference rank (0 for 1st choice, etc).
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
        faculty.current_load += subject.units
        SYSTEM_METRICS["assignments"] += 1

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
        """Walks the scored candidate list for one room pool. Returns (assignment_or_None, had_any_candidate_slot)."""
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

        # Best slot + highest-utility faculty first; day-span violations held as last-resort fallback.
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

    # Step 3: own department first; cross-department only if allow_cross_dept and own rooms are exhausted.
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
    """Schedules subject for block, preferring the same faculty as its lecture/lab pair, then falling back to the full pool."""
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

    reset_metrics()
    SYSTEM_METRICS["schedule_start"] = time.time()

    if dept_configs is None:
        dept_configs = {}

    subject_agent = SubjectAgent()
    room_agent = RoomAgent()

    assignments = []
    trace = []
    conflicts = []
    used_section_codes = set()

    state = {
        "faculty": {},
        "room": {},
        "block": {},
        "block_day_pref": {}  # {block_code: {"major": "MW", "ge": "TTH"}}
    }

    PRIORITY_MAP = {
        "major": 1,
        "ge": 2,
        "elective": 3
    }

    subject_map = {s.code: s for s in subjects}
    filtered_curricula = [c for c in curricula if c.semester == semester]
    curriculum_map = {c.curriculum_code: c for c in filtered_curricula}

    # Children are handled alongside their parent, not as their own top-level iteration.
    children_by_parent_code = {
        b.parent_block_code: b for b in blocks if b.is_linked_child and b.parent_block_code
    }

    # Per-block setup, computed once and reused across both passes below.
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
            state["block_day_pref"][child.block_code] = day_pref

        child_curriculum = curriculum_map.get(child.curriculum_code) if child else None

        block_contexts.append({
            "block": block, "block_subjects": block_subjects,
            "lecture_lab_pairs": lecture_lab_pairs, "subject_dept": subject_dept,
            "dept_cfg": dept_cfg, "pattern": pattern,
            "ordered_rooms": ordered_rooms, "ordered_faculty": ordered_faculty,
            "child": child, "child_curriculum": child_curriculum
        })

    # (block_code, subject.code) pairs already scheduled, across passes.
    done = set()

    def _process_subject(ctx, subject, allow_cross_dept, record_conflict, announce):
        block, child = ctx["block"], ctx["child"]
        ordered_faculty, ordered_rooms = ctx["ordered_faculty"], ctx["ordered_rooms"]
        subject_dept, dept_cfg, pattern = ctx["subject_dept"], ctx["dept_cfg"], ctx["pattern"]

        if not _subject_requires_scheduling(subject):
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

        # Try a merged section if the child's curriculum also requires this subject and neither half is placed yet.
        child_needs_subject = ctx["child_curriculum"] and subject.code in ctx["child_curriculum"].subject_codes
        if child and child_needs_subject and not parent_done and not child_done:
            merged_block = dataclasses.replace(block, students=block.students + child.students)
            merged_candidate = _schedule_one(
                merged_block, subject, ordered_faculty, ordered_rooms, timeslots,
                state, trace, conflicts, subject_dept, room_agent,
                record_conflict=False, allow_cross_dept=allow_cross_dept
            )
            if merged_candidate:
                section_code = generate_section_code(used_section_codes)
                used_section_codes.add(section_code)
                parent_assignment = dataclasses.replace(
                    merged_candidate, block=block, merged_block_code=child.block_code, section_code=section_code
                )
                child_assignment = dataclasses.replace(
                    merged_candidate, block=child, merged_block_code=block.block_code, section_code=section_code
                )
                assignments.append(parent_assignment)
                assignments.append(child_assignment)
                state["block"].setdefault(child.block_code, []).append(child_assignment)
                done.add((block.block_code, subject.code))
                done.add((child.block_code, subject.code))
                return
            # merge didn't fit — fall through to scheduling independently

                # No linked child (or it didn't fit): try to share this subject with another unlinked block that also needs it.
        if (AUTO_MERGE_ENABLED and not parent_done and child is None
                and not ctx["lecture_lab_pairs"].get(subject.code)):
            candidates = []
            for other in block_contexts:
                ob = other["block"]
                if (ob.block_code == block.block_code or other["child"] is not None
                        or ob.dept_code != block.dept_code #this is for cross-department auto-merge, which is not allowed
                        or (ob.block_code, subject.code) in done # this block already has this subject scheduled
                        or other["lecture_lab_pairs"].get(subject.code)
                        or block.students + ob.students > AUTO_MERGE_MAX_STUDENTS
                        or not any(s.code == subject.code for s in other["block_subjects"])):
                    continue
                # prefer same program, then same year level, then the smallest block
                candidates.append((ob.program != block.program, ob.year_level != block.year_level, ob.students, ob.block_code, ob))
            candidates.sort(key=lambda c: c[:4])

            for *_, partner in candidates:
                merged_block = dataclasses.replace(block, students=block.students + partner.students)
                own_list = state["block"].get(block.block_code, [])
                partner_list = state["block"].get(partner.block_code, [])
                # while testing slots, the merged block is busy whenever EITHER block already has class
                state["block"][block.block_code] = own_list + partner_list
                try:
                    merged_candidate = _schedule_one(
                        merged_block, subject, ordered_faculty, ordered_rooms, timeslots,
                        state, trace, conflicts, subject_dept, room_agent,
                        record_conflict=False, allow_cross_dept=allow_cross_dept
                    )
                finally:
                    state["block"][block.block_code] = own_list
                if not merged_candidate:
                    continue
                section_code = generate_section_code(used_section_codes)
                used_section_codes.add(section_code)
                parent_assignment = dataclasses.replace(
                    merged_candidate, block=block, merged_block_code=partner.block_code, section_code=section_code
                )
                partner_assignment = dataclasses.replace(
                    merged_candidate, block=partner, merged_block_code=block.block_code, section_code=section_code
                )
                assignments.append(parent_assignment)
                assignments.append(partner_assignment)
                own_list.append(parent_assignment)
                state["block"].setdefault(partner.block_code, []).append(partner_assignment)
                done.add((block.block_code, subject.code))
                done.add((partner.block_code, subject.code))
                trace.append({
                    "event": "AUTO_MERGED",
                    "block": block.block_code,
                    "merged_with": partner.block_code,
                    "subject": subject.code,
                    "section_code": section_code
                })
                return

        paired_code = ctx["lecture_lab_pairs"].get(subject.code)
        if not parent_done:
            result = _schedule_with_pairing(
                block, subject, paired_code, ordered_faculty, ordered_rooms, timeslots,
                state, trace, conflicts, subject_dept, room_agent,
                record_conflict=record_conflict, allow_cross_dept=allow_cross_dept
            )
            if result:
                section_code = generate_section_code(used_section_codes)
                used_section_codes.add(section_code)
                assignments.append(dataclasses.replace(result, section_code=section_code))
                done.add((block.block_code, subject.code))

        if child and not child_done:
            child_result = _schedule_with_pairing(
                child, subject, paired_code, ordered_faculty, ordered_rooms, timeslots,
                state, trace, conflicts, subject_dept, room_agent,
                record_conflict=record_conflict, allow_cross_dept=allow_cross_dept
            )
            if child_result:
                section_code = generate_section_code(used_section_codes)
                used_section_codes.add(section_code)
                assignments.append(dataclasses.replace(child_result, section_code=section_code))
                done.add((child.block_code, subject.code))

    # NROTC/NSTP scheduled first, network-wide, before that shared faculty capacity gets claimed by other subjects.
    for ctx in block_contexts:
        for subject in ctx["block_subjects"]:
            if subject.code in ROTC_NSTP_CODES:
                _process_subject(ctx, subject, allow_cross_dept=True, record_conflict=True, announce=True)

    # Pass 1: every subject, own-department rooms only (no conflicts recorded yet).
    for ctx in block_contexts:
        for subject in ctx["block_subjects"]:
            if subject.code not in ROTC_NSTP_CODES:
                _process_subject(ctx, subject, allow_cross_dept=False, record_conflict=False, announce=True)

    # Pass 2: remaining subjects may borrow another department's room; conflicts recorded.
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
