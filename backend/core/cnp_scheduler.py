import time
from agents import subject_agent
from services.metrics import SYSTEM_METRICS

from agents.faculty_agent import bid
from agents.subject_agent import SubjectAgent
from agents.room_agent import RoomAgent

from core.csp import CSP
from core.heuristics import score_slot
from core.models import Assignment, TimeRange
from core.builder import ordered_rooms_for_subject, ordered_faculty_for_subject


TIMESLOTS_BY_DAY = {
    "MW": [
        ("MW", "06:00", "07:30"), ("MW", "07:30", "09:00"),
        ("MW", "09:00", "10:30"), ("MW", "10:30", "12:00"),
        ("MW", "13:00", "14:30"), ("MW", "14:30", "16:00"),
        ("MW", "16:00", "18:00"), ("MW", "18:00", "20:00"),
    ],
    "TTH": [
        ("TTH", "06:00", "07:30"), ("TTH", "07:30", "09:00"),
        ("TTH", "09:00", "10:30"), ("TTH", "10:30", "12:00"),
        ("TTH", "13:00", "14:30"), ("TTH", "14:30", "16:00"),
        ("TTH", "16:00", "18:00"), ("TTH", "18:00", "20:00"),
    ],
    "F": [
        ("F", "06:00", "07:30"), ("F", "07:30", "09:00"),
        ("F", "09:00", "10:30"), ("F", "10:30", "12:00"),
        ("F", "13:00", "14:30"), ("F", "14:30", "16:00"),
        ("F", "16:00", "18:00"), ("F", "18:00", "20:00"),
    ],
    "SAT": [
        ("SAT", "06:00", "07:30"), ("SAT", "07:30", "09:00"),
        ("SAT", "09:00", "10:30"), ("SAT", "10:30", "12:00"),
        ("SAT", "13:00", "14:30"), ("SAT", "14:30", "16:00"),
        ("SAT", "16:00", "18:00"),
    ],
    "SUN": [
        ("SUN", "07:30", "09:00"), ("SUN", "09:00", "10:30"),
        ("SUN", "10:30", "12:00"), ("SUN", "13:00", "14:30"),
        ("SUN", "14:30", "16:00"),
    ],
}

DEFAULT_TIMESLOTS = (
    TIMESLOTS_BY_DAY["MW"] +
    TIMESLOTS_BY_DAY["TTH"] +
    TIMESLOTS_BY_DAY["F"]
)


def get_timeslots_for_subject(subject, dept_config, pattern):
    """
    Returns allowed timeslots for a subject based on:
    - SAT/SUN override (secretary-marked subjects)
    - lecture/lab split pattern (admin-assigned)
    - standard fallback (MW + TTH + F)
    """
    code = subject.code
    subject_type = (subject.subject_type or "lecture").strip().lower()

    sat_subjects = dept_config.get("saturday_subjects", [])
    sun_subjects = dept_config.get("sunday_subjects", [])

    # SAT/SUN overrides take priority over everything
    if code in sat_subjects:
        return TIMESLOTS_BY_DAY["SAT"]
    if code in sun_subjects:
        return TIMESLOTS_BY_DAY["SUN"]

    if pattern == "lecture_lab_split":
        is_lab = subject_type in ("laboratory", "lab")
        allowed_days = dept_config.get("lab_days", ["MW", "TTH", "F"]) if is_lab \
                       else dept_config.get("lecture_days", ["MW", "TTH", "F"])
    else:
        # standard — MW, TTH, F
        allowed_days = ["MW", "TTH", "F"]

    slots = []
    for day in allowed_days:
        slots.extend(TIMESLOTS_BY_DAY.get(day, []))
    return slots if slots else DEFAULT_TIMESLOTS


def run_cnp(subjects, faculty_by_dept, rooms_by_dept, blocks, curricula, semester, dept_configs=None):

    print("START CNP")
    print(f"[run_cnp] subjects={len(subjects)} blocks={len(blocks)} curricula={len(curricula)} semester={semester}")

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
        "block": {}
    }

    PRIORITY_MAP = {
        "major": 1,
        "ge": 2,
        "elective": 3
    }

    subject_map = {s.code: s for s in subjects}
    filtered_curricula = [c for c in curricula if c.semester == semester]
    curriculum_map = {c.curriculum_code: c for c in filtered_curricula}

    for block in blocks:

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

        subject_dept = block.dept_code
        dept_cfg = dept_configs.get(subject_dept, {})
        pattern = dept_cfg.get("pattern", "standard")

        ordered_rooms = ordered_rooms_for_subject(subject_dept, rooms_by_dept)
        ordered_faculty = ordered_faculty_for_subject(subject_dept, faculty_by_dept)

        for subject in block_subjects:

            subject_agent.announce(subject)

            trace.append({
                "event": "ANNOUNCE",
                "block": block.block_code,
                "subject": subject.code,
                "priority": subject.priority
            })

            # get allowed timeslots for this subject
            timeslots = get_timeslots_for_subject(subject, dept_cfg, pattern)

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
                conflicts.append({
                    "block": block.block_code,
                    "subject": subject.code,
                    "reason": "NO_BIDS"
                })
                continue

            winner = subject_agent.select_winner(list(bids), subject)
            bids = [winner] + [b for b in bids if b is not winner] if winner else bids

            trace.append({
                "event": "CNP_WINNER_SELECTED",
                "block": block.block_code,
                "subject": subject.code,
                "faculty": winner["faculty"].faculty_code if winner else None,
                "faculty_name": winner["faculty"].name if winner else None,
                "utility": winner["utility"] if winner else None,
                "rationale": winner.get("selection_rationale") if winner else None
            })

            assigned = False

            for b in bids:

                faculty = b["faculty"]

                best_candidate = None
                best_score = float("inf")

                for room in ordered_rooms:

                    if not room_agent.is_valid(room, subject, block, subject_dept):
                        continue

                    for day, start, end in timeslots:

                        candidate = Assignment(
                            faculty=faculty,
                            subject=subject,
                            room=room,
                            time=TimeRange(day, start, end),
                            block=block
                        )

                        valid, _ = CSP.validate(
                            candidate,
                            state,
                            context=blocks
                        )

                        if not valid:
                            continue

                        score = score_slot(subject, room, candidate.time)

                        if score < best_score:
                            best_score = score
                            best_candidate = candidate

                if best_candidate:
                    assignments.append(best_candidate)
                    state["faculty"].setdefault(best_candidate.faculty.faculty_code, []).append(best_candidate)
                    state["room"].setdefault(best_candidate.room.room_code, []).append(best_candidate)
                    state["block"].setdefault(best_candidate.block.block_code, []).append(best_candidate)
                    SYSTEM_METRICS["assignments"] += 1
                    assigned = True
                    break

            if not assigned:
                conflicts.append({
                    "block": block.block_code,
                    "subject": subject.code,
                    "reason": "NO_VALID_SLOT"
                })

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