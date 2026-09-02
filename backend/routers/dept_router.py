from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from database import get_db
from models_db import Program, FacultyData, RoomData, DeptReady, BlockData, User, DeptScheduleConfig, AuditLog
from auth import get_current_user, require_secretary
from data.loader import load_subjects_from_excel, load_faculty_from_excel, load_rooms_from_excel
from agents.departmental_assistant_agent import DepartmentalAssistantAgent
import os, shutil

from dataclasses import asdict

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

@router.delete("/{dept}/subjects")
def delete_all_subjects(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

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


@router.get("/{dept}/faculty")
def get_faculty(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    row = db.query(FacultyData).filter_by(dept_code=dept).first()
    return row.data if row else []


@router.delete("/{dept}/faculty")
def delete_faculty(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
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


@router.delete("/{dept}/rooms")
def delete_rooms(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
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
    year_level: int
    semester: int
    students: int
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
    
    new_data = list(row.data)
    new_data.append(req.dict())
    
    from sqlalchemy.orm.attributes import flag_modified
    row.data = new_data
    flag_modified(row, "data")
    db.commit()
    return {"status": "added"}


@router.delete("/{dept}/blocks")
def delete_blocks(dept: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    db.query(BlockData).filter_by(dept_code=dept).delete()
    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = False
    db.commit()
    return {"status": "deleted"}
class ReadyRequest(BaseModel):
    program_block_counts: dict


@router.post("/{dept}/ready")
def set_ready(dept: str, req: ReadyRequest, db: Session = Depends(get_db),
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

    for program, block_counts in req.program_block_counts.items():
        program = program.upper()
        row = db.query(Program).filter_by(dept_code=dept, program_code=program).first()
        if row:
            row.block_counts = block_counts
            db.commit()
        else:
            # Previously this silently did nothing: the department still
            # got marked Ready with zero block_counts saved, which makes
            # the scheduler produce zero blocks and finish instantly with
            # no visible error. Surface it instead.
            raise HTTPException(
                status_code=400,
                detail=f"No program '{program}' found under department '{dept}'. "
                       f"Block counts were not saved — check that the program code "
                       f"matches exactly what was uploaded in the subjects file."
            )

    ready_row = db.query(DeptReady).filter_by(dept_code=dept).first()
    if ready_row:
        ready_row.is_ready = True
    else:
        ready_row = DeptReady(dept_code=dept, is_ready=True)
        db.add(ready_row)
    db.commit()

    return {"status": "ready", "dept": dept}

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


@router.get("/{dept}/schedule/runs")
def get_dept_runs(dept: str, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    from models_db import ScheduleRun, ScheduleAssignment, ScheduleConflict

    runs = db.query(ScheduleRun).order_by(ScheduleRun.created_at.desc()).all()
    result = []
    for run in runs:
        assignments = db.query(ScheduleAssignment).filter_by(
            run_id=run.id, dept_code=dept).all()
        conflicts = db.query(ScheduleConflict).filter_by(
            run_id=run.id, dept_code=dept).all()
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
                    "room": a.room_name,
                    "time": f"{a.time_day} {a.time_start}-{a.time_end}"
                } for a in assignments
            ],
            "conflicts": [
                {
                    "id": c.id,
                    "block": c.block_code,
                    "subject": c.subject_code,
                    "reason": c.reason,
                    "resolutions": c.resolutions,
                    "details": c.details
                } for c in conflicts
            ]
        })
    return result

class ConflictResolutionRequest(BaseModel):
    conflict_id: int
    resolution: dict

@router.post("/{dept}/schedule/resolve")
def resolve_conflict(dept: str, req: ConflictResolutionRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")
    
    from models_db import ScheduleConflict
    from services.outcome_memory import record
    
    conflict_record = db.query(ScheduleConflict).filter_by(id=req.conflict_id, dept_code=dept).first()
    if not conflict_record:
        raise HTTPException(status_code=404, detail="Conflict not found")
    
    conflict_data = {
        "block": conflict_record.block_code,
        "subject": conflict_record.subject_code,
        "reason": conflict_record.reason
    }
    
    record(conflict=conflict_data, chosen_option=req.resolution, resolved_by=current_user.username, outcome="pending")
    
    db.add(AuditLog(
        dept_code=dept,
        actor=current_user.role.capitalize(),
        action_type="Conflict Resolution",
        description=f"Resolved conflict for {conflict_record.subject_code} / {conflict_record.block_code}. Selected option: {req.resolution.get('title', 'Manual Override')}."
    ))
    db.commit()
    
    return {"status": "success", "message": "Resolution saved to memory"}

class ManualSubjectRequest(BaseModel):
    code: str
    name: str
    units: int
    lab_hours: int = 0
    lec_hours: int = 0
    specializations: str = ""
    room_tags: str = ""
    priority: str = ""
    program: str
    year: int = 0
    sem: int = 0


@router.post("/{dept}/subjects/manual")
def add_subject_manual(dept: str, req: ManualSubjectRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    if current_user.role != "admin" and (current_user.dept_code or "").upper() != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    program_code = req.program.upper()
    row = db.query(Program).filter_by(dept_code=dept, program_code=program_code).first()
    
    subject_type = "Laboratory" if req.lab_hours > 0 else "Lecture"
    new_subj = {
        "code": req.code,
        "name": req.name,
        "units": req.units,
        "lab_hours": req.lab_hours,
        "lec_hours": req.lec_hours,
        "specializations": req.specializations,
        "room_tags": req.room_tags,
        "priority": req.priority,
        "subject_type": subject_type,
        "year": req.year,
        "sem": req.sem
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
                "lab": lab_val,
                "lec": lec_val,
                "spec": s.get("specializations", ""),
                "tags": s.get("room_tags", ""),
                "cat": s.get("priority", ""),
                "year": s.get("year", 0),
                "sem": s.get("sem", 0)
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