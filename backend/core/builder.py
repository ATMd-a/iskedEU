from collections import defaultdict
from core.models import Curriculum, Block


def build_curricula(subjects, program_code):
    groups = defaultdict(list)
    for s in subjects:
        groups[(s.year, s.sem)].append(s.code)

    curricula = []
    for (year, sem), codes in groups.items():
        curricula.append(Curriculum(
            curriculum_code=f"{program_code}-{year}-{sem}",
            dept_code=program_code,
            year_level=year,
            semester=sem,
            subject_codes=codes
        ))
    return curricula


def build_blocks(program_code, dept_code, block_rows, semester):
    """
    block_rows: the raw list stored on BlockData.data for this department
    (see ManualBlockData in routers/dept_router.py) — real, secretary-entered
    blocks with actual enrollment and an optional parent_block link, filtered
    here to just the rows belonging to this program/semester.
    """
    blocks = []
    for row in block_rows or []:
        if str(row.get("program", "")).upper() != program_code.upper():
            continue
        if int(row.get("semester", semester) or semester) != int(semester):
            continue
        students = int(row.get("students", 0) or 0)
        if students <= 0:
            # A block with no students isn't a real section to schedule --
            # core/csp.py's room-capacity check (`room.capacity < students`)
            # can never fail when students is 0, so one of these would
            # otherwise schedule completely normally: a real faculty member,
            # room, and timeslot consumed by a class nobody is actually in,
            # silently blocking that slot from a block that does have real
            # enrollment. Treated as if the block doesn't exist yet -- same
            # as a program with zero blocks, this still surfaces as the
            # existing "no blocks have been added for it yet" error (see
            # admin_router.py's _gather_scheduling_context) if it's the
            # ONLY block a program has, rather than failing silently.
            continue
        year = int(row.get("year_level", 0) or 0)
        parent_code = row.get("parent_block") or ""
        blocks.append(Block(
            block_code=row["block_code"],
            dept_code=dept_code,        # actual dept e.g. "CBA"
            program=program_code,        # program e.g. "BSBA-MM"
            year_level=year,
            curriculum_code=f"{program_code}-{year}-{semester}",
            students=students,
            is_linked_child=bool(parent_code),
            parent_block_code=parent_code
        ))
    return blocks


DEPT_PRIORITY_BASE = ["CAS"]


def ordered_rooms_for_subject(subject_dept, rooms_by_dept):
    own = rooms_by_dept.get(subject_dept, [])
    others_order = DEPT_PRIORITY_BASE + [
        d for d in rooms_by_dept.keys()
        if d != subject_dept and d not in DEPT_PRIORITY_BASE
    ]
    ordered = list(own)
    for d in others_order:
        if d == subject_dept:
            continue
        ordered.extend(rooms_by_dept.get(d, []))
    return ordered


def ordered_faculty_for_subject(subject_dept, faculty_by_dept):
    own = faculty_by_dept.get(subject_dept, [])
    others_order = DEPT_PRIORITY_BASE + [
        d for d in faculty_by_dept.keys()
        if d != subject_dept and d not in DEPT_PRIORITY_BASE
    ]
    ordered = list(own)
    for d in others_order:
        if d == subject_dept:
            continue
        ordered.extend(faculty_by_dept.get(d, []))
    return ordered