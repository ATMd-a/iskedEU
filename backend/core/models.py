from dataclasses import dataclass, field
from typing import List


def to_tag_list(val):
    """
    Normalizes a specializations/room_tags-style value to a real list of
    tags, regardless of whether it's stored as a proper list (subjects
    loaded from Excel) or a single comma-joined string (subjects added or
    edited manually through the UI -- see dept_router.py's
    ManualSubjectRequest/SubjectUpdateRequest, which accept this field as a
    plain str). Iterating a string directly (`for x in val`) walks it
    character by character instead of by tag -- e.g. "software, cisco"
    silently becomes {'s','o','f',...} -- which can never correctly
    intersect with a real faculty specialization set. Every place that
    reads one of these fields for matching should go through this instead
    of assuming it's already a list.
    """
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    if isinstance(val, str):
        return [x.strip() for x in val.split(",") if x.strip()]
    return []


@dataclass
class Faculty:
    faculty_code: str
    name: str
    dept_code: str
    specialization: List[str]
    max_load: int
    current_load: int
    availability: List["TimeRange"]
    type: str
    # Secretary-assigned subject codes this faculty must be prioritized
    # for ("this professor teaches this subject") -- overrides the normal
    # specialization-match requirement for just these codes, but never the
    # other hard constraints (availability, double-booking, max_load), so
    # it's a priority override, not an absolute guarantee.
    assigned_subjects: List[str] = field(default_factory=list)


@dataclass
class Subject:
    code: str
    name: str
    specializations: list
    room_tags: list
    units: int
    priority: str
    allow_cross_dept: bool
    subject_type: str
    year: int = 0
    sem: int = 0
    additional_units: int = 0
    # False for subjects that don't happen in a department's own classrooms
    # (OJT, internships, practicums, field study) — the scheduler skips
    # these entirely rather than trying to find them a room/faculty/timeslot.
    requires_scheduling: bool = True


@dataclass
class Room:
    room_code: str
    name: str
    dept_code: str
    building: str
    capacity: int
    room_tag: List[str]
    cross_dept_allowed: bool = False
    is_available: bool = True
    # Non-empty restricts this room to only these subject codes (e.g. a
    # shared-use venue like a gym) -- other subjects can't use it even if
    # their room_tags would otherwise match.
    authorized_subjects: List[str] = field(default_factory=list)


@dataclass
class TimeRange:
    day: str
    start: str
    end: str


@dataclass
class Block:
    block_code: str
    dept_code: str
    program: str
    year_level: int
    curriculum_code: str
    students: int
    is_linked_child: bool = False
    parent_block_code: str = ""


@dataclass
class Curriculum:
    curriculum_code: str
    dept_code: str
    year_level: int
    semester: int
    subject_codes: List[str]
    


@dataclass
class Department:
    dept_code: str
    name: str
    allow_cross_dept_rooms: bool
    allow_cross_dept_faculty: bool


@dataclass
class Assignment:
    faculty: Faculty
    subject: Subject
    room: Room
    time: TimeRange
    block: Block
    merged_block_code: str = ""  # set on both rows of a GE parent/child merge