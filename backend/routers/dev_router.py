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

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pathlib import Path
from dataclasses import asdict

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