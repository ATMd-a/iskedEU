from services.metrics import SYSTEM_METRICS

DEBUG = False

def check_room_access(subject, room):
    if subject.dept_code == room.dept_code:
        return True

    if room.allow_cross_dept:
        return True

    return False

class CSP:

    @staticmethod
    def time_overlap(a_start, a_end, b_start, b_end):
        return not (b_end <= a_start or b_start >= a_end)

    @staticmethod
    def within(a_start, a_end, b_start, b_end):
        return a_start <= b_start and a_end >= b_end

    @staticmethod
    def same_time(t1, t2):
        return (
            t1.day == t2.day and
            not (t1.end <= t2.start or t1.start >= t2.end)
        )
    


    @staticmethod
    def validate(assign, state, context=None):
        SYSTEM_METRICS["csp_checks"] += 1

        f = assign.faculty
        s = assign.subject
        r = assign.room
        t = assign.time
        b = assign.block

        # -------------------------
        # INDEXED STATE (NEW)
        # -------------------------
        faculty_sched = state["faculty"]
        room_sched = state["room"]
        block_sched = state["block"]

        # -------------------------
        # 1. faculty specialization
        # -------------------------
        # Only enforce this when the SUBJECT actually requires a
        # specialization. Most subjects (general ed, core courses) have no
        # specialization tag at all — that means "any qualified faculty is
        # fine," not "impossible to satisfy." An empty requirement list must
        # never be treated as a requirement of zero overlap.
        subject_set = set([x.strip().lower() for x in (s.specializations or [])])
        if subject_set:
            faculty_set = set([x.strip().lower() for x in (f.specialization or [])])
            if not faculty_set & subject_set:
                if DEBUG: print("FAIL: specialization")
                return False, "faculty-subject mismatch"

        # -------------------------
        # 2. room must match subject tag
        # -------------------------
        # Same principle: only enforce a room-tag match when the subject
        # actually requires one (e.g. "lab"). A subject with no room_tags
        # can be held in any suitable room.
        subject_room_set = set([x.strip().lower() for x in (s.room_tags or [])])
        if subject_room_set:
            room_set = set([x.strip().lower() for x in (r.room_tag or [])])
            if not room_set & subject_room_set:
                if DEBUG:
                    print(f"FAIL: room tag | subject={s.code} needs={s.room_tags} room={r.name} has={r.room_tag}")
                return False, "room not suitable"

        # -------------------------
        # 3. faculty availability (RANGE CHECK)
        # -------------------------
        # A class slot's day code is a fixed meeting pattern: MW always
        # means "meets Monday AND Wednesday," TTH always means "meets
        # Tuesday AND Thursday." Faculty availability is entered per
        # individual day (M, T, W, TH, F, SAT, SUN), since one faculty
        # member's free hours can genuinely differ day to day. To satisfy
        # a compound slot, the faculty needs a matching window on EVERY
        # individual day in that pattern — not a string match against the
        # compound code itself, which single-day entries could never pass.
        def to_minutes(t):
            h, m = map(int, t.split(":"))
            return h * 60 + m

        COMPOUND_DAYS = {
            "MW": ["M", "W"],
            "TTH": ["T", "TH"],
            "F": ["F"],
            "SAT": ["SAT"],
            "SUN": ["SUN"],
        }

        def avail_covers_slot(faculty_availability, slot):
            required_days = COMPOUND_DAYS.get(slot.day, [slot.day])
            s_start = to_minutes(slot.start)
            s_end = to_minutes(slot.end)

            for req_day in required_days:
                covered = False
                for avail in faculty_availability:
                    if avail.day.strip().upper() != req_day:
                        continue
                    a_start = to_minutes(avail.start)
                    a_end = to_minutes(avail.end)
                    # Allow ±30 min tolerance on start boundary, exact on end
                    if a_start <= s_start + 30 and a_end >= s_end:
                        covered = True
                        break
                if not covered:
                    return False
            return True

        if f.availability and not avail_covers_slot(f.availability, t):
            return False, "faculty unavailable"

        # -------------------------
        # 4. overload
        # -------------------------
        if f.current_load + s.units > f.max_load:
            if DEBUG: print("FAIL: overload")
            return False, "overload"

        # -------------------------
        # 5. faculty double booking (FAST)
        # -------------------------
        for a in faculty_sched.get(f.faculty_code, []):
            if CSP.same_time(a.time, t):
                if DEBUG: print("FAIL: faculty double booking")
                return False, "faculty double booked"

        # -------------------------
        # 6. room capacity
        # -------------------------
        if r.capacity < b.students:
            if DEBUG: print("FAIL: room capacity")
            return False, "room too small"

        # -------------------------
        # 7. lab rule
        # -------------------------
        if s.subject_type == "lab" and "lab" not in r.room_tag:
            if DEBUG: print("FAIL: invalid lab room")
            return False, "invalid lab room"

        # -------------------------
        # 8. room double booking (FAST)
        # -------------------------
        for a in room_sched.get(r.room_code, []):
            if CSP.same_time(a.time, t):
                if DEBUG: print("FAIL: room double booked")
                return False, "room double booked"

        # -------------------------
        # 9. block double booking (FAST)
        # -------------------------
        for a in block_sched.get(b.block_code, []):
            if CSP.same_time(a.time, t):
                if DEBUG: print("FAIL: block double booked")
                return False, "block double booked"
            
        # if not check_room_access(s, r):
        #     return False, "cross-department blocked"
        
        # if r.authorized_subjects:
        #     if s.code not in r.authorized_subjects:
        #         return False

        if DEBUG:
            print("CHECK:", f.name, s.code, r.name, t)

        return True, "valid"