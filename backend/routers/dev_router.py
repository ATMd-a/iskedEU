"""
Developer-only setup tools for admins: seeds department accounts and bulk-loads
sample data from backend/dev_data/<DEPT_CODE>/ (files named *FACULTY*/*ROOM*/other).
"""

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import List, Optional
from pathlib import Path
from dataclasses import asdict
import math
import re
import shutil
import openpyxl

from database import get_db
from models_db import User, Program, FacultyData, RoomData, DeptReady, BlockData
from sqlalchemy.orm.attributes import flag_modified
from auth import get_current_user, hash_password
from data.loader import load_subjects_from_excel, load_faculty_from_excel, load_rooms_from_excel

router = APIRouter(prefix="/admin/dev", tags=["dev"])

# The 10 departments "Seed 10 Department Accounts" creates.
DEPARTMENTS = [
    ("CAFA", "College of Architecture and Fine Arts"),
    ("CAS", "College of Arts and Sciences"),
    ("CBA", "College of Business and Accountancy"),
    ("CCMS", "College of Computing and Multimedia Studies"),
    ("CCJC", "College of Criminal Justice and Criminology"),
    ("CED", "College of Education"),
    ("CENG", "College of Engineering"),
    ("CIHTM", "College of International Hospitality and Tourism Management"),
    ("CME", "College of Maritime Education"),
    ("CNAHS", "College of Nursing and Allied Health Sciences"),
]

DEV_DATA_DIR = Path(__file__).resolve().parent.parent / "dev_data"


def require_admin_dev(current_user: User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return current_user


def _dept_folder(code: str) -> Path:
    return DEV_DATA_DIR / code


def _default_block_rows(program_year_counts, semester: int, default_students: int = 40):
    """Auto-lettered, evenly-sized blocks for dev seeding. program_year_counts: [(program_code, year, count), ...]."""
    rows = []
    for program_code, year, count in program_year_counts:
        for i in range(int(count)):
            letter = chr(65 + i)
            rows.append({
                "block_code": f"{program_code}-{year}{letter}",
                "program": program_code,
                "track": "",
                "year_level": year,
                "semester": semester,
                "students": default_students,
                "parent_block": ""
            })
    return rows


def _replace_block_rows(db: Session, dept_code: str, rows):
    block_row = db.query(BlockData).filter_by(dept_code=dept_code).first()
    if block_row:
        block_row.data = rows
        flag_modified(block_row, "data")
    else:
        db.add(BlockData(dept_code=dept_code, data=rows))
    db.commit()


@router.get("/scan")
def scan_dev_data(current_user: User = Depends(require_admin_dev)):
    """Preview what's on disk before running any of the seed buttons."""
    if not DEV_DATA_DIR.exists():
        return {"dev_data_dir": str(DEV_DATA_DIR), "exists": False, "departments": {}}

    report = {}
    for code, _ in DEPARTMENTS:
        folder = _dept_folder(code)
        if not folder.is_dir():
            report[code] = {"folder_found": False}
            continue
        files = sorted(f.name for f in folder.glob("*.xlsx"))
        faculty_files = [f for f in files if "FACULTY" in f.upper()]
        room_files = [f for f in files if "ROOM" in f.upper()]
        curriculum_files = [f for f in files if f not in faculty_files and f not in room_files]
        report[code] = {
            "folder_found": True,
            "faculty_file": faculty_files[0] if faculty_files else None,
            "room_file": room_files[0] if room_files else None,
            "curriculum_files": curriculum_files,
        }
    return {"dev_data_dir": str(DEV_DATA_DIR), "exists": True, "departments": report}


@router.post("/seed_accounts")
def seed_accounts(db: Session = Depends(get_db), current_user: User = Depends(require_admin_dev)):
    """
    Button 1 — creates the 10 real department secretary accounts.
    Username and default password are both the lowercase department code
    (e.g. "cas" / "cas") so they're easy to hand out and change later.
    Existing accounts are left untouched, not overwritten.
    """
    created, skipped = [], []
    for code, name in DEPARTMENTS:
        username = code.lower()
        existing = db.query(User).filter_by(username=username).first()
        if existing:
            skipped.append(code)
            continue
        user = User(username=username, role="secretary", dept_code=code)
        user.password_hash = hash_password(username)
        db.add(user)
        created.append(code)
    db.commit()
    return {
        "created": created,
        "skipped_existing": skipped,
        "departments": [{"code": c, "name": n} for c, n in DEPARTMENTS],
    }


@router.post("/seed_curricula")
def seed_curricula(db: Session = Depends(get_db), current_user: User = Depends(require_admin_dev)):
    """Loads every curriculum/subjects file for every department from backend/dev_data/<CODE>/."""
    if not DEV_DATA_DIR.exists():
        raise HTTPException(status_code=400, detail=f"dev_data folder not found at {DEV_DATA_DIR}")

    results = {}
    for code, _ in DEPARTMENTS:
        folder = _dept_folder(code)
        if not folder.is_dir():
            results[code] = {"status": "skipped", "reason": "no folder found"}
            continue

        programs_loaded, total = [], 0
        for f in sorted(folder.glob("*.xlsx")):
            name_upper = f.name.upper()
            if "FACULTY" in name_upper or "ROOM" in name_upper:
                continue  # handled by seed_faculty_rooms instead

            all_programs = load_subjects_from_excel(str(f))
            for program, subjects in all_programs.items():
                program = program.upper()
                year_levels = sorted({s.year for s in subjects if s.year})
                subjects_json = [asdict(s) for s in subjects]

                row = db.query(Program).filter_by(dept_code=code, program_code=program).first()
                if row:
                    row.subjects = subjects_json
                    row.year_levels = year_levels
                    row.block_counts = {}
                else:
                    row = Program(dept_code=code, program_code=program,
                                   subjects=subjects_json, year_levels=year_levels, block_counts={})
                    db.add(row)

                total += len(subjects)
                programs_loaded.append(program)

        db.commit()
        results[code] = {"status": "loaded", "programs": programs_loaded, "subject_count": total}

    return results


@router.post("/seed_faculty_rooms")
def seed_faculty_rooms(db: Session = Depends(get_db), current_user: User = Depends(require_admin_dev)):
    """Loads each department's faculty and rooms files from backend/dev_data/<CODE>/."""
    if not DEV_DATA_DIR.exists():
        raise HTTPException(status_code=400, detail=f"dev_data folder not found at {DEV_DATA_DIR}")

    results = {}
    for code, _ in DEPARTMENTS:
        folder = _dept_folder(code)
        if not folder.is_dir():
            results[code] = {"status": "skipped", "reason": "no folder found"}
            continue

        dept_result = {"faculty_count": None, "room_count": None}
        changed = False

        for f in sorted(folder.glob("*.xlsx")):
            name_upper = f.name.upper()

            if "FACULTY" in name_upper:
                faculty = load_faculty_from_excel(str(f))
                faculty_json = [asdict(x) for x in faculty]
                row = db.query(FacultyData).filter_by(dept_code=code).first()
                if row:
                    row.data = faculty_json
                else:
                    row = FacultyData(dept_code=code, data=faculty_json)
                    db.add(row)
                db.flush()  # avoids a duplicate-key race within this same loop
                dept_result["faculty_count"] = len(faculty)
                changed = True

            elif "ROOM" in name_upper:
                rooms = load_rooms_from_excel(str(f))
                rooms_json = [asdict(x) for x in rooms]
                row = db.query(RoomData).filter_by(dept_code=code).first()
                if row:
                    row.data = rooms_json
                else:
                    row = RoomData(dept_code=code, data=rooms_json)
                    db.add(row)
                db.flush()
                dept_result["room_count"] = len(rooms)
                changed = True

        db.commit()

        if changed:
            # needs re-confirmation before the department counts as Ready again
            ready_row = db.query(DeptReady).filter_by(dept_code=code).first()
            if ready_row:
                ready_row.is_ready = False
                db.commit()
            dept_result["status"] = "loaded"
        else:
            dept_result["status"] = "no faculty/room file found"

        results[code] = dept_result

    return results


@router.post("/seed_ccms_blocks")
def seed_ccms_blocks(db: Session = Depends(get_db), current_user: User = Depends(require_admin_dev)):
    """Loads just CCMS's curriculum/faculty/rooms, spreads 24 blocks across its programs, and marks it Ready."""
    code = "CCMS"
    folder = _dept_folder(code)
    if not folder.is_dir():
        raise HTTPException(status_code=400, detail=f"No dev_data folder found for {code} at {folder}")

    programs_loaded, total_subjects = [], 0
    for f in sorted(folder.glob("*.xlsx")):
        name_upper = f.name.upper()
        if "FACULTY" in name_upper or "ROOM" in name_upper:
            continue

        all_programs = load_subjects_from_excel(str(f))
        for program, subjects in all_programs.items():
            program = program.upper()
            year_levels = sorted({s.year for s in subjects if s.year})
            subjects_json = [asdict(s) for s in subjects]

            row = db.query(Program).filter_by(dept_code=code, program_code=program).first()
            if row:
                row.subjects = subjects_json
                row.year_levels = year_levels
            else:
                row = Program(dept_code=code, program_code=program,
                               subjects=subjects_json, year_levels=year_levels, block_counts={})
                db.add(row)

            total_subjects += len(subjects)
            programs_loaded.append(program)
    db.commit()

    faculty_count, room_count = None, None
    for f in sorted(folder.glob("*.xlsx")):
        name_upper = f.name.upper()

        if "FACULTY" in name_upper:
            faculty = load_faculty_from_excel(str(f))
            faculty_json = [asdict(x) for x in faculty]
            row = db.query(FacultyData).filter_by(dept_code=code).first()
            if row:
                row.data = faculty_json
            else:
                db.add(FacultyData(dept_code=code, data=faculty_json))
            db.flush()  # avoids a duplicate-key race within this same loop
            faculty_count = len(faculty)

        elif "ROOM" in name_upper:
            rooms = load_rooms_from_excel(str(f))
            rooms_json = [asdict(x) for x in rooms]
            row = db.query(RoomData).filter_by(dept_code=code).first()
            if row:
                row.data = rooms_json
            else:
                db.add(RoomData(dept_code=code, data=rooms_json))
            db.flush()
            room_count = len(rooms)
    db.commit()

    programs = db.query(Program).filter_by(dept_code=code).all()
    if not programs:
        raise HTTPException(status_code=400, detail=f"No curriculum files found for {code} in {folder}")

    TOTAL_BLOCKS = 24
    SEMESTER = 1  # this dev button is 1st-semester-only (see docstring)
    slots = sorted(
        ((p, y) for p in programs for y in (p.year_levels or [])),
        key=lambda pair: (pair[0].program_code, pair[1])
    )
    block_summary = {}
    program_year_counts = []
    if slots:
        base, extra = divmod(TOTAL_BLOCKS, len(slots))
        for i, (p, y) in enumerate(slots):
            count = base + (1 if i < extra else 0)
            program_year_counts.append((p.program_code, y, count))
            block_summary.setdefault(p.program_code, {})[y] = count
    _replace_block_rows(db, code, _default_block_rows(program_year_counts, SEMESTER))

    existing_faculty = db.query(FacultyData).filter_by(dept_code=code).first()
    if not existing_faculty or not existing_faculty.data:
        raise HTTPException(
            status_code=400,
            detail=f"CCMS has no faculty data (add a *FACULTY*.xlsx file to "
                   f"{folder} and re-run). Curriculum, rooms, and block counts "
                   f"were saved, but CCMS was NOT marked Ready."
        )

    ready_row = db.query(DeptReady).filter_by(dept_code=code).first()
    if ready_row:
        ready_row.is_ready = True
    else:
        db.add(DeptReady(dept_code=code, is_ready=True))
    db.commit()

    return {
        "dept": code,
        "programs_loaded": programs_loaded,
        "subject_count": total_subjects,
        "faculty_count": faculty_count,
        "room_count": room_count,
        "target_total_blocks": TOTAL_BLOCKS,
        "actual_total_blocks": sum(v for counts in block_summary.values() for v in counts.values()),
        "block_counts_by_program": block_summary,
        "status": "ready",
    }


@router.post("/seed_default_blocks")
def seed_default_blocks(db: Session = Depends(get_db), current_user: User = Depends(require_admin_dev)):
    """Creates 1 default block per year level, for all 3 semesters, for every program without blocks of its own."""
    results = {}
    for code, _ in DEPARTMENTS:
        programs = db.query(Program).filter_by(dept_code=code).all()
        if not programs:
            results[code] = {"status": "skipped", "reason": "no programs uploaded yet"}
            continue

        block_row = db.query(BlockData).filter_by(dept_code=code).first()
        existing_rows = list(block_row.data) if block_row else []
        # tracked per (program, semester), not just per program
        existing_program_sems = {(r.get("program"), r.get("semester")) for r in existing_rows}
        new_rows = []
        for prog in programs:
            years = prog.year_levels or []
            for sem in (1, 2, 3):
                if (prog.program_code, sem) in existing_program_sems:
                    continue
                new_rows.extend(_default_block_rows(
                    [(prog.program_code, y, 1) for y in years], sem
                ))
        if new_rows:
            _replace_block_rows(db, code, existing_rows + new_rows)
            db.commit()
            results[code] = {"status": "created", "new_blocks": len(new_rows)}
        else:
            results[code] = {"status": "skipped", "reason": "every uploaded program already has blocks"}

    return results


def _curriculum_covers(program, year_level, semester):
    """True if this program's uploaded curriculum has at least one subject for this (year, semester)."""
    return any(
        int(s.get("year", 0) or 0) == year_level and int(s.get("sem", 0) or 0) == semester
        for s in (program.subjects or [])
    )


ENROLLMENT_MAX_STUDENTS_PER_BLOCK = 40


class EnrollmentRow(BaseModel):
    dept_code: str
    program_code: str
    year_level: int
    semester: int  # registrar enrollment summaries only ever report 1st/2nd sem
    total_students: int


class ApplyEnrollmentBlocksRequest(BaseModel):
    rows: List[EnrollmentRow]
    confirm: bool = False


@router.post("/parse_enrollment_excel")
def parse_enrollment_excel(file: UploadFile = File(...), semester: Optional[int] = Form(None),
                            current_user: User = Depends(require_admin_dev)):
    """Parses a registrar enrollment workbook into rows for apply_enrollment_blocks. Extracts only, writes nothing."""
    DEV_DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = DEV_DATA_DIR / f"_uploaded_enrollment_{current_user.id}.xlsx"
    with open(tmp_path, "wb") as f:
        shutil.copyfileobj(file.file, f)
    try:
        wb = openpyxl.load_workbook(tmp_path, data_only=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read that file as an Excel workbook (.xlsx).")
    finally:
        tmp_path.unlink(missing_ok=True)

    ws = wb.active
    all_rows = list(ws.iter_rows(values_only=True))

    detected_semester = semester if semester in (1, 2) else None
    if detected_semester is None:
        for row in all_rows[:10]:
            for cell in row:
                if isinstance(cell, str):
                    m = re.search(r"semester\s*(\d)", cell, re.IGNORECASE)
                    if m and m.group(1) in ("1", "2"):
                        detected_semester = int(m.group(1))
                        break
            if detected_semester:
                break

    header_idx = None
    for i, row in enumerate(all_rows):
        first = str(row[0]).strip().lower() if row and row[0] else ""
        second = str(row[1]).strip().lower() if row and len(row) > 1 and row[1] else ""
        if first == "college" and second == "course":
            header_idx = i
            break
    if header_idx is None:
        raise HTTPException(
            status_code=400,
            detail="Could not find the 'College' / 'Course' header row in this file -- "
                   "is it the registrar's Summary of Enrollment by Course export?"
        )

    rows_out = []
    current_college = None
    for row in all_rows[header_idx + 2:]:
        if not row or all(c is None for c in row):
            continue
        college_cell = row[0]
        course_cell = row[1] if len(row) > 1 else None

        stop_text = str(college_cell or course_cell or "").strip().lower()
        if "grand total" in stop_text:
            break

        if college_cell:
            current_college = str(college_cell).strip().upper()
        if not course_cell or not current_college:
            continue
        course = str(course_cell).strip()
        if course.upper() in ("TOTAL", "GRAND TOTAL"):
            continue
        program_code = course.upper()

        for year_level in range(1, 6):
            total_col = 2 + (year_level - 1) * 3 + 2
            if total_col >= len(row):
                continue
            total_val = row[total_col]
            if total_val is None:
                continue
            try:
                total_students = int(total_val)
            except (TypeError, ValueError):
                continue
            if total_students < 1:
                continue
            rows_out.append({
                "dept_code": current_college,
                "program_code": program_code,
                "year_level": year_level,
                "semester": detected_semester or 0,
                "total_students": total_students,
            })

    warnings = []
    if not detected_semester:
        warnings.append(
            "Could not detect the semester from this file's text -- every row above was given "
            "semester=0, which Apply will reject as invalid. Re-upload specifying semester explicitly."
        )

    return {
        "rows": rows_out,
        "detected_semester": detected_semester,
        "row_count": len(rows_out),
        "warnings": warnings,
    }


@router.post("/apply_enrollment_blocks")
def apply_enrollment_blocks(req: ApplyEnrollmentBlocksRequest, db: Session = Depends(get_db),
                             current_user: User = Depends(require_admin_dev)):
    """Creates/replaces blocks sized from real registrar enrollment counts.
    confirm=False previews what would change; confirm=True commits it."""
    known_depts = {code for code, _ in DEPARTMENTS}
    preview = {
        "to_apply": [], "unmatched_programs": [], "no_curriculum": [],
        "invalid_semester": [], "unknown_department": [], "zero_or_invalid_enrollment": []
    }

    programs_by_dept = {}
    new_rows_by_dept = {}

    for row in req.rows:
        dept = row.dept_code.upper()
        program_code = row.program_code.upper()

        if dept not in known_depts:
            preview["unknown_department"].append(row.dict())
            continue
        if row.semester not in (1, 2):
            preview["invalid_semester"].append(row.dict())
            continue
        if row.total_students < 1:
            preview["zero_or_invalid_enrollment"].append(row.dict())
            continue

        if dept not in programs_by_dept:
            programs_by_dept[dept] = {
                p.program_code.upper(): p for p in db.query(Program).filter_by(dept_code=dept).all()
            }
        program = programs_by_dept[dept].get(program_code)
        if not program:
            preview["unmatched_programs"].append(row.dict())
            continue

        if not _curriculum_covers(program, row.year_level, row.semester):
            preview["no_curriculum"].append(row.dict())
            continue

        count = math.ceil(row.total_students / ENROLLMENT_MAX_STUDENTS_PER_BLOCK)
        base, extra = divmod(row.total_students, count)
        sizes = [base + (1 if i < extra else 0) for i in range(count)]

        new_block_rows = [
            {
                "block_code": f"{program.program_code}-{row.year_level}{chr(65 + i)}",
                "program": program.program_code, "track": "",
                "year_level": row.year_level, "semester": row.semester,
                "students": size, "parent_block": ""
            }
            for i, size in enumerate(sizes)
        ]

        preview["to_apply"].append({
            "dept": dept, "program": program.program_code, "year_level": row.year_level,
            "semester": row.semester, "total_students": row.total_students,
            "block_count": count, "blocks": new_block_rows
        })
        new_rows_by_dept.setdefault(dept, []).extend(new_block_rows)

    if req.confirm:
        for dept, new_block_rows in new_rows_by_dept.items():
            replaced_keys = {
                (r["program"], r["year_level"], r["semester"]) for r in new_block_rows
            }
            block_row = db.query(BlockData).filter_by(dept_code=dept).first()
            existing_rows = list(block_row.data) if block_row else []
            kept_rows = [
                r for r in existing_rows
                if (r.get("program"), int(r.get("year_level", 0) or 0), int(r.get("semester", 0) or 0))
                not in replaced_keys
            ]
            _replace_block_rows(db, dept, kept_rows + new_block_rows)

    return {
        "confirmed": req.confirm,
        "summary": {k: len(v) for k, v in preview.items()},
        **preview
    }


@router.post("/mark_all_ready")
def mark_all_ready(db: Session = Depends(get_db), current_user: User = Depends(require_admin_dev)):
    """Marks every department with at least one uploaded program as Ready. Does not create blocks itself."""
    results = {}
    for code, _ in DEPARTMENTS:
        programs = db.query(Program).filter_by(dept_code=code).all()
        if not programs:
            results[code] = {"status": "skipped", "reason": "no programs uploaded yet"}
            continue

        faculty_row = db.query(FacultyData).filter_by(dept_code=code).first()
        if not faculty_row or not faculty_row.data:
            results[code] = {"status": "skipped", "reason": "no faculty uploaded yet"}
            continue

        ready_row = db.query(DeptReady).filter_by(dept_code=code).first()
        if ready_row:
            ready_row.is_ready = True
        else:
            ready_row = DeptReady(dept_code=code, is_ready=True)
            db.add(ready_row)
        db.commit()

        results[code] = {"status": "ready", "programs": [p.program_code for p in programs]}

    return results