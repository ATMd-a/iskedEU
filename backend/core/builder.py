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


def build_blocks(program_code, dept_code, block_counts, semester):
    blocks = []
    for year_str, count in block_counts.items():
        year = int(year_str)
        for i in range(int(count)):
            letter = chr(65 + i)
            blocks.append(Block(
                block_code=f"{program_code}-{year}{letter}",
                dept_code=dept_code,        # actual dept e.g. "CBA"
                program=program_code,        # program e.g. "BSBA-MM"
                year_level=year,
                curriculum_code=f"{program_code}-{year}-{semester}",
                students=40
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