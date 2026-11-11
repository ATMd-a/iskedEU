from services.metrics import SYSTEM_METRICS
from core.models import to_tag_list

DEBUG = False

# Shared Saturday gym formation codes -- exempt from room/block double-booking.
ROTC_NSTP_CODES = {"NROTC1", "NROTC2", "NSTP1", "NSTP2"}

# PE activity codes -- meet once a week, weekdays only.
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
    # Checks the faculty is free on every individual day a compound slot (e.g. MW) covers.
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
            # ±30 min tolerance on start, exact on end.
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
        # Expands both day codes to real calendar days before comparing (MW vs solo W must still collide).
        days1 = set(_COMPOUND_DAYS.get(t1.day, [t1.day]))
        days2 = set(_COMPOUND_DAYS.get(t2.day, [t2.day]))
        return bool(days1 & days2) and not (t1.end <= t2.start or t1.start >= t2.end)

    @staticmethod
    def validate_faculty(faculty, subject, time, state):
        """Checks specialization, availability, overload, and faculty double-booking."""
        SYSTEM_METRICS["csp_checks"] += 1

        f = faculty
        s = subject
        t = time
        faculty_sched = state["faculty"]

        # 1. specialization match, unless the subject has none required or faculty is pre-assigned to it.
        if s.code.strip().upper() not in {c.strip().upper() for c in (f.assigned_subjects or [])}:
            subject_set = set(x.lower() for x in to_tag_list(s.specializations))
            if subject_set:
                faculty_set = set(x.lower() for x in to_tag_list(f.specialization))
                if not faculty_set & subject_set:
                    if DEBUG: print("FAIL: specialization")
                    return False, "faculty-subject mismatch"

        # 2. availability (skipped for ROTC/NSTP -- not a normal weekday slot).
        if s.code not in ROTC_NSTP_CODES:
            if f.availability and not _avail_covers_slot(f.availability, t):
                return False, "faculty unavailable"

        # 3. overload
        if f.current_load + s.units > f.max_load:
            if DEBUG: print("FAIL: overload")
            return False, "overload"

        # 4. double booking (skipped for ROTC/NSTP -- one instructor covers many blocks at once).
        if s.code not in ROTC_NSTP_CODES:
            for a in faculty_sched.get(f.faculty_code, []):
                if CSP.same_time(a.time, t):
                    if DEBUG: print("FAIL: faculty double booking")
                    return False, "faculty double booked"

        return True, "valid"

    @staticmethod
    def validate_room_time(subject, room, block, time, state):
        """Checks room tag, capacity, lab rule, room/block double-booking."""
        SYSTEM_METRICS["csp_checks"] += 1

        s = subject
        r = room
        b = block
        t = time
        room_sched = state["room"]
        block_sched = state["block"]

        # 1. room tag match, unless the subject requires none.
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

        # 3. lab subjects need a lab_room.
        if (s.subject_type or "").strip().lower() in ("laboratory", "lab") \
                and "lab room" not in set(x.lower() for x in to_tag_list(r.room_tag)):
            if DEBUG: print("FAIL: invalid lab room")
            return False, "invalid lab room"

        # 4. room/block double booking (skipped for ROTC/NSTP -- shared gym formation).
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

        # 6. room-side subject whitelist, if the room has one.
        if r.authorized_subjects and s.code not in r.authorized_subjects:
            if DEBUG: print("FAIL: subject not authorized for room")
            return False, "subject not authorized for room"

        return True, "valid"

    @staticmethod
    def validate(assign, state, context=None):
        """Validates a fully-specified (faculty, room, time) assignment."""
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
