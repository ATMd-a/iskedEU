from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from database import get_db
from models_db import Program, FacultyData, RoomData, DeptReady
from auth import get_current_user, require_secretary
from models_db import User
from data.loader import load_subjects_from_excel, load_faculty_from_excel, load_rooms_from_excel
from agents.departmental_assistant_agent import DepartmentalAssistantAgent
from models_db import DeptScheduleConfig
import os, shutil

from dataclasses import asdict

router = APIRouter(prefix="/dept", tags=["dept"])


def get_dept(current_user: User = Depends(get_current_user)) -> str:
    if current_user.role == "admin":
        raise HTTPException(status_code=403, detail="Admins use /admin routes")
    return current_user.dept_code


@router.post("/{dept}/upload/subjects/{program}")
def upload_subjects(dept: str, program: str, file: UploadFile = File(...),
                    db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)):
    dept = dept.upper()
    program = program.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    temp_path = os.path.join("data", f"_uploaded_{dept}_{program}_subjects.xlsx")
    with open(temp_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    subjects = load_subjects_from_excel(temp_path)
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
    db.commit()

    return {"status": "uploaded", "count": len(subjects), "program": program, "year_levels": year_levels}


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


class ReadyRequest(BaseModel):
    program_block_counts: dict


@router.post("/{dept}/ready")
def set_ready(dept: str, req: ReadyRequest, db: Session = Depends(get_db),
              current_user: User = Depends(get_current_user)):
    dept = dept.upper()

    if current_user.role != "admin" and current_user.dept_code != dept:
        raise HTTPException(status_code=403, detail="Not your department")

    for program, block_counts in req.program_block_counts.items():
        program = program.upper()
        row = db.query(Program).filter_by(dept_code=dept, program_code=program).first()
        if row:
            row.block_counts = block_counts
            db.commit()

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
                    "block": c.block_code,
                    "subject": c.subject_code,
                    "reason": c.reason
                } for c in conflicts
            ]
        })
    return result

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
            all_subjects.append({
                "code": s.get("code"),
                "name": s.get("name"),
                "subject_type": s.get("subject_type", "Lecture"),
                "program": prog.program_code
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