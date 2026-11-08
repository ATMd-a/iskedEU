import re
from dataclasses import dataclass, field
from typing import List

_SECTION_CODE_RE = re.compile(r"^S(\d+)$")


def generate_section_code(existing=None):
    """Next sequential section code (S000, S001, ...) for one run, independent of any block_code/subject_code."""
    existing = existing or set()
    nums = [int(m.group(1)) for code in existing if (m := _SECTION_CODE_RE.match(code or ""))]
    next_num = (max(nums) + 1) if nums else 0
    return f"S{next_num:03d}"


def to_tag_list(val):
    """Normalizes a tags value (list or comma-joined string) to a list of tags, underscores -> spaces."""
    if isinstance(val, list):
        items = [str(x).strip() for x in val if str(x).strip()]
    elif isinstance(val, str):
        items = [x.strip() for x in val.split(",") if x.strip()]
    else:
        items = []
    return [x.replace("_", " ") for x in items]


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
    # Subject codes this faculty is prioritized for.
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
    # False skips scheduling entirely (OJT, internships, etc).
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
    # Non-empty restricts this room to only these subject codes.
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
    section_code: str = ""  # shared by every block occupying the same room/time/faculty for this subject