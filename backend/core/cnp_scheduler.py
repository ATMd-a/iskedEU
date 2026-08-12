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


TIMESLOTS = [
    ("M", "06:00", "07:30"),
    ("M", "07:30", "09:00"),
    ("M", "09:00", "10:30"),
    ("M", "10:30", "12:00"),
    ("M", "13:00", "14:30"),
    ("M", "14:30", "16:00"),
    ("M", "16:00", "18:00"),
    ("M", "18:00", "20:00"),
    ("T", "06:00", "07:30"),
    ("T", "07:30", "09:00"),
    ("T", "09:00", "10:30"),
    ("T", "10:30", "12:00"),
    ("T", "13:00", "14:30"),
    ("T", "14:30", "16:00"),
    ("T", "16:00", "18:00"),
    ("T", "18:00", "20:00"),
    ("W", "06:00", "07:30"),
    ("W", "07:30", "09:00"),
    ("W", "09:00", "10:30"),
    ("W", "10:30", "12:00"),
    ("W", "13:00", "14:30"),
    ("W", "14:30", "16:00"),
    ("W", "16:00", "18:00"),
    ("W", "18:00", "20:00"),
    ("TH", "06:00", "07:30"),
    ("TH", "07:30", "09:00"),
    ("TH", "09:00", "10:30"),
    ("TH", "10:30", "12:00"),
    ("TH", "13:00", "14:30"),
    ("TH", "14:30", "16:00"),
    ("TH", "16:00", "18:00"),
    ("TH", "18:00", "20:00"),
    ("F", "06:00", "07:30"),
    ("F", "07:30", "09:00"),
    ("F", "09:00", "10:30"),
    ("F", "10:30", "12:00"),
    ("F", "13:00", "14:30"),
    ("F", "14:30", "16:00"),
    ("F", "16:00", "18:00"),
    ("F", "18:00", "20:00"),
    ("SAT", "06:00", "07:30"),
    ("SAT", "07:30", "09:00"),
    ("SAT", "09:00", "10:30"),
    ("SAT", "10:30", "12:00"),
    ("SAT", "13:00", "14:30"),
    ("SAT", "14:30", "16:00"),
    ("SAT", "16:00", "18:00"),
    ("SAT", "18:00", "20:00"),   
]


def run_cnp(subjects, faculty_by_dept, rooms_by_dept, blocks, curricula, semester):

    print("START CNP")

    SYSTEM_METRICS["schedule_start"] = time.time()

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

        block_subjects.sort(key=lambda s: PRIORITY_MAP.get(s.priority, 99))

        subject_dept = block.dept_code

        # Own dept first, then CAS, then everyone else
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

                    for day, start, end in TIMESLOTS:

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