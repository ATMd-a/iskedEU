from services.metrics import SYSTEM_METRICS
from core.models import to_tag_list

DEBUG = False

# NROTC/NSTP are a special case: mandated GE requirements taught as one
# shared Saturday formation in the gym, not per-block individual classes --
# many different blocks' sections are expected to occupy the same gym rooms
# at the same time, so room/block double-booking is intentionally not
# enforced for these four codes (see get_timeslots_for_subject() in
# cnp_scheduler.py for the matching Saturday 7:30-12:00 time pin).
ROTC_NSTP_CODES = {"NROTC1", "NROTC2", "NSTP1", "NSTP2"}

# Physical Education activity subjects (GE PE01-04 family plus BSED's
# practical PEH/court/pool/gym courses) are a second special case: they
# must meet exactly once a week -- the full unit-derived duration in one
# sitting, never split across two days like the MW/TTH compound patterns
# -- and only on a weekday (never Saturday, unlike ROTC/NSTP). See
# get_timeslots_for_subject() in cnp_scheduler.py.
PE_CODES = {
    "PE001", "PE002", "PE003", "PE003A", "PE004", "PE01", "PE02", "PE03", "PE04", "PE04A",
    "PE103", "PE104", "PE2",
    "PEH101", "PEH102", "PEH103", "PEH105", "PEH107", "PEH108", "PEH109", "PEH1A1",
}

def check_room_access(subject, room):
    if subject.dept_code == room.dept_code:
        return True

    if room.allow_cross_dept:
        return True

    return False


def _to_minutes(t):
    h, m = map(int, t.split(":"))
    return h * 60 + m


_COMPOUND_DAYS = {
    "MW": ["M", "W"],
    "TTH": ["T", "TH"],
    "F": ["F"],
    "SAT": ["SAT"],
    "SUN": ["SUN"],
}


def _avail_covers_slot(faculty_availability, slot):
    # A class slot's day code is a fixed meeting pattern: MW always means
    # "meets Monday AND Wednesday," TTH always means "meets Tuesday AND
    # Thursday." Faculty availability is entered per individual day (M, T,
    # W, TH, F, SAT, SUN), since one faculty member's free hours can
    # genuinely differ day to day. To satisfy a compound slot, the faculty
    # needs a matching window on EVERY individual day in that pattern — not
    # a string match against the compound code itself, which single-day
    # entries could never pass.
    required_days = _COMPOUND_DAYS.get(slot.day, [slot.day])
    s_start = _to_minutes(slot.start)
    s_end = _to_minutes(slot.end)

    for req_day in required_days:
        covered = False
        for avail in faculty_availability:
            if avail.day.strip().upper() != req_day:
                continue
            a_start = _to_minutes(avail.start)
            a_end = _to_minutes(avail.end)
            # Allow ±30 min tolerance on start boundary, exact on end
            if a_start <= s_start + 30 and a_end >= s_end:
                covered = True
                break
        if not covered:
            return False
    return True


class CSP:

    @staticmethod
    def time_overlap(a_start, a_end, b_start, b_end):
        return not (b_end <= a_start or b_start >= a_end)

    @staticmethod
    def within(a_start, a_end, b_start, b_end):
        return a_start <= b_start and a_end >= b_end

    @staticmethod
    def same_time(t1, t2):
        # Day codes aren't always directly comparable: "MW" (Mon+Wed) and a
        # solo "W" (the PE once-a-week rule can produce this) both cover
        # Wednesday but compare unequal as strings, which let a block get
        # double-booked with an MW class and a same-time Wednesday-only
        # class without either double-booking check ever catching it.
        # Expand both to their real calendar days first and check for any
        # shared day, same as faculty availability matching already does.
        days1 = set(_COMPOUND_DAYS.get(t1.day, [t1.day]))
        days2 = set(_COMPOUND_DAYS.get(t2.day, [t2.day]))
        return bool(days1 & days2) and not (t1.end <= t2.start or t1.start >= t2.end)

    @staticmethod
    def validate_faculty(faculty, subject, time, state):
        """
        The faculty-dependent half of the old single validate() — specialization,
        availability, overload, faculty double-booking. Kept as its own
        function (not folded into a "only called from the scheduler's
        faculty-last step" assumption) because backend/services/schedule_apply.py
        calls this directly for a human-picked faculty name with no prior
        bid()-style specialization gate — the specialization check here is
        load-bearing for that path, not a redundant safety net.
        """
        SYSTEM_METRICS["csp_checks"] += 1

        f = faculty
        s = subject
        t = time
        faculty_sched = state["faculty"]

        # 1. faculty specialization — only enforced when the SUBJECT actually
        # requires one. Most subjects (general ed, core courses) have no
        # specialization tag at all — that means "any qualified faculty is
        # fine," not "impossible to satisfy." An empty requirement list must
        # never be treated as a requirement of zero overlap.
        # Secretary-assigned subjects (Faculty.assigned_subjects) bypass
        # just this one check -- a deliberate human priority override --
        # every other hard constraint below still applies in full.
        if s.code not in (f.assigned_subjects or []):
            subject_set = set(x.lower() for x in to_tag_list(s.specializations))
            if subject_set:
                faculty_set = set(x.lower() for x in to_tag_list(f.specialization))
                if not faculty_set & subject_set:
                    if DEBUG: print("FAIL: specialization")
                    return False, "faculty-subject mismatch"

        # 2. faculty availability (range check) -- skipped for NROTC/NSTP,
        # same reasoning as the double-booking bypasses below: the real
        # faculty data in this system was entered as Monday-Friday teaching
        # availability, which was never meant to describe a mandated
        # Saturday ROTC/NSTP formation. Treated as a separate institutional
        # commitment a qualified specialist is drafted for regardless of
        # their declared weekday calendar, not a slot they need to have
        # personally cleared.
        if s.code not in ROTC_NSTP_CODES:
            if f.availability and not _avail_covers_slot(f.availability, t):
                return False, "faculty unavailable"

        # 3. overload
        if f.current_load + s.units > f.max_load:
            if DEBUG: print("FAIL: overload")
            return False, "overload"

        # 4. faculty double booking (fast, indexed) -- skipped for
        # NROTC/NSTP, same reasoning as the room/block bypass in
        # validate_room_time(): one instructor is expected to be the
        # instructor-of-record for many blocks joining the same shared
        # Saturday formation at once, not one block per faculty. The
        # overload check above still applies, so a faculty's max_load
        # naturally caps how many blocks can join their section.
        if s.code not in ROTC_NSTP_CODES:
            for a in faculty_sched.get(f.faculty_code, []):
                if CSP.same_time(a.time, t):
                    if DEBUG: print("FAIL: faculty double booking")
                    return False, "faculty double booked"

        return True, "valid"

    @staticmethod
    def validate_room_time(subject, room, block, time, state):
        """
        The faculty-independent half of the old single validate() — room
        tag, room capacity, lab rule, room double-booking, block
        double-booking. Usable to enumerate valid room/timeslot candidates
        before any specific faculty is known.
        """
        SYSTEM_METRICS["csp_checks"] += 1

        s = subject
        r = room
        b = block
        t = time
        room_sched = state["room"]
        block_sched = state["block"]

        # 1. room must match subject tag — only enforced when the subject
        # actually requires one (e.g. "lab"). A subject with no room_tags
        # can be held in any suitable room.
        subject_room_set = set(x.lower() for x in to_tag_list(s.room_tags))
        if subject_room_set:
            room_set = set(x.lower() for x in to_tag_list(r.room_tag))
            if not room_set & subject_room_set:
                if DEBUG:
                    print(f"FAIL: room tag | subject={s.code} needs={s.room_tags} room={r.name} has={r.room_tag}")
                return False, "room not suitable"

        # 2. room capacity
        if r.capacity < b.students:
            if DEBUG: print("FAIL: room capacity")
            return False, "room too small"

        # 3. lab rule -- real data only ever uses "lecture"/"laboratory" as
        # subject_type (confirmed against every dev_data subject sheet),
        # never the bare string "lab", and real room tags are "lab_room"/
        # "lecture_room", never bare "lab" either -- so the old
        # `s.subject_type == "lab" and "lab" not in r.room_tag` check here
        # was dead code on BOTH sides, it could never fire against real
        # data. cnp_scheduler.py's own get_timeslots_for_subject already
        # gets the subject_type side right (`subject_type in ("laboratory",
        # "lab")`) -- match that here, and check the real "lab_room" tag
        # through to_tag_list like every other tag check in this function.
        if (s.subject_type or "").strip().lower() in ("laboratory", "lab") \
                and "lab_room" not in set(x.lower() for x in to_tag_list(r.room_tag)):
            if DEBUG: print("FAIL: invalid lab room")
            return False, "invalid lab room"

        # 4. room double booking (fast, indexed) -- skipped for NROTC/NSTP,
        # which are expected to co-occur with other blocks' sections in the
        # same gym at the same time (see ROTC_NSTP_CODES above).
        if s.code not in ROTC_NSTP_CODES:
            for a in room_sched.get(r.room_code, []):
                if CSP.same_time(a.time, t):
                    if DEBUG: print("FAIL: room double booked")
                    return False, "room double booked"

            # 5. block double booking (fast, indexed)
            for a in block_sched.get(b.block_code, []):
                if CSP.same_time(a.time, t):
                    if DEBUG: print("FAIL: block double booked")
                    return False, "block double booked"

        # 6. room-side subject whitelist — a shared-use venue (e.g. a gym)
        # can restrict itself to only certain subject codes, independent of
        # whatever room_tags the subject itself requires. Empty means no
        # restriction from this room's side.
        if r.authorized_subjects and s.code not in r.authorized_subjects:
            if DEBUG: print("FAIL: subject not authorized for room")
            return False, "subject not authorized for room"

        # if not check_room_access(s, r):
        #     return False, "cross-department blocked"

        return True, "valid"

    @staticmethod
    def validate(assign, state, context=None):
        """
        Full single-Assignment check — unchanged external behavior, still
        used by backend/services/schedule_apply.py's manual-override/AI-accept
        flow, which validates a fully-specified (faculty, room, time) pick
        all at once. Calls validate_faculty() first so specialization stays
        the first-checked constraint, matching this function's original
        check order for the case that matters: a pick that's wrong on more
        than one axis still reports the same first failure reason as before.
        """
        f = assign.faculty
        s = assign.subject
        r = assign.room
        t = assign.time
        b = assign.block

        ok, reason = CSP.validate_faculty(f, s, t, state)
        if not ok:
            return False, reason

        ok, reason = CSP.validate_room_time(s, r, b, t, state)
        if not ok:
            return False, reason

        if DEBUG:
            print("CHECK:", f.name, s.code, r.name, t)

        return True, "valid"
