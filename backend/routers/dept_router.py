from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from database import get_db
from models_db import Program, FacultyData, RoomData, DeptReady, BlockData, User, DeptScheduleConfig, AuditLog
from auth import get_current_user, require_secretary
from data.loader import load_subjects_from_excel, load_faculty_from_excel, load_rooms_from_excel
from agents.departmental_assistant_agent import DepartmentalAssistantAgent
import os, shutil

from dataclasses import asdict, is_dataclass
from data.faculty_rules import apply_type_rules, min_load_for
from core.models import to_tag_list
from core.csp import PE_CODES, ROTC_NSTP_CODES

router = APIRouter(prefix="/dept", tags=["dept"])


def get_dept(current_user: User = Depends(get_current_user)) -> str:
    if current_user.role == "admin":
        raise HTTPException(status_code=403, detail="Admins use /admin routes")
    return current_user.dept_code


@router.post("/{dept}/upload/subjects")
def upload_subjects_all(dept: str, file: UploadFile = File(...),
                        db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    temp_path = os.path.join("data", f"_uploaded_{dept}_subjects_master.xlsx")
    with open(temp_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    all_programs = load_subjects_from_excel(temp_path)
    total_count = 0
    programs_loaded = []

    for program, subjects in all_programs.items():
        program = program.upper()
        year_levels = sorted({s.year for s in subjects if s.year})
        subjects_json = [asdict(s) for s in subjects]

        row = db.query(Program).filter_by(dept_code=dept, program_code=program).first()
        if row:
            row.subjects = subjects_json
            row.year_levels = year_levels
            row.block_counts = {}
        else:
            row = Program(dept_code=dept, program_code=program,
                          subjects=subjects_json, year_levels=year_levels, block_counts={})
            db.add(row)
        
        total_count += len(subjects)
        programs_loaded.append(program)

    db.commit()

    return {"status": "uploaded", "count": total_count, "programs": programs_loaded}

@router.get("/{dept}/programs")
def get_programs(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    
    programs = db.query(Program).filter_by(dept_code=dept).all()
    
    return [
        {
            "id": p.id,
            "program_code": p.program_code,
            "year_levels": p.year_levels,
            "subjects": p.subjects,
            "updated_at": str(p.updated_at)
        } for p in programs
    ]

class DeptResetConfirmRequest(BaseModel):
    confirm: str


def _require_dept_confirm(confirm: str, dept: str):
    # Previously the only "confirmation" for wiping an entire department's
    # subjects/faculty/rooms/blocks in one shot was a plain window.confirm()
    # OK/Cancel dialog in the React component — weaker than even the typed-
    # phrase pattern on the admin-level resets, and just as bypassable by
    # calling the API directly. Requiring the department's own code closes
    # that gap and doubles as a check that the caller means THIS department.
    if (confirm or "").strip().upper() != dept.upper():
        raise HTTPException(
            status_code=400,
            detail=f"Type the department code \"{dept.upper()}\" in the confirm field to proceed."
        )


@router.delete("/{dept}/subjects")
def delete_all_subjects(dept: str, req: DeptResetConfirmRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    _require_dept_confirm(req.confirm, dept)

    # Delete all programs/subjects for the department
    db.query(Program).filter_by(dept_code=dept).delete()
    db.commit()

    return {"status": "deleted_all_subjects"}


@router.delete("/{dept}/programs/{program}")
def delete_program(dept: str, program: str, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    program = program.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(Program).filter_by(dept_code=dept, program_code=program).first()
    if row:
        db.delete(row)
        db.commit()
    return {"status": "deleted", "program": program}


@router.post("/{dept}/upload/faculty")
def upload_faculty(dept: str, file: UploadFile = File(...),
                   db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    temp_path = os.path.join("data", f"_uploaded_{dept}_faculty.xlsx")
    with open(temp_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    faculty = load_faculty_from_excel(temp_path)
    faculty_json = [asdict(f) for f in faculty]

    row = db.query(FacultyData).filter_by(dept_code=dept).first()
    if row:
        row.data = faculty_json
    else:
        row = FacultyData(dept_code=dept, data=faculty_json)
        db.add(row)
    db.commit()

    # reset ready status — faculty changed, needs re-confirmation
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
        db.commit()

    return {"status": "uploaded", "count": len(faculty)}


@router.post("/{dept}/upload/rooms")
def upload_rooms(dept: str, file: UploadFile = File(...),
                 db: Session = Depends(get_db),
                 current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    temp_path = os.path.join("data", f"_uploaded_{dept}_rooms.xlsx")
    with open(temp_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    rooms = load_rooms_from_excel(temp_path)
    rooms_json = [asdict(r) for r in rooms]

    row = db.query(RoomData).filter_by(dept_code=dept).first()
    if row:
        row.data = rooms_json
    else:
        row = RoomData(dept_code=dept, data=rooms_json)
        db.add(row)
    db.commit()

    # reset ready status — rooms changed, needs re-confirmation
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
        db.commit()

    return {"status": "uploaded", "count": len(rooms)}


def _annotate_cross_department(dept: str, faculty_list: list[dict], db: Session) -> list[dict]:
    """
    Flags each faculty member as 'cross_department' against every OTHER
    department, on two independent real signals -- neither requires a
    schedule run to have happened:
      1. The exact same name is also listed in another department's own
         roster (a deliberate cross-listing of one real person, e.g. a
         dean who also teaches elsewhere -- the scheduler's own
         double-booking check already keys on this same name match
         globally across a run, so this is purely a visibility label,
         not new scheduling logic).
      2. Their specialization tags overlap another department's curriculum
         needs (a "could also teach there" signal), checked against that
         department's real, currently-loaded subjects.
    Computed fresh per call rather than stored -- cheap at this data scale
    (a handful of departments, each a few hundred subjects at most), and
    consistent with how the scheduler itself always re-reads live state
    rather than caching it.
    """
    from routers.admin_router import rebuild_subjects, get_all_dept_codes

    other_names = {}      # dept_code -> set of faculty names
    other_tag_sets = {}   # dept_code -> set of specialization tags
    for other in get_all_dept_codes(db):
        if other == dept:
            continue
        f_row = db.query(FacultyData).filter_by(dept_code=other).first()
        other_names[other] = {f.get("name") for f in (f_row.data or [])} if f_row else set()

        tags = set()
        for prog in db.query(Program).filter_by(dept_code=other).all():
            for s in rebuild_subjects(prog.subjects):
                tags.update(t.lower() for t in (s.specializations or []))
        other_tag_sets[other] = tags

    for f in faculty_list:
        matches = set()
        name = f.get("name")
        own_tags = {t.lower() for t in (f.get("specialization") or [])}
        for other, names in other_names.items():
            if name in names:
                matches.add(other)
        for other, tags in other_tag_sets.items():
            if own_tags & tags:
                matches.add(other)
        f["cross_department"] = bool(matches)
        f["cross_department_with"] = sorted(matches)

    return faculty_list


@router.get("/{dept}/faculty")
def get_faculty(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(FacultyData).filter_by(dept_code=dept).first()
    faculty_list = list(row.data) if row and row.data else []
    return _annotate_cross_department(dept, faculty_list, db)


class CreateFacultyRequest(BaseModel):
    faculty_code: str
    name: str
    specialization: list[str]
    type: str
    max_load: int | None = None
    availability: list[dict] | None = None
    assigned_subjects: list[str] = []


@router.post("/{dept}/faculty")
def create_faculty(dept: str, req: CreateFacultyRequest,
                   db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    faculty_code = req.faculty_code.strip()
    if not faculty_code:
        raise HTTPException(status_code=400, detail="faculty_code is required")

    row = db.query(FacultyData).filter_by(dept_code=dept).first()
    roster = list(row.data) if row and row.data else []

    if any(f.get("faculty_code") == faculty_code for f in roster):
        raise HTTPException(status_code=400, detail=f"Faculty '{faculty_code}' already exists in {dept}")

    norm_type, max_load, availability = apply_type_rules(
        req.type, req.max_load or 0, req.availability or []
    )
    # max_load is no longer type-driven -- every type (including Full-time
    # /Part-time now) uses whatever the secretary actually entered -- but
    # Full-time/Part-time are real employment statuses with a real minimum
    # unit load (18/12), not just a scheduling convenience, so that floor
    # is still enforced; every other type just needs >0.
    min_required = min_load_for(norm_type)
    if max_load < min_required:
        raise HTTPException(
            status_code=400,
            detail=f"'{norm_type}' faculty must have at least {min_required} units."
        )
    availability = [asdict(a) if is_dataclass(a) else a for a in availability]

    new_faculty = {
        "faculty_code": faculty_code,
        "name": req.name.strip(),
        "dept_code": dept,
        "specialization": req.specialization,
        "max_load": max_load,
        "current_load": 0,
        "availability": availability,
        "type": norm_type,
        "assigned_subjects": [c.strip() for c in (req.assigned_subjects or []) if c.strip()],
    }
    roster.append(new_faculty)

    if row:
        row.data = roster
    else:
        db.add(FacultyData(dept_code=dept, data=roster))
    db.commit()

    return new_faculty


class EditFacultyRequest(BaseModel):
    specialization: list[str]
    type: str
    max_load: int | None = None
    availability: list[dict] | None = None    # [{day, start, end}]
    assigned_subjects: list[str] = []


@router.put("/{dept}/faculty/{faculty_code}")
def edit_faculty(dept: str, faculty_code: str, req: EditFacultyRequest,
                 db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(FacultyData).filter_by(dept_code=dept).first()
    if not row or not row.data:
        raise HTTPException(status_code=404, detail=f"No faculty roster found for {dept}")

    roster = list(row.data)
    idx = next((i for i, f in enumerate(roster) if f.get("faculty_code") == faculty_code), None)
    if idx is None:
        raise HTTPException(status_code=404, detail=f"Faculty '{faculty_code}' not found in {dept}")

    norm_type, max_load, availability = apply_type_rules(
        req.type, req.max_load or 0, req.availability or []
    )
    min_required = min_load_for(norm_type)
    if max_load < min_required:
        raise HTTPException(
            status_code=400,
            detail=f"'{norm_type}' faculty must have at least {min_required} units."
        )
    availability = [asdict(a) if is_dataclass(a) else a for a in availability]
    roster[idx] = {
        **roster[idx],
        "specialization": req.specialization,
        "type": norm_type,
        "max_load": max_load,
        "availability": availability,
        "assigned_subjects": [c.strip() for c in (req.assigned_subjects or []) if c.strip()],
    }
    row.data = roster
    db.commit()

    return roster[idx]


@router.delete("/{dept}/faculty/{faculty_code}")
def delete_one_faculty(dept: str, faculty_code: str,
                        db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(FacultyData).filter_by(dept_code=dept).first()
    if not row or not row.data:
        raise HTTPException(status_code=404, detail=f"No faculty roster found for {dept}")

    new_data = [f for f in row.data if f.get("faculty_code") != faculty_code]
    if len(new_data) == len(row.data):
        raise HTTPException(status_code=404, detail=f"Faculty '{faculty_code}' not found in {dept}")

    row.data = new_data
    db.commit()
    return {"status": "deleted", "faculty_code": faculty_code}


@router.delete("/{dept}/faculty")
def delete_faculty(dept: str, req: DeptResetConfirmRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    _require_dept_confirm(req.confirm, dept)
    db.query(FacultyData).filter_by(dept_code=dept).delete()
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
    db.commit()
    return {"status": "deleted"}


@router.get("/{dept}/rooms")
def get_rooms(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(RoomData).filter_by(dept_code=dept).first()
    return row.data if row else []


class CreateRoomRequest(BaseModel):
    room_code: str
    name: str
    building: str = ""
    capacity: int = Field(gt=0)
    room_tag: list[str] = []
    cross_dept_allowed: bool = False
    is_available: bool = True
    authorized_subjects: list[str] = []


@router.post("/{dept}/rooms")
def create_room(dept: str, req: CreateRoomRequest,
                db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    room_code = req.room_code.strip()
    if not room_code:
        raise HTTPException(status_code=400, detail="room_code is required")

    row = db.query(RoomData).filter_by(dept_code=dept).first()
    roster = list(row.data) if row and row.data else []

    if any(r.get("room_code") == room_code for r in roster):
        raise HTTPException(status_code=400, detail=f"Room '{room_code}' already exists in {dept}")

    new_room = {
        "room_code": room_code,
        "name": req.name.strip(),
        "dept_code": dept,
        "building": req.building.strip(),
        "capacity": req.capacity,
        "room_tag": req.room_tag,
        "cross_dept_allowed": req.cross_dept_allowed,
        "is_available": req.is_available,
        "authorized_subjects": [c.strip() for c in (req.authorized_subjects or []) if c.strip()],
    }
    roster.append(new_room)

    if row:
        row.data = roster
    else:
        db.add(RoomData(dept_code=dept, data=roster))
    db.commit()

    return new_room


class EditRoomRequest(BaseModel):
    name: str
    building: str = ""
    capacity: int = Field(gt=0)
    room_tag: list[str] = []
    cross_dept_allowed: bool = False
    is_available: bool = True
    authorized_subjects: list[str] = []


@router.put("/{dept}/rooms/{room_code}")
def edit_room(dept: str, room_code: str, req: EditRoomRequest,
             db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(RoomData).filter_by(dept_code=dept).first()
    if not row or not row.data:
        raise HTTPException(status_code=404, detail=f"No rooms found for {dept}")

    roster = list(row.data)
    idx = next((i for i, r in enumerate(roster) if r.get("room_code") == room_code), None)
    if idx is None:
        raise HTTPException(status_code=404, detail=f"Room '{room_code}' not found in {dept}")

    roster[idx] = {
        **roster[idx],
        "name": req.name.strip(),
        "building": req.building.strip(),
        "capacity": req.capacity,
        "room_tag": req.room_tag,
        "cross_dept_allowed": req.cross_dept_allowed,
        "is_available": req.is_available,
        "authorized_subjects": [c.strip() for c in (req.authorized_subjects or []) if c.strip()],
    }
    row.data = roster
    db.commit()

    return roster[idx]


@router.delete("/{dept}/rooms/{room_code}")
def delete_one_room(dept: str, room_code: str,
                     db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(RoomData).filter_by(dept_code=dept).first()
    if not row or not row.data:
        raise HTTPException(status_code=404, detail=f"No rooms found for {dept}")

    new_data = [r for r in row.data if r.get("room_code") != room_code]
    if len(new_data) == len(row.data):
        raise HTTPException(status_code=404, detail=f"Room '{room_code}' not found in {dept}")

    row.data = new_data
    db.commit()
    return {"status": "deleted", "room_code": room_code}


@router.delete("/{dept}/rooms")
def delete_rooms(dept: str, req: DeptResetConfirmRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    _require_dept_confirm(req.confirm, dept)
    db.query(RoomData).filter_by(dept_code=dept).delete()
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
    db.commit()
    return {"status": "deleted"}


@router.get("/{dept}/blocks")
def get_blocks(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    return row.data if row else []


class ManualBlockData(BaseModel):
    block_code: str
    program: str
    track: str
    year_level: int = Field(ge=1, le=4)
    semester: int = Field(ge=1, le=3)
    students: int = Field(gt=0)
    parent_block: str


@router.post("/{dept}/blocks/manual")
def add_block_manual(dept: str, req: ManualBlockData, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    if not row:
        row = BlockData(dept_code=dept, data=[])
        db.add(row)
        db.commit()
        db.refresh(row)

    # add_blocks_batch/add_blocks_auto already dedupe against existing
    # codes before creating — this single-block path never did, letting a
    # secretary create two blocks sharing a block_code (even in the same
    # semester), which breaks update_block/delete_block's lookup-by-code
    # logic (both assume block_code is effectively unique per semester).
    existing_codes = {
        (b.get("block_code", "").upper(), b.get("semester"))
        for b in row.data
    }
    if (req.block_code.upper(), req.semester) in existing_codes:
        raise HTTPException(
            status_code=400,
            detail=f"Block '{req.block_code}' already exists for semester {req.semester}."
        )

    new_data = list(row.data)
    new_data.append(req.dict())

    from sqlalchemy.orm.attributes import flag_modified
    row.data = new_data
    flag_modified(row, "data")
    db.commit()
    return {"status": "added"}


class BatchBlockRequest(BaseModel):
    program: str
    track: str = ""
    year_level: int = Field(ge=1, le=4)
    semester: int = Field(ge=1, le=3)
    count: int
    students: int = Field(gt=0)


@router.post("/{dept}/blocks/batch")
def add_blocks_batch(dept: str, req: BatchBlockRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    Creates several auto-lettered blocks (A, B, C...) for one program/year in
    a single call — one request instead of one per block, for when a
    secretary just needs "4 blocks" and doesn't care about individual codes
    yet (they can always rename/edit afterward).
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    if req.count < 1 or req.count > 26:
        raise HTTPException(status_code=400, detail="Count must be between 1 and 26.")

    program = req.program.upper()
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    if not row:
        row = BlockData(dept_code=dept, data=[])
        db.add(row)
        db.commit()
        db.refresh(row)

    existing = list(row.data)
    existing_codes = {b.get("block_code", "").upper() for b in existing}

    created = []
    letter_idx = 0
    while len(created) < req.count and letter_idx < 26:
        letter = chr(65 + letter_idx)
        code = f"{program}-{req.year_level}{letter}"
        letter_idx += 1
        if code.upper() in existing_codes:
            continue
        new_block = {
            "block_code": code, "program": program, "track": req.track,
            "year_level": req.year_level, "semester": req.semester,
            "students": req.students, "parent_block": ""
        }
        created.append(new_block)
        existing_codes.add(code.upper())

    if not created:
        raise HTTPException(status_code=400, detail="Couldn't generate any new block codes — try a different year or clear some existing blocks first.")

    from sqlalchemy.orm.attributes import flag_modified
    row.data = existing + created
    flag_modified(row, "data")
    db.commit()
    return {"status": "added", "blocks": created}


MAX_STUDENTS_PER_BLOCK = 40


class AutoBlockRequest(BaseModel):
    program: str
    track: str = ""
    year_level: int = Field(ge=1, le=4)
    semester: int = Field(ge=1, le=3)
    total_students: int


@router.post("/{dept}/blocks/auto")
def add_blocks_auto(dept: str, req: AutoBlockRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    The secretary enters ONE number — how many students are enrolled for
    this program/year — and the system works out how many blocks that
    needs (each capped at MAX_STUDENTS_PER_BLOCK) and creates them,
    auto-lettered, with enrollment spread as evenly as possible across them
    instead of maxing each one out before starting the next.
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    if req.total_students < 1:
        raise HTTPException(status_code=400, detail="Total students must be at least 1.")

    import math
    count = math.ceil(req.total_students / MAX_STUDENTS_PER_BLOCK)
    if count > 26:
        raise HTTPException(status_code=400, detail=f"{req.total_students} students would need more than 26 blocks — add them in smaller batches.")

    base, extra = divmod(req.total_students, count)
    sizes = [base + (1 if i < extra else 0) for i in range(count)]

    program = req.program.upper()
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    if not row:
        row = BlockData(dept_code=dept, data=[])
        db.add(row)
        db.commit()
        db.refresh(row)

    existing = list(row.data)
    existing_codes = {b.get("block_code", "").upper() for b in existing}

    created = []
    letter_idx = 0
    for size in sizes:
        while letter_idx < 26:
            letter = chr(65 + letter_idx)
            code = f"{program}-{req.year_level}{letter}"
            letter_idx += 1
            if code.upper() in existing_codes:
                continue
            new_block = {
                "block_code": code, "program": program, "track": req.track,
                "year_level": req.year_level, "semester": req.semester,
                "students": size, "parent_block": ""
            }
            created.append(new_block)
            existing_codes.add(code.upper())
            break

    if not created:
        raise HTTPException(status_code=400, detail="Couldn't generate any new block codes — try a different year or clear some existing blocks first.")

    from sqlalchemy.orm.attributes import flag_modified
    row.data = existing + created
    flag_modified(row, "data")
    db.commit()
    return {"status": "added", "blocks": created}


class BlockUpdateRequest(BaseModel):
    students: int = Field(gt=0)
    parent_block: str = ""


@router.put("/{dept}/blocks/{block_code}")
def update_block(dept: str, block_code: str, req: BlockUpdateRequest, semester: int | None = None,
                  db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"No blocks found for '{dept}'.")

    new_data = list(row.data)
    # block_code alone isn't unique -- the same code has one row per
    # semester (e.g. a "1 block per year level, per semester" dev-seed
    # produces "BSCRIM-1A" twice, once for sem 1 and once for sem 2). When
    # the caller tells us which semester, match that exact row; otherwise
    # fall back to the first match for older callers that don't send it.
    match = next(
        (b for b in new_data if b.get("block_code") == block_code
         and (semester is None or int(b.get("semester", 1) or 1) == semester)),
        None
    )
    if not match:
        raise HTTPException(status_code=404, detail=f"Block '{block_code}' not found.")
    if req.parent_block and req.parent_block == block_code:
        raise HTTPException(status_code=400, detail="A block cannot be linked to itself.")

    match["students"] = req.students
    match["parent_block"] = req.parent_block

    from sqlalchemy.orm.attributes import flag_modified
    row.data = new_data
    flag_modified(row, "data")
    db.commit()
    return {"status": "updated"}


@router.delete("/{dept}/blocks/{block_code}")
def delete_block(dept: str, block_code: str, semester: int | None = None,
                  db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(BlockData).filter_by(dept_code=dept).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"No blocks found for '{dept}'.")

    # Same non-uniqueness as update_block above: without a semester, this
    # used to delete every row sharing that code -- silently removing both
    # semesters' blocks when the user meant to delete just one.
    def _keep(b):
        if b.get("block_code") != block_code:
            return True
        return semester is not None and int(b.get("semester", 1) or 1) != semester

    new_data = [b for b in row.data if _keep(b)]
    if len(new_data) == len(row.data):
        raise HTTPException(status_code=404, detail=f"Block '{block_code}' not found.")
    # A block being linked to by other blocks as their parent would leave a
    # dangling parent_block reference — clear it rather than silently
    # leaving those blocks pointing at a block that no longer exists. Only
    # clear it on blocks from the SAME semester as the one actually
    # deleted — a sem-2 "BSCRIM-1A" pointing at this parent is still valid
    # if only the sem-1 "BSCRIM-1A" was removed.
    for b in new_data:
        if b.get("parent_block") == block_code and (
            semester is None or int(b.get("semester", 1) or 1) == semester
        ):
            b["parent_block"] = ""

    from sqlalchemy.orm.attributes import flag_modified
    row.data = new_data
    flag_modified(row, "data")
    db.commit()
    return {"status": "deleted"}


@router.delete("/{dept}/blocks")
def delete_blocks(dept: str, req: DeptResetConfirmRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    _require_dept_confirm(req.confirm, dept)
    db.query(BlockData).filter_by(dept_code=dept).delete()
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
    db.commit()
    return {"status": "deleted"}
class ReadinessCheckRequest(BaseModel):
    semester: int = 1


@router.post("/{dept}/schedule/readiness_check")
def readiness_check(dept: str, req: ReadinessCheckRequest, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)):
    """
    A fast, deterministic dry-run — NOT the real scheduler — that tells a
    secretary, before they even mark Ready, whether every major (non-GE)
    subject in the blocks they've configured has at least one qualified
    faculty member and one fitting room within THIS department's own
    rosters. GE subjects are out of scope: they depend on a cross-department
    faculty pool this department doesn't control, so checking them against
    this dept's own roster alone would always look broken.

    Checks every block currently on file for this department (the Blocks
    screen's real, secretary-entered enrollment — no more hardcoded block
    size) for the requested semester.
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
    faculty_data = faculty_row.data if faculty_row else []

    rooms_row = db.query(RoomData).filter_by(dept_code=dept).first()
    rooms_data = [r for r in (rooms_row.data if rooms_row else []) if r.get("is_available", True)]

    blocks_row = db.query(BlockData).filter_by(dept_code=dept).first()
    all_blocks = [b for b in (blocks_row.data if blocks_row else []) if int(b.get("semester", 1) or 1) == req.semester]

    programs = db.query(Program).filter_by(dept_code=dept).all()
    programs_by_code = {p.program_code.upper(): p for p in programs}

    issues = []
    subjects_checked = 0

    blocks_by_program_year = {}
    for b in all_blocks:
        key = (str(b.get("program", "")).upper(), int(b.get("year_level", 0) or 0))
        blocks_by_program_year.setdefault(key, []).append(b)

    for (program_code, year), year_blocks in blocks_by_program_year.items():
        prog = programs_by_code.get(program_code)
        if not prog:
            issues.append({
                "program": program_code, "year": None, "subject": None, "type": "PROGRAM_NOT_FOUND",
                "message": f"Program '{program_code}' has no uploaded curriculum."
            })
            continue

        year_subjects = [
            s for s in (prog.subjects or [])
            if s.get("year") == year and s.get("sem") == req.semester
            and (s.get("priority") or "").strip().lower() != "ge"
        ]

        # A parent block's real seat requirement for a Major subject is just
        # its own enrollment — a linked child is scheduled as its own,
        # separate section (see the scheduler), not combined here.
        for block in year_blocks:
            block_size = int(block.get("students", 0) or 0)
            block_code = block.get("block_code", "?")

            for s in year_subjects:
                subjects_checked += 1
                subject_tags = set(x.lower() for x in to_tag_list(s.get("specializations")))
                if subject_tags:
                    matching_faculty = [
                        f for f in faculty_data
                        if subject_tags & set(x.lower() for x in to_tag_list(f.get("specialization")))
                    ]
                    if not matching_faculty:
                        issues.append({
                            "program": program_code, "year": year, "subject": s.get("code"),
                            "type": "NO_FACULTY",
                            "message": (f"No faculty in {dept} matches specialization {sorted(subject_tags)} "
                                        f"for {s.get('code')} (block {block_code}).")
                        })

                room_tags = set(x.lower() for x in to_tag_list(s.get("room_tags")))
                fitting_rooms = [
                    r for r in rooms_data
                    if (r.get("capacity") or 0) >= block_size
                    and (not room_tags or room_tags & set(x.lower() for x in to_tag_list(r.get("room_tag"))))
                ]
                if not fitting_rooms:
                    issues.append({
                        "program": program_code, "year": year, "subject": s.get("code"),
                        "type": "NO_ROOM",
                        "message": (f"No room in {dept} has capacity ≥ {block_size} (block {block_code}'s "
                                    f"enrollment) with tag {sorted(room_tags) or 'any'} for {s.get('code')}.")
                    })

    return {
        "is_ready": len(issues) == 0,
        "subjects_checked": subjects_checked,
        "issues": issues
    }


class ReadyRequest(BaseModel):
    pass


@router.post("/{dept}/ready")
def set_ready(dept: str, req: ReadyRequest | None = None, db: Session = Depends(get_db),
              current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    # A department with no faculty uploaded can still be marked Ready, but
    # every subject would then get zero bids and the scheduler would fail
    # with a wall of NO_BIDS conflicts and no obvious cause. Catch it here
    # instead, at the one normal entry point for flipping Ready on.
    faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
    if not faculty_row or not faculty_row.data:
        raise HTTPException(
            status_code=400,
            detail=f"'{dept}' has no faculty uploaded yet. Upload a faculty file "
                   f"before marking this department Ready — otherwise every "
                   f"subject will fail to schedule with a NO_BIDS conflict."
        )

    # Same reasoning as the faculty guard above: a department marked Ready
    # with zero blocks on file would make the scheduler produce nothing for
    # it, and finish instantly with no visible error. Blocks now carry real,
    # secretary-entered enrollment (see the Blocks screen / BlockData) —
    # there's no longer a hardcoded count to fall back on.
    blocks_row = db.query(BlockData).filter_by(dept_code=dept).first()
    if not blocks_row or not blocks_row.data:
        raise HTTPException(
            status_code=400,
            detail=f"'{dept}' has no blocks added yet. Add at least one block "
                   f"(with a real enrollment count) before marking this "
                   f"department Ready."
        )

    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = True
    else:
        ready_row = DeptReady(dept_code=dept, is_ready=True)
        db.add(ready_row)
    db.commit()

    return {"status": "ready", "dept": dept}


@router.post("/{dept}/unready")
def set_not_ready(dept: str, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    """
    Explicit, secretary-initiated opposite of /ready -- lets a secretary
    resume editing their own data after marking Ready but before the admin
    has actually run the schedule, without waiting for an edit to happen
    first (uploads/edits elsewhere already flip is_ready off as a
    side-effect, but only once a change is made; this flips it off the
    moment the secretary decides to go back in, so the admin's status view
    reflects "not ready" immediately instead of lagging behind).
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
        db.commit()
    return {"status": "not_ready", "dept": dept}

class AssistantChatRequest(BaseModel):
    message: str
    context: dict | None = None


@router.post("/{dept}/assistant/chat")
def assistant_chat(dept: str, req: AssistantChatRequest,
                    current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    agent = DepartmentalAssistantAgent(dept)
    return agent.chat(req.message, context=req.context)


@router.get("/{dept}/status")
def dept_status(dept: str, db: Session = Depends(get_db),
                current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    programs = db.query(Program).filter_by(dept_code=dept).all()
    faculty = db.query(FacultyData).filter_by(dept_code=dept).first()
    rooms = db.query(RoomData).filter_by(dept_code=dept).first()
    ready = db.query(DeptReady).filter_by(dept_code=dept).first()

    return {
        "programs": {
            p.program_code: {
                "subjects": len(p.subjects),
                "year_levels": p.year_levels
            } for p in programs
        },
        "faculty_uploaded": bool(faculty and faculty.data),
        "rooms_uploaded": bool(rooms and rooms.data),
        "ready": ready.is_ready if ready else False
    }


def _assignment_category(subject_type, is_ge, subject_code=""):
    """Buckets an assignment into one of the three categories the Schedule
    Report color-codes by. PE/ROTC/NSTP is carved out of General Education
    first since secretaries think of it as its own distinct kind of class,
    not interchangeable with English/Math-style GE; everything else is
    either Major (non-GE) or General Education."""
    if (subject_code or "").strip().upper() in PE_CODES or (subject_code or "").strip().upper() in ROTC_NSTP_CODES:
        return "PE/ROTC/NSTP"
    if is_ge:
        return "General Education"
    return "Major"


@router.get("/{dept}/schedule/runs")
def get_dept_runs(dept: str, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleRun, ScheduleAssignment, ScheduleConflict

    # block_code -> program, so the Overall report can color-code by
    # program/track without needing a separate lookup per assignment.
    blocks_row = db.query(BlockData).filter_by(dept_code=dept).first()
    block_program_map = {b.get("block_code"): b.get("program") for b in (blocks_row.data if blocks_row else [])}

    # This dept's own rooms, by both code and name -- an assignment carries
    # room_code (globally unique, dept-prefixed) but falls back to room_name
    # when code is missing, so both need to be checked.
    rooms_row = db.query(RoomData).filter_by(dept_code=dept).first()
    own_room_codes = {r.get("room_code") for r in (rooms_row.data if rooms_row else []) if r.get("room_code")}
    own_room_names = {r.get("name") for r in (rooms_row.data if rooms_row else []) if r.get("name")}

    runs = db.query(ScheduleRun).order_by(ScheduleRun.created_at.desc()).all()
    result = []
    for run in runs:
        assignments = db.query(ScheduleAssignment).filter_by(
            run_id=run.id, dept_code=dept).all()
        conflicts = db.query(ScheduleConflict).filter_by(
            run_id=run.id, dept_code=dept).all()
        # This dept's own faculty can win a bid on ANY department's subject
        # via plain specialization-tag overlap (no GE/own-pool distinction
        # anymore) — those rows carry a different dept_code, so they'd never
        # show up in `assignments` above. Pull them separately, keyed by the
        # faculty's home department, regardless of whose block it is.
        cross_dept_assignments = db.query(ScheduleAssignment).filter_by(
            run_id=run.id, faculty_dept_code=dept).filter(
            ScheduleAssignment.dept_code != dept).all()

        # The mirror image of cross_dept_assignments: a DIFFERENT
        # department's block landed in one of THIS department's own rooms
        # (room.cross_dept_allowed made that possible). Those rows carry
        # dept_code != dept and never surface in `assignments` above, so a
        # secretary had no way to see who's actually using their rooms.
        rooms_used_by_others = [
            a for a in db.query(ScheduleAssignment).filter_by(run_id=run.id).filter(
                ScheduleAssignment.dept_code != dept).all()
            if (a.room_code and a.room_code in own_room_codes)
            or (not a.room_code and a.room_name in own_room_names)
        ]
        result.append({
            "run_id": run.id,
            "label": run.label,
            "semester": run.semester,
            "created_at": str(run.created_at),
            "assignments": [
                {
                    "block": a.block_code,
                    "subject": a.subject_code,
                    "faculty": a.faculty_name,
                    "room": a.room_code or a.room_name,
                    "time": f"{a.time_day} {a.time_start}-{a.time_end}",
                    "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
                    "program": block_program_map.get(a.block_code) or a.block_code
                } for a in assignments
            ],
            "cross_dept_assignments": [
                {
                    "block": a.block_code,
                    "subject": a.subject_code,
                    "faculty": a.faculty_name,
                    "room": a.room_code or a.room_name,
                    "time": f"{a.time_day} {a.time_start}-{a.time_end}",
                    "dept": a.dept_code,
                    "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
                    "program": block_program_map.get(a.block_code) or a.block_code
                } for a in cross_dept_assignments
            ],
            "rooms_used_by_others": [
                {
                    "block": a.block_code,
                    "subject": a.subject_code,
                    "faculty": a.faculty_name,
                    "room": a.room_code or a.room_name,
                    "time": f"{a.time_day} {a.time_start}-{a.time_end}",
                    "dept": a.dept_code,
                    "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
                    "program": block_program_map.get(a.block_code) or a.block_code
                } for a in rooms_used_by_others
            ],
            "conflicts": [
                {
                    "id": c.id,
                    "block": c.block_code,
                    "subject": c.subject_code,
                    "reason": c.reason,
                    "resolutions": c.resolutions,
                    "details": c.details,
                    "is_ge": c.is_ge,
                    "resolved": c.resolved,
                    "resolved_faculty": c.resolved_faculty,
                    "resolved_room": c.resolved_room,
                    "resolved_time": c.resolved_time
                } for c in conflicts
            ]
        })
    return result


@router.get("/{dept}/schedule/export/{run_id}/posters")
def export_schedule_posters(dept: str, run_id: int, poster_type: str = "block", target: str | None = None,
                            db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    Printable landscape PDF(s) meant to be posted on a classroom wall or
    room door — a real weekly timetable grid, not a spreadsheet.

    poster_type:
      - "block" (default): one page per block, or (with `target` set to a
        block_code) just that one block, one page.
      - "room": same, but one page per room / one target room.
      - "overall": a different shape entirely — the WHOLE department's
        timetable (every block/room/faculty at once) as a 4-page landscape
        tile meant to be printed and taped together into one big board.
        `target` is ignored for this type.
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleRun, ScheduleAssignment
    from services.export_service import (
        generate_block_posters_pdf, generate_room_posters_pdf, generate_overall_schedule_poster
    )

    run = db.query(ScheduleRun).filter_by(id=run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Schedule run not found")

    assignments = db.query(ScheduleAssignment).filter_by(run_id=run_id, dept_code=dept).all()
    if not assignments:
        raise HTTPException(status_code=404, detail=f"No assignments found for '{dept}' in this run.")

    semester_label = f"Semester {run.semester}"
    generated_label = str(run.created_at)[:10]

    if poster_type == "overall":
        pdf_buffer = generate_overall_schedule_poster(assignments, dept, semester_label, generated_label)
        filename = f"{dept}_Overall_Schedule_Run{run_id}.pdf"
    elif poster_type == "room":
        if target and not any(a.room_name == target for a in assignments):
            raise HTTPException(status_code=404, detail=f"Room '{target}' has no classes in this run.")
        pdf_buffer = generate_room_posters_pdf(assignments, dept, semester_label, generated_label, target_room=target)
        filename = f"{dept}_Room_Schedule_{target}_Run{run_id}.pdf" if target else f"{dept}_Room_Schedules_Run{run_id}.pdf"
    else:
        if target and not any(a.block_code == target for a in assignments):
            raise HTTPException(status_code=404, detail=f"Block '{target}' has no classes in this run.")
        pdf_buffer = generate_block_posters_pdf(assignments, dept, semester_label, generated_label, target_block=target)
        filename = f"{dept}_Block_Schedule_{target}_Run{run_id}.pdf" if target else f"{dept}_Block_Schedules_Run{run_id}.pdf"

    return StreamingResponse(
        pdf_buffer, media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


@router.post("/{dept}/schedule/conflicts/{conflict_id}/resolve_ai")
def generate_conflict_resolution(dept: str, conflict_id: int, db: Session = Depends(get_db),
                                 current_user: User = Depends(get_current_user)):
    """
    Generates (and caches) AI-suggested resolution options for ONE conflict,
    on demand — called the moment a secretary actually opens a conflict in
    the Conflicts tab. Deliberately not eager: run_schedule used to generate
    this for every conflict up front (hundreds per run), which with a real
    LLM key configured turns a several-second-per-call cost into a run that
    hangs for tens of minutes to hours. Paying that cost once, only for
    conflicts a human actually looks at, is the whole point of this endpoint.
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleConflict
    from agents.conflict_resolution_agent import ConflictResolutionAgent
    from routers.admin_router import rebuild_faculty, rebuild_rooms
    from core.models import Subject as SubjectModel, Block as BlockModel
    from services import schedule_apply

    conflict = db.query(ScheduleConflict).filter_by(id=conflict_id, dept_code=dept).first()
    if not conflict:
        raise HTTPException(status_code=404, detail="Conflict not found")

    # Already generated — reuse the cached STRATEGY text (title/description/
    # trade_offs/confidence/action_type) instead of spending another LLM
    # call on the same conflict. The concrete (faculty, room, time) attached
    # to each option is a different matter: it was only ever a snapshot of
    # what was free at generation time, and the schedule underneath it keeps
    # moving (new runs, other conflicts getting Accepted, faculty/room edits)
    # — returning that snapshot forever is exactly what let a secretary see
    # a confidently-worded "Will assign" for a slot someone else already
    # took. Every call below re-derives `candidate` fresh via the cheap,
    # deterministic find_candidate_slot search (no LLM involved), so the
    # expensive part stays cached while the part that actually goes stale
    # never does.
    result = conflict.resolutions

    subject_obj = schedule_apply.load_subject(db, dept, conflict.subject_code)

    # Prefer the real, current block (real enrollment — see BlockData); fall
    # back to whatever the conflict's own diagnostic snapshot recorded, for
    # a conflict from before a block existed on file or was later deleted.
    block_obj = schedule_apply.load_block(db, dept, conflict.block_code) if conflict.block_code else None
    if not block_obj and conflict.block_code:
        block_size = (conflict.details or {}).get("block_size")
        block_obj = BlockModel(
            block_code=conflict.block_code, dept_code=dept, program="",
            year_level=0, curriculum_code="",
            students=block_size if isinstance(block_size, int) else 0
        )

    faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
    rooms_row = db.query(RoomData).filter_by(dept_code=dept).first()
    own_faculty_pool = rebuild_faculty(faculty_row.data if faculty_row else [])
    own_room_pool = rebuild_rooms(rooms_row.data if rooms_row else [])

    # Every OTHER department's faculty pool, kept separate from own_faculty_pool
    # -- this is what lets the agent's list_cross_dept_faculty tool (and the
    # candidate-attachment step below) propose a specific named faculty
    # member from a different department, for the "room free, no own
    # faculty" case.
    other_depts_faculty_pool = []
    for f_row in db.query(FacultyData).filter(FacultyData.dept_code != dept).all():
        other_depts_faculty_pool.extend(rebuild_faculty(f_row.data or []))

    if not result:
        faculty_by_dept = {dept: own_faculty_pool}
        rooms_by_dept = {dept: own_room_pool}

        resolver = ConflictResolutionAgent()
        result = resolver.resolve(
            {"block": conflict.block_code, "subject": conflict.subject_code, "reason": conflict.reason},
            subject=subject_obj, block=block_obj,
            faculty_by_dept=faculty_by_dept, rooms_by_dept=rooms_by_dept,
            other_depts_faculty_pool=other_depts_faculty_pool
        )

    # Each strategic option ("relax specialization", "try a cross-department
    # room", ...) is just text from the LLM/fallback — it never names a real
    # faculty/room/time. Search for one concrete, schedulable candidate per
    # option using the SAME hard constraints the real scheduler runs, so
    # "Accept" in the UI can apply something guaranteed valid instead of
    # just recording a note. Options where nothing fits are left without a
    # candidate — the UI disables Accept for those and points at Manual
    # Overdrive instead.
    #
    # Run unconditionally — even when `result`'s strategy text came from
    # the cache above — against a freshly built `state` of what's actually
    # busy right now. A candidate cached from an earlier call is only ever
    # a snapshot of that moment; re-deriving it fresh on every call (cheap,
    # deterministic, no LLM) means a slot someone else took in the
    # meantime correctly disappears instead of being offered forever.
    if subject_obj and block_obj:
        state, _ = schedule_apply.build_state_from_run(db, conflict.run_id)
        all_rooms_pool = list(own_room_pool)
        for r_row in db.query(RoomData).filter(RoomData.dept_code != dept).all():
            all_rooms_pool.extend(rebuild_rooms(r_row.data or []))

        for opt in result.get("options", []):
            action = opt.get("action_type")
            if action == "relax_specialization":
                faculty, room, t = schedule_apply.find_candidate_slot(
                    subject_obj, block_obj, own_faculty_pool, own_room_pool, state, relax_specialization=True
                )
            elif action == "cross_dept_room":
                faculty, room, t = schedule_apply.find_candidate_slot(
                    subject_obj, block_obj, own_faculty_pool, all_rooms_pool, state, relax_specialization=False
                )
            elif action == "cross_dept_faculty":
                faculty, room, t = schedule_apply.find_candidate_slot(
                    subject_obj, block_obj, other_depts_faculty_pool, own_room_pool, state, relax_specialization=False
                )
            else:
                faculty, room, t = None, None, None

            opt["candidate"] = (
                {"faculty": faculty.name, "room": room.name, "time": schedule_apply.format_time(t)}
                if (faculty and room and t) else None
            )
            # The one explicit, mechanical safeguard behind "borrowing a
            # faculty member from another department always needs a
            # secretary's sign-off" — Auto-Resolve checks this flag rather
            # than relying solely on the agent remembering to never put
            # this option in a position it would get auto-applied from.
            opt["requires_secretary_approval"] = (action == "cross_dept_faculty")

    conflict.resolutions = result
    db.commit()
    return result


class ConflictResolutionRequest(BaseModel):
    conflict_id: int
    faculty: str
    room: str
    time: str
    title: str = "Manual Override"
    relax_specialization: bool = False
    # True for Manual Overdrive's "Run Validation Check" — runs the exact
    # same hard-constraint check, including room/faculty double-booking
    # against the live schedule, but writes nothing. A separate follow-up
    # call with dry_run=False (the "Accept" button) is what actually
    # commits it, so a secretary can see "this would work" before
    # anything real happens.
    dry_run: bool = False

@router.post("/{dept}/schedule/resolve")
def resolve_conflict(dept: str, req: ConflictResolutionRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    Validates the chosen (faculty, room, timeslot) against the same hard
    constraints the real scheduler enforces (core/csp.py) — this is the
    "Run Validation Check" the Manual Overdrive button runs (dry_run=True,
    nothing written), and it's also what an AI-suggestion "Accept" and
    Manual Overdrive's own "Accept" apply under the hood (dry_run=False).
    Only a real, non-dry-run pass writes an actual ScheduleAssignment and
    marks the conflict resolved; a failure returns why, instead of
    silently pretending to work.
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleConflict
    from services.outcome_memory import record
    from services import schedule_apply

    conflict_record = db.query(ScheduleConflict).filter_by(id=req.conflict_id, dept_code=dept).first()
    if not conflict_record:
        raise HTTPException(status_code=404, detail="Conflict not found")
    if conflict_record.resolved:
        raise HTTPException(status_code=400, detail="This conflict has already been resolved.")

    success, errors, assignment = schedule_apply.validate_and_apply(
        db, conflict_record, req.faculty, req.room, req.time,
        relax_specialization=req.relax_specialization, apply=not req.dry_run
    )

    if req.dry_run:
        # Nothing was written -- there's no outcome to record and no audit
        # entry to make, just whether this pick would actually hold up.
        return {"status": "success" if success else "failed", "valid": success,
                "errors": errors, "assignment": assignment}

    conflict_data = {
        "block": conflict_record.block_code,
        "subject": conflict_record.subject_code,
        "reason": conflict_record.reason
    }
    record(
        conflict=conflict_data,
        chosen_option={"title": req.title, "faculty": req.faculty, "room": req.room, "time": req.time},
        resolved_by=current_user.username,
        outcome="applied" if success else "rejected"
    )

    if not success:
        return {"status": "failed", "valid": False, "errors": errors}

    db.add(AuditLog(
        dept_code=dept,
        actor=current_user.role.capitalize(),
        action_type="Conflict Resolution",
        description=(f"Resolved {conflict_record.subject_code} / {conflict_record.block_code} via "
                      f"'{req.title}': {req.faculty}, {req.room}, {req.time}.")
    ))
    db.commit()

    return {"status": "success", "valid": True, "assignment": assignment}

class ManualSubjectRequest(BaseModel):
    code: str
    name: str
    units: int = Field(gt=0)
    additional_units: int = 0
    subject_type: str = "Lecture"
    specializations: str = ""
    room_tags: str = ""
    priority: str = ""
    program: str
    year: int = Field(ge=1, le=5)
    sem: int = Field(ge=1, le=3)
    requires_scheduling: bool = True


@router.post("/{dept}/subjects/manual")
def add_subject_manual(dept: str, req: ManualSubjectRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    program_code = req.program.upper()
    row = db.query(Program).filter_by(dept_code=dept, program_code=program_code).first()

    new_subj = {
        "code": req.code,
        "name": req.name,
        "units": req.units,
        "additional_units": req.additional_units,
        # Store as a real list, matching the shape Excel-uploaded subjects
        # already have -- req.specializations/room_tags arrive as a plain
        # comma-joined string from the form, and storing that raw would
        # make every later specialization/room-tag match iterate it
        # character by character instead of tag by tag.
        "specializations": to_tag_list(req.specializations),
        "room_tags": to_tag_list(req.room_tags),
        "priority": req.priority,
        "subject_type": req.subject_type,
        "year": req.year,
        "sem": req.sem,
        "requires_scheduling": req.requires_scheduling
    }

    if row:
        subjects = list(row.subjects or [])
        subjects.append(new_subj)
        row.subjects = subjects
        from sqlalchemy.orm.attributes import flag_modified
        flag_modified(row, "subjects")
    else:
        row = Program(dept_code=dept, program_code=program_code, subjects=[new_subj], year_levels=[], block_counts={})
        db.add(row)
        
    db.commit()
    return {"status": "added", "subject": req.code}


# GE subjects are shared system-wide -- the same course appears, byte for
# byte, in every department's curriculum, not as an independent per-
# department copy -- with ownership split between the two departments
# that actually author this category: CED owns the physical/civic-
# formation roster (PE activity GE requirements, ROTC/NSTP, and the
# "Euthenics" EU1xx pair -- "The University and I" / "The Family"); CAS
# owns every other GE subject (English, Math, Filipino, Social Science,
# Humanities, etc). Only the owning department (or an admin) may edit a
# GE subject's details at all, and doing so propagates to every
# department's curriculum -- see _ge_owner_dept() below.
_GE_CED_CODES = PE_CODES | ROTC_NSTP_CODES | {"EU111", "EU112"}


def _ge_owner_dept(code, priority):
    """None for a non-GE subject (no ownership restriction applies);
    otherwise "CED" or "CAS" depending on which GE roster the code is from."""
    if (priority or "").strip().lower() != "ge":
        return None
    return "CED" if (code or "").strip().upper() in _GE_CED_CODES else "CAS"


class SubjectUpdateRequest(BaseModel):
    name: str
    units: int = Field(gt=0)
    additional_units: int = 0
    subject_type: str = "Lecture"
    specializations: str = ""
    room_tags: str = ""
    priority: str = ""
    year: int = Field(ge=1, le=5)
    sem: int = Field(ge=1, le=3)
    requires_scheduling: bool = True


@router.put("/{dept}/subjects/{program}/{code}")
def update_subject(dept: str, program: str, code: str, req: SubjectUpdateRequest,
                    db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    program = program.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(Program).filter_by(dept_code=dept, program_code=program).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Program '{program}' not found in {dept}.")

    subjects = list(row.subjects or [])
    idx = next((i for i, s in enumerate(subjects) if s.get("code") == code), None)
    if idx is None:
        raise HTTPException(status_code=404, detail=f"Subject '{code}' not found in {program}.")

    # A GE subject can only be edited by the department that owns that
    # GE roster, even though the department making this request has its
    # own curriculum copy of the row -- GE details aren't locally owned.
    ge_owner = _ge_owner_dept(code, subjects[idx].get("priority"))
    if ge_owner and current_user.role != "admin" and dept != ge_owner:
        raise HTTPException(
            status_code=403,
            detail=f"'{code}' is a shared GE subject owned by {ge_owner} — only {ge_owner} can edit its details."
        )

    # Shared, catalog-level fields -- what the subject actually IS, same
    # fact regardless of which curriculum it's viewed from. year/sem are
    # deliberately excluded: that's where THIS curriculum places the
    # subject, which can legitimately differ program to program, so only
    # the program being edited gets its year/sem touched.
    shared_fields = {
        "name": req.name,
        "units": req.units,
        "additional_units": req.additional_units,
        "specializations": to_tag_list(req.specializations),
        "room_tags": to_tag_list(req.room_tags),
        "priority": req.priority,
        "subject_type": req.subject_type,
        "requires_scheduling": req.requires_scheduling,
        # Retired in favor of a direct subject_type selector -- cleared
        # (not just left stale) so the display fallback that infers Lab/Lec
        # hours from subject_type+units takes over cleanly.
        "lab_hours": None,
        "lec_hours": None,
    }

    subjects[idx] = {**subjects[idx], **shared_fields, "year": req.year, "sem": req.sem}
    row.subjects = subjects
    from sqlalchemy.orm.attributes import flag_modified
    flag_modified(row, "subjects")

    # A GE subject is the exact same course in every department's
    # curriculum, not an independent per-department copy -- so editing
    # one syncs it SYSTEM-WIDE, across every department, not just this
    # one's other programs. A non-GE subject (e.g. a cross-listed Major
    # course like CCMS's CP101) still only syncs within this same
    # department, since other departments' curricula don't carry it at
    # all under normal circumstances.
    candidate_rows = db.query(Program).all() if ge_owner else \
        db.query(Program).filter(Program.dept_code == dept).all()

    other_programs_updated = []
    for other_row in candidate_rows:
        if other_row.dept_code == dept and other_row.program_code == program:
            continue
        other_subjects = list(other_row.subjects or [])
        other_idx = next((i for i, s in enumerate(other_subjects) if s.get("code") == code), None)
        if other_idx is None:
            continue
        other_subjects[other_idx] = {**other_subjects[other_idx], **shared_fields}
        other_row.subjects = other_subjects
        flag_modified(other_row, "subjects")
        other_programs_updated.append(f"{other_row.dept_code}/{other_row.program_code}")

    db.commit()
    return {"status": "updated", "subject": code, "also_updated_in": other_programs_updated}


@router.delete("/{dept}/subjects/{program}/{code}")
def delete_subject(dept: str, program: str, code: str,
                    db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    program = program.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(Program).filter_by(dept_code=dept, program_code=program).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Program '{program}' not found in {dept}.")

    subjects = list(row.subjects or [])
    new_subjects = [s for s in subjects if s.get("code") != code]
    if len(new_subjects) == len(subjects):
        raise HTTPException(status_code=404, detail=f"Subject '{code}' not found in {program}.")

    row.subjects = new_subjects
    from sqlalchemy.orm.attributes import flag_modified
    flag_modified(row, "subjects")
    db.commit()
    return {"status": "deleted", "subject": code}


@router.get("/{dept}/subjects")
def get_dept_subjects(dept: str, db: Session = Depends(get_db),
                      current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    programs = db.query(Program).filter_by(dept_code=dept).all()
    all_subjects = []
    for prog in programs:
        for s in (prog.subjects or []):
            # Manually-added subjects (see /subjects/manual below) carry a
            # real lab_hours/lec_hours split entered by the secretary.
            # Excel-uploaded subjects never have these fields at all, so
            # only fall back to inferring lab/lec purely from subject_type
            # when the real split genuinely isn't there — otherwise a
            # subject entered as "2 lab / 3 lec" would incorrectly show up
            # as "5 lab / 0 lec" just because its subject_type is Laboratory.
            lab_hours = s.get("lab_hours")
            lec_hours = s.get("lec_hours")
            if lab_hours is not None or lec_hours is not None:
                lab_val = lab_hours or 0
                lec_val = lec_hours or 0
            else:
                is_lab = str(s.get("subject_type", "")).lower() == "laboratory"
                lab_val = s.get("units", 0) if is_lab else 0
                lec_val = 0 if is_lab else s.get("units", 0)

            all_subjects.append({
                "code": s.get("code"),
                "name": s.get("name"),
                "subject_type": s.get("subject_type", "Lecture"),
                "program": prog.program_code,
                "units": s.get("units", 0),
                "additional_units": s.get("additional_units", 0),
                "lab": lab_val,
                "lec": lec_val,
                "spec": s.get("specializations", ""),
                "tags": s.get("room_tags", ""),
                "cat": s.get("priority", ""),
                "year": s.get("year", 0),
                "sem": s.get("sem", 0),
                "requires_scheduling": s.get("requires_scheduling", True)
            })
    return all_subjects


class ScheduleConfigRequest(BaseModel):
    lecture_days: list
    lab_days: list
    saturday_subjects: list
    sunday_subjects: list


@router.post("/{dept}/schedule_config")
def save_schedule_config(dept: str, req: ScheduleConfigRequest,
                         db: Session = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(DeptScheduleConfig).filter_by(dept_code=dept).first()
    if row:
        row.lecture_days = req.lecture_days
        row.lab_days = req.lab_days
        row.saturday_subjects = req.saturday_subjects
        row.sunday_subjects = req.sunday_subjects
    else:
        row = DeptScheduleConfig(
            dept_code=dept,
            lecture_days=req.lecture_days,
            lab_days=req.lab_days,
            saturday_subjects=req.saturday_subjects,
            sunday_subjects=req.sunday_subjects
        )
        db.add(row)
    db.commit()
    return {"status": "saved"}


@router.get("/{dept}/schedule_config")
def get_schedule_config(dept: str, db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    row = db.query(DeptScheduleConfig).filter_by(dept_code=dept).first()
    if not row:
        return {
            "lecture_days": ["MW", "TTH", "F"],
            "lab_days": ["MW", "TTH", "F"],
            "saturday_subjects": [],
            "sunday_subjects": []
        }
    return {
        "lecture_days": row.lecture_days,
        "lab_days": row.lab_days,
        "saturday_subjects": row.saturday_subjects,
        "sunday_subjects": row.sunday_subjects
    }

@router.get("/{dept}/audit-logs")
def get_audit_logs(dept: str, skip: int = 0, limit: int = 100, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    
    logs = db.query(AuditLog).filter_by(dept_code=dept).order_by(AuditLog.created_at.desc()).offset(skip).limit(limit).all()
    total = db.query(AuditLog).filter_by(dept_code=dept).count()
    
    return {
        "items": [
            {
                "id": log.id,
                "time": str(log.created_at),
                "actor": log.actor,
                "type": log.action_type,
                "description": log.description
            } for log in logs
        ],
        "total": total,
        "skip": skip,
        "limit": limit
    }