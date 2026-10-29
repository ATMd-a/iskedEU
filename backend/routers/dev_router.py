"""
Developer-only setup tools for admins.

These are NOT part of the normal secretary/admin workflow — they exist to
fast-forward through manual setup while developing/testing: creating the
real department accounts, and bulk-loading sample data from files sitting
on disk instead of clicking through file pickers one department at a time.

Where to put your data:

    backend/dev_data/<DEPT_CODE>/

For example:

    backend/dev_data/CAS/CAS-Faculty.xlsx
    backend/dev_data/CAS/CAS-Rooms.xlsx
    backend/dev_data/CAS/BSPSY.xlsx
    backend/dev_data/CAS/BSBIO.xlsx
    backend/dev_data/CENG/CENG-Faculty.xlsx
    backend/dev_data/CENG/CENG-Rooms.xlsx
    backend/dev_data/CENG/BSCE.xlsx
    ...

This lives under backend/, which is already mounted into the running
container via docker-compose's `./backend:/app` volume — so you don't need
to touch docker-compose.yml or rebuild anything, just drop the folders in
and click the buttons.

File naming rule inside each department folder:
  - any .xlsx file with "FACULTY" in its name -> that department's faculty file
  - any .xlsx file with "ROOM" in its name    -> that department's rooms file
  - every other .xlsx file                     -> a curriculum/subjects file
    (one workbook, one sheet per program - same format as a normal
    "Upload Subjects" file)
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

# The real 10 departments. This is the single source of truth for what
# "Seed 10 Department Accounts" creates — there is no other hardcoded
# department list anywhere else in the app anymore.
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
    """
    Auto-lettered, evenly-sized blocks (A, B, C...) for dev-seeding
    convenience — real per-block enrollment/parent-linking is expected to
    be entered manually afterward via the Blocks screen.
    program_year_counts: [(program_code, year, count), ...].
    """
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
    """
    Button 2 — loads every curriculum/subjects file for every department
    from backend/dev_data/<CODE>/, in one click. Mirrors exactly what
    POST /dept/{dept}/upload/subjects does for a single manual upload.
    """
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
    """
    Button 3 — loads each department's faculty file and rooms file from
    backend/dev_data/<CODE>/, in one click. Mirrors exactly what
    POST /dept/{dept}/upload/faculty and /upload/rooms do individually.
    """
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
                # Flush (not commit) so a second FACULTY file for the same
                # dept in this same loop sees the row just added above
                # instead of racing it into a duplicate-key insert — with
                # autoflush=False (database.py) the query above wouldn't
                # otherwise see this uncommitted row.
                db.flush()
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
            # Faculty/rooms changed — same rule as a manual upload: needs
            # re-confirmation before the department counts as Ready again.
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
    """
    CCMS-only dev button — loads just CCMS's curriculum, faculty and rooms
    from backend/dev_data/CCMS/ (the other 9 departments are untouched),
    then spreads a total of 24 blocks across every (program, year level)
    combination in CCMS's curriculum as evenly as possible, and marks CCMS
    Ready. Meant for a fast, small, 1st-semester-only test run of CCMS
    alone instead of the full 10-department "Seed 10 Department Accounts"
    + "Load All..." + "Mark All Ready" pipeline.
    """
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
            db.flush()  # see comment in seed_faculty_rooms — avoids a duplicate-key race within this same loop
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

    # Don't mark Ready if CCMS still has no faculty at all (no file in this
    # run AND none already in the DB) — that's exactly what produces a wall
    # of NO_BIDS conflicts with no obvious cause.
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
    """
    Button 4 — creates 1 default block per year level, for all 3
    semesters, for every uploaded program that doesn't already have
    blocks of its own. Previously this happened silently as a side effect
    of mark_all_ready; separated out into its own explicit step so block
    creation is something you can see happen (and re-run on its own if a
    new program gets uploaded later) rather than a hidden part of marking
    departments Ready. Real per-block enrollment/parent-linking is still
    expected to be entered manually afterward via the Blocks screen -- a
    zero-student default block doesn't count as real (see
    core/builder.py's build_blocks), this just gets a department past the
    "no blocks at all" state fast enough to test with.
    """
    results = {}
    for code, _ in DEPARTMENTS:
        programs = db.query(Program).filter_by(dept_code=code).all()
        if not programs:
            results[code] = {"status": "skipped", "reason": "no programs uploaded yet"}
            continue

        block_row = db.query(BlockData).filter_by(dept_code=code).first()
        existing_rows = list(block_row.data) if block_row else []
        # Per (program, semester), not just per program -- a program with a
        # block in only one semester (e.g. hand-added before this button
        # existed) still needs the other two semesters seeded. Checking
        # presence at the program level alone made this button a no-op for
        # any such program, since it looked "already covered" even where
        # it had zero blocks for 2 of its 3 semesters.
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
    """True if this program's uploaded curriculum actually has at least one
    subject for this (year, semester) combo. Mirrors core/builder.py's
    build_curricula, which groups subjects by (year, sem) and only ever
    produces a Curriculum for combos that appear there -- a block created
    for a combo with no match here has no Curriculum to find at schedule
    time. Used below so a registrar enrollment row for a program/year the
    uploaded curriculum doesn't actually cover (e.g. a 5th-year row for a
    program whose curriculum file only goes to year 4) is skipped and
    reported instead of creating a block with nothing to schedule."""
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
    """
    Reads a registrar "Summary of Enrollment by Course" workbook straight
    from the file the registrar exports and turns it into the same row
    shape apply_enrollment_blocks below expects (dept_code, program_code,
    year_level, semester, total_students) -- so Button 7 no longer needs
    a hand-built rows JSON first. This endpoint only extracts; nothing is
    written to the database here, and nothing here checks the rows
    against known departments/programs/curricula either -- that's still
    apply_enrollment_blocks's job on Preview.

    The export's own merged cells carry the forward-filled meaning: a
    College value appears once at the top of each college's row group,
    openpyxl reads every other row in that merge as None, so this walks
    rows top to bottom carrying the last-seen College down until a new
    one appears. A "TOTAL" row closes each college's group and is
    skipped; "GRAND TOTAL" ends the sheet.

    Semester isn't a per-row column in this export -- one workbook is one
    semester, named in the sheet's own title text ("A.Y. 2024-2025,
    Semester 1"). That text is searched first; pass `semester` (1 or 2)
    explicitly only if detection fails or is wrong for a given export.
    """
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
    """
    Button 7 — creates/replaces blocks sized from REAL registrar enrollment
    counts (dept/program/year/semester/total_students) instead of the flat
    40-student defaults the other seed buttons above use. Input is already-
    extracted row data (this environment has no OCR engine, so a registrar
    PDF is read and converted to these rows by a human or by Claude first,
    the same way any other curriculum/faculty/room file is verified before
    it's trusted). Only 1st and 2nd semester are accepted (semester=3 is
    refused) since a registrar enrollment summary never reports Summer
    headcounts, and only the 10 real colleges in DEPARTMENTS are in scope
    -- a registrar export also covers graduate programs, law, and extension
    campuses, which are out of scope here and rejected rather than
    silently accepted.

    Two-step by design, same reasoning as Manual Overdrive's "Run
    Validation Check" elsewhere in this app: confirm=False (the default)
    returns a full preview of exactly what would be created, replaced, or
    skipped and why, without writing anything. This REPLACES every
    existing block for each (program, year, semester) a row touches, so
    an admin should see that preview and confirm it's right before
    confirm=True actually commits it. Replacement is scoped to the exact
    (program, year, semester) a row names -- a block for the same program
    in a different year or semester, not covered by this upload, is left
    untouched. A registrar course code that doesn't exactly match an
    uploaded Program (e.g. a tracked program like BSIT-CN vs the
    registrar's plain BSIT) is skipped and reported rather than guessed at.
    """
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
    """
    Button 5 — marks every department that has at least one uploaded
    program as Ready. No longer creates blocks itself (see
    seed_default_blocks above) -- a department with real subjects and no
    real blocks yet still gets marked Ready here, but run_schedule's own
    "no blocks have been added for it yet" check (admin_router.py) is what
    actually catches that before a run, same as it always did for a
    program nobody ever ran seed_default_blocks or the Blocks screen for.
    """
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