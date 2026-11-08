"""Validates and applies a concrete (faculty, room, timeslot) conflict resolution, using the real scheduler's constraints."""
import dataclasses

from sqlalchemy import text

from core.models import Assignment, TimeRange, Block, Subject, to_tag_list, generate_section_code
from core.csp import CSP
from core.cnp_scheduler import get_timeslots_for_subject, is_ge_subject
from models_db import ScheduleAssignment, Program, FacultyData, RoomData, BlockData


@dataclasses.dataclass
class _StateEntry:
    time: TimeRange


_REASON_MESSAGES = {
    "faculty-subject mismatch": "This faculty member's specialization doesn't match the subject.",
    "room not suitable": "This room's tags don't match what the subject requires.",
    "faculty unavailable": "This faculty member isn't available at that timeslot.",
    "overload": "This would put the faculty member over their maximum teaching load.",
    "faculty double booked": "This faculty member already has a class at that exact time.",
    "room too small": "This room's capacity is smaller than the block's real enrollment.",
    "invalid lab room": "This subject needs a lab room, and this room isn't tagged as one.",
    "room double booked": "This room is already booked at that exact time.",
    "block double booked": "This block already has a class at that exact time.",
}


def humanize_csp_reason(reason):
    return _REASON_MESSAGES.get(reason, reason)


def parse_time_string(s):
    """'MW 07:30-09:00' -> TimeRange(day='MW', start='07:30', end='09:00')"""
    parts = (s or "").strip().split(" ", 1)
    if len(parts) != 2 or "-" not in parts[1]:
        return None
    day = parts[0].strip()
    start, end = parts[1].split("-", 1)
    if not day or not start.strip() or not end.strip():
        return None
    return TimeRange(day=day, start=start.strip(), end=end.strip())


def format_time(t):
    return f"{t.day} {t.start}-{t.end}"


def subject_units_lookup(db):
    """subject_code -> units, across every program on file."""
    lookup = {}
    for prog in db.query(Program).all():
        for s in (prog.subjects or []):
            if s.get("code") and s.get("code") not in lookup:
                lookup[s["code"]] = s.get("units", 0)
    return lookup


def build_state_from_run(db, run_id):
    """Reconstructs a CSP.validate-compatible state dict from every ScheduleAssignment in this run, keyed by faculty_code/room_code."""
    rows = db.query(ScheduleAssignment).filter_by(run_id=run_id).all()
    state = {"faculty": {}, "room": {}, "block": {}}
    for r in rows:
        entry = _StateEntry(time=TimeRange(day=r.time_day, start=r.time_start, end=r.time_end))
        if r.faculty_code:
            state["faculty"].setdefault(r.faculty_code, []).append(entry)
        if r.room_code:
            state["room"].setdefault(r.room_code, []).append(entry)
        state["block"].setdefault(r.block_code, []).append(entry)
    return state, rows


def compute_faculty_current_load(faculty_name, run_rows, units_lookup):
    return sum(units_lookup.get(r.subject_code, 0) for r in run_rows if r.faculty_name == faculty_name)


def load_subject(db, dept, subject_code):
    for prog in db.query(Program).filter_by(dept_code=dept).all():
        for s in (prog.subjects or []):
            if s.get("code") == subject_code:
                return Subject(
                    code=s["code"], name=s.get("name", ""),
                    specializations=to_tag_list(s.get("specializations")),
                    room_tags=to_tag_list(s.get("room_tags")),
                    units=s.get("units", 0), priority=s.get("priority", "") or "",
                    allow_cross_dept=s.get("allow_cross_dept", False),
                    subject_type=s.get("subject_type", "") or "",
                    year=s.get("year", 0), sem=s.get("sem", 0),
                    additional_units=s.get("additional_units", 0)
                )
    return None


def load_block(db, dept, block_code):
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    for b in (row.data if row else []):
        if b.get("block_code") == block_code:
            return Block(
                block_code=b["block_code"], dept_code=dept, program=b.get("program", ""),
                year_level=b.get("year_level", 0), curriculum_code="",
                students=int(b.get("students", 0) or 0),
                is_linked_child=bool(b.get("parent_block")), parent_block_code=b.get("parent_block") or ""
            )
    return None


def load_faculty_by_name(db, dept, name):
    from routers.admin_router import rebuild_faculty, get_all_dept_codes
    # search own department first, then every other (cross-dept suggestions can name any department)
    depts = [dept] + [d for d in get_all_dept_codes(db) if d != dept]
    for d in depts:
        for pool in ("own", "ge"):
            row = db.query(FacultyData).filter_by(dept_code=d, pool=pool).first()
            for f in rebuild_faculty(row.data if row else []):
                if f.name == name:
                    return f
    return None


def load_room_by_name(db, dept, name):
    from routers.admin_router import rebuild_rooms, get_all_dept_codes
    depts = [dept] + [d for d in get_all_dept_codes(db) if d != dept]
    for d in depts:
        row = db.query(RoomData).filter_by(dept_code=d).first()
        for r in rebuild_rooms(row.data if row else []):
            if r.name == name:
                return r
    return None


def validate_and_apply(db, conflict, faculty_name, room_name, time_str, relax_specialization=False, apply=True):
    """Validates a (faculty, room, timeslot) pick; if valid and apply=True, persists it and resolves the conflict.
    Returns (success, errors, assignment_dict) either way, so apply=False can preview without writing."""
    dept = conflict.dept_code
    errors = []

    time_range = parse_time_string(time_str)
    if not time_range:
        errors.append("Invalid timeslot.")

    subject = load_subject(db, dept, conflict.subject_code)
    if not subject:
        errors.append(f"Subject '{conflict.subject_code}' not found.")
    block = load_block(db, dept, conflict.block_code)
    if not block:
        errors.append(f"Block '{conflict.block_code}' not found — add it on the Blocks screen first.")
    faculty = load_faculty_by_name(db, dept, faculty_name)
    if not faculty:
        errors.append(f"Faculty '{faculty_name}' not found.")
    room = load_room_by_name(db, dept, room_name)
    if not room:
        errors.append(f"Room '{room_name}' not found.")

    if errors:
        return False, errors, None

    # serializes concurrent resolutions against the same run to prevent a double-booking race
    db.execute(text("SELECT pg_advisory_xact_lock(:run_id)"), {"run_id": conflict.run_id})

    state, run_rows = build_state_from_run(db, conflict.run_id)
    units_lookup = subject_units_lookup(db)
    faculty = dataclasses.replace(
        faculty, current_load=compute_faculty_current_load(faculty.name, run_rows, units_lookup)
    )

    validate_subject = dataclasses.replace(subject, specializations=[]) if relax_specialization else subject
    candidate = Assignment(faculty=faculty, subject=validate_subject, room=room, time=time_range, block=block)
    valid, reason = CSP.validate(candidate, state, context=None)
    if not valid:
        return False, [humanize_csp_reason(reason)], None

    preview = {
        "block": block.block_code, "subject": subject.code,
        "faculty": faculty.name, "room": room.name, "time": format_time(time_range)
    }
    if not apply:
        return True, [], preview

    existing_section_codes = {r.section_code for r in run_rows if r.section_code}
    new_row = ScheduleAssignment(
        run_id=conflict.run_id, dept_code=dept, block_code=block.block_code,
        subject_code=subject.code,
        faculty_name=faculty.name, faculty_code=faculty.faculty_code,
        room_name=room.name, room_code=room.room_code,
        time_day=time_range.day, time_start=time_range.start, time_end=time_range.end,
        is_ge=is_ge_subject(subject), faculty_dept_code=dept,
        subject_type=subject.subject_type or None,
        section_code=generate_section_code(existing_section_codes)
    )
    db.add(new_row)
    conflict.resolved = True
    db.commit()

    return True, [], preview


def find_candidate_slot(subject, block, faculty_pool, room_pool, state, relax_specialization=False):
    """Picks the best available (faculty, room, time) candidate, ranked and validated the same way the real scheduler does."""
    from agents.faculty_agent import bid as faculty_bid
    from core.heuristics import score_slot

    search_subject = dataclasses.replace(subject, specializations=[]) if relax_specialization else subject
    timeslots = get_timeslots_for_subject(subject, {}, "standard")

    # Step 1: rank faculty by utility against the real subject.
    bids = []
    for faculty in faculty_pool:
        b = faculty_bid(faculty, subject)
        if b:
            bids.append(b)
        elif relax_specialization:
            bids.append({"faculty": faculty, "utility": 0, "rationale": "no specialization match (relaxed)"})
    bids.sort(key=lambda b: b["utility"], reverse=True)
    if not bids:
        return None, None, None

    # Step 2: enumerate valid room+timeslot candidates, scored by score_slot().
    candidate_slots = []
    for room in room_pool:
        for day, start, end in timeslots:
            t = TimeRange(day, start, end)
            valid, _ = CSP.validate_room_time(search_subject, room, block, t, state)
            if not valid:
                continue
            score = score_slot(search_subject, room, t, state["block"].get(block.block_code, []))
            candidate_slots.append((score, room, t))
    candidate_slots.sort(key=lambda x: x[0])
    if not candidate_slots:
        return None, None, None

    # Step 3: walk slots best-first, bids best-first — first pairing that
    # actually holds up wins.
    for score, room, t in candidate_slots:
        for b in bids:
            faculty = b["faculty"]
            valid, _ = CSP.validate_faculty(faculty, search_subject, t, state)
            if valid:
                return faculty, room, t

    return None, None, None
