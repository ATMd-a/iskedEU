from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from database import get_db
from models_db import Program, FacultyData, RoomData, DeptReady, BlockData, User, DeptScheduleConfig, AuditLog
from auth import get_current_user
from data.loader import load_subjects_from_excel, load_faculty_from_excel, load_rooms_from_excel
from services.audit import log_audit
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

    log_audit(
        db, current_user, "Subjects Uploaded",
        f"Uploaded {total_count} subject(s) across program(s): {', '.join(programs_loaded)}.",
        dept_code=dept,
    )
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
    # server-side enforcement that the caller means THIS department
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
    log_audit(db, current_user, "Subjects Deleted (All)", f"Deleted all subjects/programs for {dept}.", dept_code=dept)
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
        log_audit(db, current_user, "Program Deleted", f"Deleted program '{program}' from {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Faculty Uploaded", f"Uploaded {len(faculty)} faculty record(s) for {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Rooms Uploaded", f"Uploaded {len(rooms)} room record(s) for {dept}.", dept_code=dept)
    db.commit()

    # reset ready status — rooms changed, needs re-confirmation
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
        db.commit()

    return {"status": "uploaded", "count": len(rooms)}


def _annotate_cross_department(dept: str, faculty_list: list[dict], db: Session) -> list[dict]:
    """Flags each faculty member as 'cross_department' if their name is listed elsewhere, or their specialization overlaps another department's curriculum."""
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
    faculty_list = [{**f, "specialization": to_tag_list(f.get("specialization"))} for f in (row.data if row and row.data else [])]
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
        "specialization": to_tag_list(req.specialization),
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
    log_audit(db, current_user, "Faculty Created", f"Added faculty '{faculty_code}' ({req.name.strip()}) to {dept}.", dept_code=dept)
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
        "specialization": to_tag_list(req.specialization),
        "type": norm_type,
        "max_load": max_load,
        "availability": availability,
        "assigned_subjects": [c.strip() for c in (req.assigned_subjects or []) if c.strip()],
    }
    row.data = roster
    log_audit(db, current_user, "Faculty Updated", f"Updated faculty '{faculty_code}' in {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Faculty Deleted", f"Deleted faculty '{faculty_code}' from {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Faculty Deleted (All)", f"Deleted the entire faculty roster for {dept}.", dept_code=dept)
    db.commit()
    return {"status": "deleted"}


@router.get("/{dept}/rooms")
def get_rooms(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(RoomData).filter_by(dept_code=dept).first()
    return [{**r, "room_tag": to_tag_list(r.get("room_tag"))} for r in (row.data or [])] if row else []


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
        "room_tag": to_tag_list(req.room_tag),
        "cross_dept_allowed": req.cross_dept_allowed,
        "is_available": req.is_available,
        "authorized_subjects": [c.strip() for c in (req.authorized_subjects or []) if c.strip()],
    }
    roster.append(new_room)

    if row:
        row.data = roster
    else:
        db.add(RoomData(dept_code=dept, data=roster))
    log_audit(db, current_user, "Room Created", f"Added room '{room_code}' ({req.name.strip()}) to {dept}.", dept_code=dept)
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
        "room_tag": to_tag_list(req.room_tag),
        "cross_dept_allowed": req.cross_dept_allowed,
        "is_available": req.is_available,
        "authorized_subjects": [c.strip() for c in (req.authorized_subjects or []) if c.strip()],
    }
    row.data = roster
    log_audit(db, current_user, "Room Updated", f"Updated room '{room_code}' in {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Room Deleted", f"Deleted room '{room_code}' from {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Rooms Deleted (All)", f"Deleted all rooms for {dept}.", dept_code=dept)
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

    # block_code must be unique per semester (update_block/delete_block assume this)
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
    log_audit(db, current_user, "Block Created", f"Added block '{req.block_code}' ({req.program}) to {dept}.", dept_code=dept)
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
    """Creates several auto-lettered blocks (A, B, C...) for one program/year in a single call."""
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
    log_audit(db, current_user, "Blocks Created (Batch)", f"Added {len(created)} block(s) for {program} ({dept}): {', '.join(b['block_code'] for b in created)}.", dept_code=dept)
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
    """Splits total_students into auto-lettered blocks, each capped at MAX_STUDENTS_PER_BLOCK, spread evenly."""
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
    log_audit(db, current_user, "Blocks Created (Auto)", f"Added {len(created)} block(s) for {program} ({dept}): {', '.join(b['block_code'] for b in created)}.", dept_code=dept)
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
    # block_code is unique per semester, not globally -- match the exact semester when given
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
    log_audit(db, current_user, "Block Updated", f"Updated block '{block_code}' in {dept}.", dept_code=dept)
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

    def _keep(b):
        if b.get("block_code") != block_code:
            return True
        return semester is not None and int(b.get("semester", 1) or 1) != semester

    new_data = [b for b in row.data if _keep(b)]
    if len(new_data) == len(row.data):
        raise HTTPException(status_code=404, detail=f"Block '{block_code}' not found.")
    # clear dangling parent_block references, scoped to the same semester deleted
    for b in new_data:
        if b.get("parent_block") == block_code and (
            semester is None or int(b.get("semester", 1) or 1) == semester
        ):
            b["parent_block"] = ""

    from sqlalchemy.orm.attributes import flag_modified
    row.data = new_data
    flag_modified(row, "data")
    log_audit(db, current_user, "Block Deleted", f"Deleted block '{block_code}' from {dept}.", dept_code=dept)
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
    log_audit(db, current_user, "Blocks Deleted (All)", f"Deleted all blocks for {dept}.", dept_code=dept)
    db.commit()
    return {"status": "deleted"}
class ReadinessCheckRequest(BaseModel):
    semester: int = 1


@router.post("/{dept}/schedule/readiness_check")
def readiness_check(dept: str, req: ReadinessCheckRequest, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)):
    """Dry-run check: does every Major (non-GE) subject have a qualified faculty and fitting room in this dept's own rosters?"""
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

        for block in year_blocks:
            block_size = int(block.get("students", 0) or 0)
            block_code = block.get("block_code", "?")

            for s in year_subjects:
                subjects_checked += 1
                subject_tags = set(x.lower() for x in to_tag_list(s.get("specializations")))
                if subject_tags:
                    code_up = str(s.get("code") or "").strip().upper()
                    matching_faculty = [
                        f for f in faculty_data
                        if subject_tags & set(x.lower() for x in to_tag_list(f.get("specialization")))
                        or code_up in {str(c).strip().upper() for c in (f.get("assigned_subjects") or [])}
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

    faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
    if not faculty_row or not faculty_row.data:
        raise HTTPException(
            status_code=400,
            detail=f"'{dept}' has no faculty uploaded yet. Upload a faculty file "
                   f"before marking this department Ready — otherwise every "
                   f"subject will fail to schedule with a NO_BIDS conflict."
        )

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
    log_audit(db, current_user, "Department Marked Ready", f"Marked {dept} ready for schedule generation.", dept_code=dept)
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
        log_audit(db, current_user, "Department Marked Not Ready", f"Marked {dept} not ready (resumed editing).", dept_code=dept)
        db.commit()
    return {"status": "not_ready", "dept": dept}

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
    """Buckets an assignment into PE/ROTC/NSTP, General Education, or Major for Schedule Report color-coding."""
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

    # block_code -> program, for Overall report color-coding
    blocks_row = db.query(BlockData).filter_by(dept_code=dept).first()
    block_program_map = {b.get("block_code"): b.get("program") for b in (blocks_row.data if blocks_row else [])}

    # this dept's own rooms, by both code and name (assignments fall back to name when code is missing)
    rooms_row = db.query(RoomData).filter_by(dept_code=dept).first()
    own_room_codes = {r.get("room_code") for r in (rooms_row.data if rooms_row else []) if r.get("room_code")}
    own_room_names = {r.get("name") for r in (rooms_row.data if rooms_row else []) if r.get("name")}

    # room_code/name -> the department that actually owns that room, across every department
    room_dept_map = {}
    for rooms_row_any in db.query(RoomData).all():
        for r in (rooms_row_any.data or []):
            if r.get("room_code"):
                room_dept_map[r["room_code"]] = rooms_row_any.dept_code
            if r.get("name"):
                room_dept_map.setdefault(r["name"], rooms_row_any.dept_code)

    runs = db.query(ScheduleRun).order_by(ScheduleRun.created_at.desc()).all()
    result = []
    for run in runs:
        assignments = db.query(ScheduleAssignment).filter_by(
            run_id=run.id, dept_code=dept).all()
        conflicts = db.query(ScheduleConflict).filter_by(
            run_id=run.id, dept_code=dept).all()
        # this dept's own faculty teaching another dept's block, keyed by faculty's home department
        cross_dept_assignments = db.query(ScheduleAssignment).filter_by(
            run_id=run.id, faculty_dept_code=dept).filter(
            ScheduleAssignment.dept_code != dept).all()

        # another dept's block placed in one of THIS dept's own rooms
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
                    "section_code": a.section_code,
                    "subject": a.subject_code,
                    "faculty": a.faculty_name,
                    "room": a.room_code or a.room_name,
                    "room_dept": room_dept_map.get(a.room_code) or room_dept_map.get(a.room_name),
                    "time": f"{a.time_day} {a.time_start}-{a.time_end}",
                    "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
                    "program": block_program_map.get(a.block_code) or a.block_code
                } for a in assignments
            ],
            "cross_dept_assignments": [
                {
                    "block": a.block_code,
                    "section_code": a.section_code,
                    "subject": a.subject_code,
                    "faculty": a.faculty_name,
                    "room": a.room_code or a.room_name,
                    "room_dept": room_dept_map.get(a.room_code) or room_dept_map.get(a.room_name),
                    "time": f"{a.time_day} {a.time_start}-{a.time_end}",
                    "dept": a.dept_code,
                    "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
                    "program": block_program_map.get(a.block_code) or a.block_code
                } for a in cross_dept_assignments
            ],
            "rooms_used_by_others": [
                {
                    "block": a.block_code,
                    "section_code": a.section_code,
                    "subject": a.subject_code,
                    "faculty": a.faculty_name,
                    "room": a.room_code or a.room_name,
                    "room_dept": room_dept_map.get(a.room_code) or room_dept_map.get(a.room_name),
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
                    "resolved": c.resolved
                } for c in conflicts
            ]
        })
    return result


class EditSectionCodeRequest(BaseModel):
    new_code: str


@router.get("/{dept}/schedule/{run_id}/sections")
def get_run_sections(dept: str, run_id: int, db: Session = Depends(get_db),
                     current_user: User = Depends(get_current_user)):
    """Lists every distinct section (one room+time+faculty occurrence of a subject) in this run,
    with the block(s) sharing it. Backfills a random section_code for any pre-feature row that's missing one."""
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleAssignment
    from core.models import generate_section_code

    assignments = db.query(ScheduleAssignment).filter_by(run_id=run_id, dept_code=dept).all()

    # legacy rows from before this feature have no section_code yet — group them by what actually
    # makes them one section (same subject in the same room/time with the same faculty), then backfill.
    existing_codes = {a.section_code for a in assignments if a.section_code}
    groups = {}
    for a in assignments:
        if a.section_code:
            continue
        key = (a.subject_code, a.room_code or a.room_name, a.faculty_code or a.faculty_name,
               a.time_day, a.time_start, a.time_end)
        groups.setdefault(key, []).append(a)
    if groups:
        for rows in groups.values():
            code = generate_section_code(existing_codes)
            existing_codes.add(code)
            for a in rows:
                a.section_code = code
        db.commit()

    sections = {}
    for a in assignments:
        s = sections.setdefault(a.section_code, {
            "section_code": a.section_code,
            "subject": a.subject_code,
            "faculty": a.faculty_name,
            "room": a.room_code or a.room_name,
            "time": f"{a.time_day} {a.time_start}-{a.time_end}",
            "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
            "blocks": []
        })
        s["blocks"].append(a.block_code)

    return sorted(sections.values(), key=lambda s: (s["subject"] or "", s["section_code"]))


@router.put("/{dept}/schedule/{run_id}/sections/{section_code}")
def edit_section_code(dept: str, run_id: int, section_code: str, req: EditSectionCodeRequest,
                      db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleAssignment

    new_code = req.new_code.strip().upper()
    if not new_code:
        raise HTTPException(status_code=400, detail="Section code can't be empty.")

    rows = db.query(ScheduleAssignment).filter_by(run_id=run_id, dept_code=dept, section_code=section_code).all()
    if not rows:
        raise HTTPException(status_code=404, detail=f"Section '{section_code}' not found in this run.")

    if new_code != section_code:
        clash = db.query(ScheduleAssignment).filter_by(run_id=run_id, dept_code=dept, section_code=new_code).first()
        if clash:
            raise HTTPException(status_code=400, detail=f"Section code '{new_code}' is already used by another section in this run.")

    for r in rows:
        r.section_code = new_code
    db.commit()

    log_audit(db, current_user, "Section Code Edited",
             f"Renamed section '{section_code}' to '{new_code}' in {dept} (run #{run_id}).", dept_code=dept)

    return {"status": "updated", "section_code": new_code}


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
        if target:
            # the Schedule Report's room filter/dropdown shows room_code when a room has one,
            # falling back to room_name otherwise — accept either, then resolve to the real
            # room_name the PDF generator actually groups by.
            match = next((a for a in assignments if a.room_code == target or a.room_name == target), None)
            if not match:
                raise HTTPException(status_code=404, detail=f"Room '{target}' has no classes in this run.")
            target = match.room_name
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
    from core.models import Block as BlockModel
    from services import schedule_apply

    conflict = db.query(ScheduleConflict).filter_by(id=conflict_id, dept_code=dept).first()
    if not conflict:
        raise HTTPException(status_code=404, detail="Conflict not found")

    # reuse cached strategy text, but re-derive each option's concrete candidate fresh (schedule state may have moved on)
    result = conflict.resolutions

    subject_obj = schedule_apply.load_subject(db, dept, conflict.subject_code)

    # prefer the real, current block; fall back to the conflict's diagnostic snapshot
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

    # every OTHER department's faculty pool, for the "room free, no own faculty" case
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

    # Attach a concrete, schedulable candidate to each option, re-derived fresh every call.
    # Options where nothing fits are left without one — the UI points at Manual assignments instead.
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
            # borrowing a faculty member from another dept always needs a secretary's sign-off
            opt["requires_secretary_approval"] = (action == "cross_dept_faculty")

    conflict.resolutions = result
    db.commit()
    return result


@router.get("/{dept}/schedule/conflicts/{conflict_id}/manual_options")
def get_manual_assignment_options(dept: str, conflict_id: int, faculty: str | None = None,
                                  db: Session = Depends(get_db),
                                  current_user: User = Depends(get_current_user)):
    """
    Feeds the Manual Assignment / Override form:
    1. Faculty:
       - ALL faculty within `dept` (relaxing specialization so any in-dept faculty can be manually assigned).
       - Faculty outside `dept` ONLY when their specialization (or assigned_subjects) matches the subject.
       - Prioritizes in-dept faculty first (with specialization matches at the very top), then outside-dept.
    2. Rooms:
       - All available rooms across departments that match the subject's room tag & block capacity.
       - Prioritizes rooms within `dept` first, followed by outside-dept rooms.
    3. Timeslots:
       - Combined available timeslots where the selected faculty, room, and block are all free.
    """
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    import dataclasses
    from models_db import ScheduleConflict
    from routers.admin_router import rebuild_faculty, rebuild_rooms
    from core.models import Block as BlockModel, TimeRange
    from core.csp import CSP
    from core.cnp_scheduler import get_timeslots_for_subject
    from services import schedule_apply

    conflict = db.query(ScheduleConflict).filter_by(id=conflict_id, dept_code=dept).first()
    if not conflict:
        raise HTTPException(status_code=404, detail="Conflict not found")

    subject = schedule_apply.load_subject(db, dept, conflict.subject_code)
    block = schedule_apply.load_block(db, dept, conflict.block_code) if conflict.block_code else None
    if not block and conflict.block_code:
        block_size = (conflict.details or {}).get("block_size")
        block = BlockModel(
            block_code=conflict.block_code, dept_code=dept, program="",
            year_level=0, curriculum_code="",
            students=block_size if isinstance(block_size, int) else 0
        )
    if not subject or not block:
        return {"faculty": [], "rooms": [], "faculty_availability": [],
                "detail": "Subject or block could not be loaded for this conflict."}

    # 1. Build Faculty Pool:
    #    - All in-department faculty
    #    - Outside-department faculty ONLY if their specialization matches the subject
    subj_specs = {s.strip().lower() for s in (subject.specializations or []) if s.strip()}
    subj_code_up = (subject.code or "").strip().upper()

    def matches_subject_spec(f_obj) -> bool:
        if not subj_specs:
            return True
        f_specs = {s.strip().lower() for s in (f_obj.specialization or []) if s.strip()}
        f_assigned = {s.strip().upper() for s in (getattr(f_obj, "assigned_subjects", None) or []) if s.strip()}
        return bool(subj_specs & f_specs) or (subj_code_up in f_assigned)

    own_faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
    own_faculty = rebuild_faculty(own_faculty_row.data if own_faculty_row else [])

    other_faculty = []
    for f_row in db.query(FacultyData).filter(FacultyData.dept_code != dept).all():
        for f_obj in rebuild_faculty(f_row.data or []):
            if matches_subject_spec(f_obj):
                other_faculty.append(f_obj)

    faculty_pool = own_faculty + other_faculty

    # 2. Build Room Pool:
    #    - All available rooms in `dept` first, then available rooms from other departments
    own_rooms_row = db.query(RoomData).filter_by(dept_code=dept).first()
    own_rooms = [r for r in rebuild_rooms(own_rooms_row.data if own_rooms_row else []) if r.is_available]

    other_rooms = []
    for r_row in db.query(RoomData).filter(RoomData.dept_code != dept).all():
        other_rooms.extend([r for r in rebuild_rooms(r_row.data or []) if r.is_available])

    # Own department rooms prioritized first, then outside department rooms
    room_pool = own_rooms + other_rooms

    state, run_rows = schedule_apply.build_state_from_run(db, conflict.run_id)
    units_lookup = schedule_apply.subject_units_lookup(db)

    # Keep room_tags intact on check_subject so CSP.validate_room_time enforces room tag matching,
    # while specializations=[] allows in-dept faculty without the tag to still be validated.
    check_subject = dataclasses.replace(subject, specializations=[])
    slots = [TimeRange(d, s, e) for d, s, e in get_timeslots_for_subject(subject, {}, "standard")]

    # timeslot -> rooms usable for this block (matches room tag, capacity, lab rules, and free at `t`)
    rooms_for_slot = {}
    for t in slots:
        usable = [r for r in room_pool if CSP.validate_room_time(check_subject, r, block, t, state)[0]]
        if usable:
            rooms_for_slot[schedule_apply.format_time(t)] = usable

    def faculty_free_slots(f_obj):
        f_loaded = dataclasses.replace(
            f_obj, current_load=schedule_apply.compute_faculty_current_load(f_obj.name, run_rows, units_lookup)
        )
        return f_loaded, [t for t in slots if CSP.validate_faculty(f_loaded, check_subject, t, state)[0]]

    available_faculty = []
    selected = None
    for f_obj in faculty_pool:
        f_loaded, free = faculty_free_slots(f_obj)
        workable = [t for t in free if schedule_apply.format_time(t) in rooms_for_slot]
        f_dept = (f_obj.dept_code or dept).upper()
        is_in_dept = (f_dept == dept)
        spec_match = matches_subject_spec(f_obj)

        # Include all in-dept faculty and spec-matched outside-dept faculty who have workable slots
        if not workable:
            continue

        available_faculty.append({
            "faculty_code": f_obj.faculty_code,
            "name": f_obj.name,
            "dept_code": f_dept,
            "in_dept": is_in_dept,
            "spec_match": spec_match,
            "current_load": f_loaded.current_load,
            "max_load": f_obj.max_load,
            "free_slot_count": len(workable),
        })
        if faculty and f_obj.name == faculty:
            selected = (f_loaded, workable)

    # Sort Faculty: Within Department first (spec match first, then non-spec match), then Outside Department
    available_faculty.sort(key=lambda x: (0 if x["in_dept"] else 1, 0 if x["spec_match"] else 1, x["name"]))

    out = {"faculty": available_faculty, "rooms": [], "faculty_availability": []}

    if faculty:
        if selected is None:
            match = next((f_obj for f_obj in faculty_pool if f_obj.name == faculty), None)
            if match:
                out["faculty_availability"] = [
                    {"day": a.day, "start": a.start, "end": a.end} for a in (match.availability or [])
                ]
            return out

        f_loaded, workable = selected
        out["faculty_availability"] = [
            {"day": a.day, "start": a.start, "end": a.end} for a in (f_loaded.availability or [])
        ]
        workable_keys = [schedule_apply.format_time(t) for t in workable]
        for r in room_pool:
            room_slots = [k for k in workable_keys if r in rooms_for_slot.get(k, [])]
            if room_slots:
                r_dept = (r.dept_code or dept).upper()
                out["rooms"].append({
                    "room_code": r.room_code,
                    "name": r.name,
                    "dept_code": r_dept,
                    "in_dept": (r_dept == dept),
                    "building": r.building,
                    "capacity": r.capacity,
                    "room_tag": r.room_tag,
                    "timeslots": room_slots,
                })

        # Sort Rooms: Within Department first, then Outside Department
        out["rooms"].sort(key=lambda r: (0 if r["in_dept"] else 1, r["name"]))

    return out


class ConflictResolutionRequest(BaseModel):
    conflict_id: int
    faculty: str
    room: str
    time: str
    title: str = "Manual Assignments"
    relax_specialization: bool = False
    dry_run: bool = False  # True = validate only, write nothing (Manual Assignments' "Run Validation Check")

@router.post("/{dept}/schedule/resolve")
def resolve_conflict(dept: str, req: ConflictResolutionRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Validates a (faculty, room, timeslot) pick against the real hard constraints; applies it unless dry_run."""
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

    log_audit(
        db, current_user, "Conflict Resolution",
        (f"Resolved {conflict_record.subject_code} / {conflict_record.block_code} via "
         f"'{req.title}': {req.faculty}, {req.room}, {req.time}."),
        dept_code=dept,
    )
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
        # stored as a real list, matching Excel-uploaded subjects (not the raw comma-joined form string)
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

    log_audit(db, current_user, "Subject Created", f"Added subject '{req.code}' ({req.name}) to {program_code} in {dept}.", dept_code=dept)
    db.commit()
    return {"status": "added", "subject": req.code}


# GE subjects are shared system-wide; CED owns PE/ROTC/NSTP/Euthenics, CAS owns the rest.
# Only the owning department (or an admin) may edit a GE subject's details.
_GE_CED_CODES = PE_CODES | ROTC_NSTP_CODES | {"EU111", "EU112"}


def _ge_owner_dept(code, priority):
    """None for a non-GE subject; otherwise "CED" or "CAS"."""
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

    ge_owner = _ge_owner_dept(code, subjects[idx].get("priority"))
    if ge_owner and current_user.role != "admin" and dept != ge_owner:
        raise HTTPException(
            status_code=403,
            detail=f"'{code}' is a shared GE subject owned by {ge_owner} — only {ge_owner} can edit its details."
        )

    # catalog-level fields shared across curricula; year/sem stay per-program (excluded here)
    shared_fields = {
        "name": req.name,
        "units": req.units,
        "additional_units": req.additional_units,
        "specializations": to_tag_list(req.specializations),
        "room_tags": to_tag_list(req.room_tags),
        "priority": req.priority,
        "subject_type": req.subject_type,
        "requires_scheduling": req.requires_scheduling,
        # cleared, not left stale -- retired in favor of the subject_type selector
        "lab_hours": None,
        "lec_hours": None,
    }

    subjects[idx] = {**subjects[idx], **shared_fields, "year": req.year, "sem": req.sem}
    row.subjects = subjects
    from sqlalchemy.orm.attributes import flag_modified
    flag_modified(row, "subjects")

    # a GE subject syncs system-wide; a non-GE subject only syncs within this department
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

    sync_note = f" (synced to {', '.join(other_programs_updated)})" if other_programs_updated else ""
    log_audit(db, current_user, "Subject Updated", f"Updated subject '{code}' in {program} ({dept}){sync_note}.", dept_code=dept)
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
    log_audit(db, current_user, "Subject Deleted", f"Deleted subject '{code}' from {program} ({dept}).", dept_code=dept)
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
            # only infer lab/lec from subject_type when no real split was entered manually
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
                "spec": to_tag_list(s.get("specializations", "")),
                "tags": to_tag_list(s.get("room_tags", "")),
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
    log_audit(db, current_user, "Schedule Config Updated", f"Updated schedule day/weekend config for {dept}.", dept_code=dept)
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