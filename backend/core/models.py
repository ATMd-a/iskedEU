from dataclasses import dataclass, field
from typing import List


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