from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel
from database import get_db
from auth import require_admin, hash_password
from models_db import (User, Program, FacultyData, RoomData, DeptReady, BlockData,
                        ScheduleRun, ScheduleAssignment, ScheduleConflict, AuditLog, ScheduleRunLock)
from core.builder import build_curricula, build_blocks, ordered_faculty_for_subject, ordered_rooms_for_subject
from core.cnp_scheduler import is_ge_subject, get_timeslots_for_subject, _schedule_one
from core.heuristics import score_slot
from agents.orchestrator_agent import OrchestratorAgent
from agents.room_agent import RoomAgent
from agents.reflection_agent import ReflectionAgent
from core.models import Subject, Faculty, Room, TimeRange, Assignment, to_tag_list
from core.csp import PE_CODES, ROTC_NSTP_CODES
from data.faculty_rules import apply_type_rules
from datetime import datetime
from models_db import DeptPattern, DeptScheduleConfig
from services.export_service import generate_export_zip

router = APIRouter(prefix="/admin", tags=["admin"])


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


def get_all_dept_codes(db: Session) -> list[str]:
    """
    A department exists for the admin only if there is a live secretary
    account for it. This is the single source of truth: no seed lists, no
    stray rows from a deleted account, no orphaned uploads. If the admin
    hasn't created a secretary account for a dept, it will not appear here
    even if old data happens to be sitting in the database — and if the
    admin deletes a secretary account, that department disappears from the
    dashboard immediately, regardless of what data it left behind.
    """
    codes = (
        db.query(User.dept_code)
        .filter(User.role == "secretary", User.dept_code.isnot(None))
        .distinct()
        .all()
    )
    return sorted({c[0] for c in codes if c[0]})




@router.get("/status")
def admin_status(db: Session = Depends(get_db), current_user=Depends(require_admin)):
    result = {}
    for dept in get_all_dept_codes(db):
        programs = db.query(Program).filter_by(dept_code=dept).all()
        faculty = db.query(FacultyData).filter_by(dept_code=dept).first()
        rooms = db.query(RoomData).filter_by(dept_code=dept).first()
        ready = db.query(DeptReady).filter_by(dept_code=dept).first()
        pattern_row = db.query(DeptPattern).filter_by(dept_code=dept).first()
        blocks_row = db.query(BlockData).filter_by(dept_code=dept).first()
        result[dept] = {
            "ready": ready.is_ready if ready else False,
            "programs": [p.program_code for p in programs],
            "total_subjects": sum(len(p.subjects) for p in programs),
            "total_blocks": len(blocks_row.data) if blocks_row else 0,
            "faculty": len(faculty.data) if faculty else 0,
            "rooms": len(rooms.data) if rooms else 0,
            "pattern": pattern_row.pattern if pattern_row else "standard",
        }
    return result

class AdminScheduleRequest(BaseModel):
    semester: int


def rebuild_subjects(subjects_json):
    result = []
    for s in subjects_json:
        result.append(Subject(
            code=s["code"], name=s["name"],
            # to_tag_list handles subjects stored as a comma-joined string
            # (manually added/edited through the UI) as well as a real list
            # (Excel-uploaded) -- a raw string here would otherwise get
            # iterated character-by-character by every specialization/room
            # tag match the real scheduler does.
            specializations=to_tag_list(s["specializations"]), room_tags=to_tag_list(s["room_tags"]),
            units=s["units"], priority=s["priority"],
            allow_cross_dept=s["allow_cross_dept"],
            subject_type=s["subject_type"],
            year=s.get("year", 0), sem=s.get("sem", 0),
            additional_units=s.get("additional_units", 0),
            requires_scheduling=s.get("requires_scheduling", True)
        ))
    return result


def rebuild_faculty(faculty_json):
    result = []
    for f in faculty_json:
        avail = []
        for a in (f.get("availability") or []):
            if not a or not a.get("day") or not a.get("start") or not a.get("end"):
                continue
            avail.append(TimeRange(day=a["day"], start=a["start"], end=a["end"]))
        # apply_type_rules() now only normalizes the type label -- max_load/
        # availability come through as stored (every type is secretary/
        # Excel controlled, not type-driven).
        norm_type, max_load, avail = apply_type_rules(f.get("type") or "", f.get("max_load") or 0, avail)
        result.append(Faculty(
            faculty_code=f["faculty_code"], name=f["name"],
            dept_code=f["dept_code"],
            specialization=f.get("specialization") or [],
            max_load=max_load,
            current_load=f.get("current_load") or 0,
            availability=avail,
            type=norm_type,
            assigned_subjects=f.get("assigned_subjects") or []
        ))
    return result


def rebuild_rooms(rooms_json):
    result = []
    for r in rooms_json:
        result.append(Room(
            room_code=r["room_code"], name=r["name"],
            dept_code=r["dept_code"], building=r["building"],
            capacity=r["capacity"], room_tag=r["room_tag"],
            cross_dept_allowed=r["cross_dept_allowed"],
            is_available=r.get("is_available", True),
            authorized_subjects=r.get("authorized_subjects", [])
        ))
    return result


def _diagnose_conflict(reason, subject_obj, block_obj, dept_code, faculty_by_dept, rooms_by_dept):
    """
    A real, data-grounded explanation of why a section couldn't be
    scheduled — derived from the actual faculty/room data considered for
    it, not a generic canned message repeated for every conflict.
    """
    if reason == "CURRICULUM_NOT_FOUND":
        return ("This block's curriculum/program mapping could not be found — check that the "
                "block's program code and year/semester match an uploaded curriculum.")
    if reason == "SUBJECT_NOT_FOUND":
        return ("This subject code is listed in the curriculum but wasn't found in the uploaded "
                "subjects — check for a typo, or a subject that was never uploaded.")
    if not subject_obj:
        return "Unable to determine cause — subject data unavailable for this conflict."

    subject_tags = set(x.lower() for x in to_tag_list(subject_obj.specializations))
    all_faculty = [f for lst in faculty_by_dept.values() for f in lst]
    matching_faculty = [
        f for f in all_faculty
        if subject_tags & set(x.lower() for x in to_tag_list(f.specialization))
    ]

    if reason == "NO_BIDS":
        if not matching_faculty:
            return (f"No faculty in any ready department has a specialization matching "
                     f"{sorted(subject_tags) or 'this subject'}. Upload or tag a faculty member "
                     f"with one of these specializations.")
        return (f"{len(matching_faculty)} faculty match this subject's specialization but none "
                f"actually bid — check their type/availability settings.")

    dept_rooms = rooms_by_dept.get(dept_code, []) if dept_code else []
    room_tags = set(x.lower() for x in to_tag_list(subject_obj.room_tags))
    block_size = getattr(block_obj, "students", 0) if block_obj else 0
    fitting_rooms = [
        r for r in dept_rooms
        if r.capacity >= block_size and (not room_tags or room_tags & set(x.lower() for x in to_tag_list(r.room_tag)))
    ]

    # The scheduler picks a room/timeslot before it ever looks at faculty
    # (see core/cnp_scheduler.py's _schedule_one), so these two reasons are
    # now cleanly separate: NO_VALID_SLOT means no room/time exists at all
    # for this subject/block, independent of any faculty; NO_FACULTY_AVAILABLE
    # means a room/time DID exist but no qualified faculty was free at any
    # of them.
    if reason == "NO_VALID_SLOT":
        if not fitting_rooms:
            return (f"No room in {dept_code or 'this department'} has capacity ≥ {block_size} with "
                     f"a matching tag ({sorted(room_tags) or 'any'}). Add a bigger/tagged room, or "
                     f"mark an existing one available for other departments.")
        return ("A fitting room exists, but every timeslot for it (and every other fitting room) "
                "is already taken by another class — likely too many classes competing for the "
                "same day/timeslots for this block.")

    if reason == "NO_FACULTY_AVAILABLE":
        maxed_out = [f for f in matching_faculty if f.current_load >= f.max_load]
        if matching_faculty and len(maxed_out) == len(matching_faculty):
            return (f"All {len(matching_faculty)} qualified faculty are already at their max "
                     f"teaching load. Raise a load cap or add another qualified faculty member.")
        return ("A qualified faculty member and a fitting room/timeslot both exist, but no "
                "qualified faculty member was free (availability or double-booking) at any of "
                "the open slots found for this block/subject.")

    return "Cause could not be automatically determined."

class PatternRequest(BaseModel):
    pattern: str  # "standard" or "lecture_lab_split"


@router.post("/dept/{dept}/pattern")
def set_dept_pattern(dept: str, req: PatternRequest,
                     db: Session = Depends(get_db),
                     current_user=Depends(require_admin)):
    dept = dept.upper()
    row = db.query(DeptPattern).filter_by(dept_code=dept).first()
    if row:
        row.pattern = req.pattern
    else:
        row = DeptPattern(dept_code=dept, pattern=req.pattern)
        db.add(row)
    db.commit()
    return {"status": "updated", "dept": dept, "pattern": req.pattern}


@router.get("/dept/{dept}/pattern")
def get_dept_pattern(dept: str, db: Session = Depends(get_db),
                     current_user=Depends(require_admin)):
    dept = dept.upper()
    row = db.query(DeptPattern).filter_by(dept_code=dept).first()
    return {"dept": dept, "pattern": row.pattern if row else "standard"}


def _acquire_run_lock(db: Session, label: str):
    """
    Raises 409 if a schedule run is already in progress, otherwise marks
    one as started. See ScheduleRunLock's docstring (models_db.py) for why
    this exists — without it, reset/schedule_data or reset/all firing
    mid-run deletes the rows run_schedule/run_second_pass is actively
    building or refining.
    """
    lock = db.query(ScheduleRunLock).filter_by(id=1).first()
    if not lock:
        lock = ScheduleRunLock(id=1, is_running=False)
        db.add(lock)
        db.flush()
    if lock.is_running:
        raise HTTPException(
            status_code=409,
            detail=f"A schedule run ('{lock.run_label}') is already in progress. "
                   f"Wait for it to finish before starting another or resetting data."
        )
    lock.is_running = True
    lock.run_label = label
    lock.started_at = datetime.utcnow()
    db.commit()


def _release_run_lock(db: Session):
    lock = db.query(ScheduleRunLock).filter_by(id=1).first()
    if lock:
        lock.is_running = False
        lock.run_label = None
        lock.started_at = None
        db.commit()


def _persist_faculty_loads(db: Session, faculty_by_dept: dict):
    """
    Writes each faculty member's real load from the scheduling pass that
    just ran back into their stored FacultyData record. current_load on the
    Faculty dataclass is only ever mutated in memory during scheduling
    (cnp_scheduler.py and the second-pass refinement below, both to rank
    bids/compare placements correctly within that one pass) -- without this,
    the Faculty Records view always showed 0 regardless of how many real
    schedules had actually run. Deliberately per-pass, not cumulative across
    separate runs: faculty_by_dept always starts from whatever's currently
    stored and this overwrites it with exactly what THIS pass produced,
    matching how a load cap should reflect one scheduled semester rather
    than growing forever across unrelated runs.
    """
    for dept, faculty_list in faculty_by_dept.items():
        loads = {f.faculty_code: f.current_load for f in faculty_list}
        faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
        if not faculty_row or not faculty_row.data:
            continue
        faculty_row.data = [
            {**f, "current_load": loads.get(f.get("faculty_code"), f.get("current_load", 0))}
            for f in faculty_row.data
        ]


def _gather_scheduling_context(db: Session, semester: int, reset_load: bool = False):
    """
    Builds every input the CNP scheduler needs for one semester: subjects,
    faculty, rooms, blocks, and curricula, scoped to whichever departments
    are currently marked Ready. Shared by run_schedule and the second-pass
    refinement endpoint below so both reconstruct the exact same scheduling
    world from the current DB state.

    reset_load=True zeroes out every faculty member's current_load right
    after loading, before any bidding happens. A brand-new run_schedule call
    starts a schedule from scratch and _persist_faculty_loads is meant to
    overwrite the stored load with exactly what THAT pass produced (see its
    own docstring) -- but rebuild_faculty seeds current_load from whatever
    was last persisted, so without this reset every fresh run just adds its
    own units on top of the previous run's already-persisted total, and the
    "overwrite" at the end only overwrites with a running sum that climbs
    forever across unrelated runs until everyone's permanently at max_load.
    run_second_pass must NOT reset -- it's refining the SAME run's already-
    committed result, so it needs to resume from that run's real current
    load, not restart at zero.
    """
    all_subjects = []
    rooms_by_dept = {}
    faculty_by_dept = {}
    all_blocks = []
    all_curricula = []

    dept_codes = get_all_dept_codes(db)
    ready_depts = []

    for dept in dept_codes:
        ready = db.query(DeptReady).filter_by(dept_code=dept).first()
        if not ready or not ready.is_ready:
            continue
        ready_depts.append(dept)

        faculty_row = db.query(FacultyData).filter_by(dept_code=dept).first()
        rooms_row = db.query(RoomData).filter_by(dept_code=dept).first()
        blocks_row = db.query(BlockData).filter_by(dept_code=dept).first()
        block_rows = blocks_row.data if blocks_row else []

        faculty_by_dept[dept] = rebuild_faculty(faculty_row.data if faculty_row else [])
        if reset_load:
            for f in faculty_by_dept[dept]:
                f.current_load = 0
        # Rooms marked unavailable (e.g. under maintenance) are excluded
        # from scheduling entirely, not just deprioritized.
        rooms_by_dept[dept] = [r for r in rebuild_rooms(rooms_row.data if rooms_row else []) if r.is_available]

        programs = db.query(Program).filter_by(dept_code=dept).all()
        for prog in programs:
            subjects = rebuild_subjects(prog.subjects)
            # A subject with an invalid year/sem (most plausibly a blank
            # Excel cell coerced to 0 by the loader) lands in a
            # build_curricula bucket no real block's curriculum_code will
            # ever match -- it then just never appears in any schedule,
            # with NO conflict logged anywhere (CURRICULUM_NOT_FOUND/
            # SUBJECT_NOT_FOUND don't fire, since the subject genuinely
            # exists, it's just unreachable). Printed here rather than
            # added as a run conflict since this is a data problem to fix
            # in the subject's own record, not a per-run scheduling
            # outcome -- same diagnostic pattern as the ready_depts/
            # subjects/blocks counts already printed below.
            for s in subjects:
                if s.year <= 0 or s.sem not in (1, 2, 3):
                    print(f"[run_schedule] WARNING: {prog.program_code} ({dept}) subject "
                          f"'{s.code}' has year={s.year} sem={s.sem} -- will never be "
                          f"reachable by any block's curriculum and will silently never "
                          f"be scheduled. Fix this subject's year/sem value.")
            dept_subjects = [s for s in subjects if s.sem == semester]
            all_subjects.extend(dept_subjects)
            all_curricula.extend(build_curricula(subjects, prog.program_code))
            prog_blocks = build_blocks(
                prog.program_code, dept,
                block_rows, semester
            )
            if dept_subjects and not prog_blocks:
                # A ready program with subjects for this semester but zero
                # blocks would otherwise finish instantly with no visible
                # error — same failure mode already guarded for zero faculty.
                raise HTTPException(
                    status_code=400,
                    detail=f"'{prog.program_code}' ({dept}) is marked Ready and has "
                           f"subjects for semester {semester}, but no blocks have "
                           f"been added for it yet. Add at least one block before "
                           f"running the schedule."
                )
            all_blocks.extend(prog_blocks)

    if not ready_depts:
        raise HTTPException(
            status_code=400,
            detail="No departments are marked Ready yet. Ask secretaries to upload "
                   "faculty/rooms and click Ready before running the schedule."
        )

    return all_subjects, faculty_by_dept, rooms_by_dept, all_blocks, all_curricula, ready_depts


def _generate_insights_task(run_id: int, all_subjects, faculty_by_dept, rooms_by_dept,
                             all_blocks, all_curricula, semester, result, conflicts, metrics):
    """
    Runs after run_schedule's response has already been sent (see
    BackgroundTasks below) — the Scheduling Brief and Reflection are both
    LLM calls that can take 100s+ seconds each on a local Ollama model, and
    the admin shouldn't have to stare at a spinner for minutes just to see
    their schedule. Opens its own DB session since the request's session is
    long gone by the time this runs.
    """
    from database import SessionLocal
    task_db = SessionLocal()
    try:
        agent_output = OrchestratorAgent().generate_insights(
            all_subjects, faculty_by_dept, rooms_by_dept,
            all_blocks, all_curricula, semester, result, conflicts, metrics
        )
        run = task_db.query(ScheduleRun).filter_by(id=run_id).first()
        if run:
            run.scheduling_brief = agent_output["brief"]
            run.reflection = agent_output["reflection"]
            task_db.commit()
    except Exception as e:
        run = task_db.query(ScheduleRun).filter_by(id=run_id).first()
        if run:
            run.reflection = {
                "summary": f"AI insight generation failed: {e}",
                "flags": [], "refinement_suggested": False, "refinement_targets": []
            }
            task_db.commit()
    finally:
        task_db.close()


@router.post("/run_schedule")
def run_schedule(req: AdminScheduleRequest, background_tasks: BackgroundTasks,
                 db: Session = Depends(get_db), current_user=Depends(require_admin)):
    # Lock held only for the synchronous generation below (through the
    # final commit) -- the deferred background insights task already
    # degrades safely if its run_id has vanished (every write there is
    # guarded by `if run:`), so it doesn't need to be covered too.
    _acquire_run_lock(db, f"1st pass — semester {req.semester}")
    try:
        return _run_schedule_impl(req, background_tasks, db, current_user)
    finally:
        _release_run_lock(db)


def _run_schedule_impl(req, background_tasks, db, current_user):
    dept_codes = get_all_dept_codes(db)
    all_subjects, faculty_by_dept, rooms_by_dept, all_blocks, all_curricula, ready_depts = \
        _gather_scheduling_context(db, req.semester, reset_load=True)

    # Diagnostic: print exactly what's about to be scheduled. If the run
    # finishes instantly with no assignments, one of these counts being 0
    # tells us immediately which piece is missing, instead of guessing.
    print(
        f"[run_schedule] ready_depts={ready_depts} "
        f"subjects={len(all_subjects)} blocks={len(all_blocks)} "
        f"curricula={len(all_curricula)} "
        f"faculty={ {d: len(v) for d, v in faculty_by_dept.items()} } "
        f"rooms={ {d: len(v) for d, v in rooms_by_dept.items()} }"
    )

    orchestrator = OrchestratorAgent()
    result, trace, conflicts, metrics = orchestrator.run(
        all_subjects, faculty_by_dept, rooms_by_dept,
        all_blocks, all_curricula, req.semester
    )

    # -------------------------
    # REFLECTION
    # -------------------------
    # The Scheduling Brief and Reflection are both LLM calls (each 100s+ on
    # a local Ollama model) — generated in the background after this
    # response goes out (see background_tasks.add_task below) instead of
    # blocking the admin's Run Schedule click for minutes. The frontend
    # polls GET /admin/schedule/runs/{run_id} and shows "Generating..."
    # until these fields stop being None/pending.
    reflection_report = {
        "summary": None, "flags": [], "refinement_suggested": False,
        "refinement_targets": [], "status": "generating"
    }
    resolved_conflicts = []

    # -------------------------
    # SAVE TO DB
    # -------------------------
    sem_labels = {1: "1st Sem", 2: "2nd Sem", 3: "Summer"}
    label = f"{sem_labels.get(req.semester, str(req.semester))} - {datetime.now().strftime('%Y-%m-%d %H:%M')}"

    run = ScheduleRun(
        label=label, semester=req.semester, created_by=current_user.username,
        reflection=reflection_report, metrics=metrics, trace=trace,
        scheduling_brief=None
    )
    db.add(run)
    db.flush()

    for a in result:
        dept_code = a.block.dept_code
        db.add(ScheduleAssignment(
            run_id=run.id, dept_code=dept_code,
            block_code=a.block.block_code,
            subject_code=a.subject.code,
            faculty_name=a.faculty.name,
            faculty_code=a.faculty.faculty_code,
            room_name=a.room.name,
            room_code=a.room.room_code,
            time_day=a.time.day,
            time_start=a.time.start,
            time_end=a.time.end,
            is_ge=is_ge_subject(a.subject),
            faculty_dept_code=a.faculty.dept_code,
            merged_block_code=a.merged_block_code or None,
            subject_type=a.subject.subject_type or None
        ))

    subject_map_db = {s.code: s for s in all_subjects}
    block_map_db = {b.block_code: b for b in all_blocks}

    for idx, c in enumerate(conflicts):
        block_code = c.get("block")
        subject_code = c.get("subject")
        reason = c.get("reason")

        subject_obj = subject_map_db.get(subject_code)
        block_obj = block_map_db.get(block_code)

        resolutions_for_c = resolved_conflicts[idx] if idx < len(resolved_conflicts) else None

        dept_code = None
        if block_code:
            for dept in dept_codes:
                if block_code.startswith(dept) or any(
                    block_code.startswith(p.program_code)
                    for p in db.query(Program).filter_by(dept_code=dept).all()
                ):
                    dept_code = dept
                    break

        # Attach to the raw conflict dict too, not just the persisted row —
        # the immediate run_schedule response returns this same list
        # verbatim, and the Home tab's department-conflict breakdown needs
        # dept_code there without a round-trip through get_run_detail.
        c["dept_code"] = dept_code

        details = {
            # Always a list, even with no subject_obj (e.g. CURRICULUM_NOT_FOUND,
            # which has no subject at all) -- the frontend always calls
            # .length/.join(', ') on these two fields, and a "Unknown" placeholder
            # STRING here previously passed the truthy .length check (7 chars) and
            # then crashed on .join (strings have no .join), blanking the whole
            # Conflicts tab with an uncaught render error. block_size has no such
            # assumption downstream, so it keeps its string fallback.
            "specialization": subject_obj.specializations if subject_obj else [],
            "block_size": getattr(block_obj, 'students', "Unknown") if block_obj else "Unknown",
            "room_required": subject_obj.room_tags if subject_obj else [],
            "cause": _diagnose_conflict(reason, subject_obj, block_obj, dept_code, faculty_by_dept, rooms_by_dept)
        }

        db.add(ScheduleConflict(
            run_id=run.id, dept_code=dept_code,
            block_code=block_code,
            subject_code=subject_code,
            reason=reason,
            resolutions=resolutions_for_c,
            details=details,
            is_ge=is_ge_subject(subject_obj) if subject_obj else False
        ))

    db.add(AuditLog(
        dept_code=ready_depts[0] if len(ready_depts) == 1 else "ALL",
        actor="Orchestrator Agent",
        action_type="Generation Run",
        description=(
            f"Generated schedule for semester {req.semester} across "
            f"{len(ready_depts)} ready dept(s) ({', '.join(ready_depts)}). "
            f"{len(result)} assigned, {len(conflicts)} conflicts."
        )
    ))

    _persist_faculty_loads(db, faculty_by_dept)

    db.commit()

    # Kick off the LLM-backed Brief + Reflection now that the run has a
    # real id, AFTER the response below is sent — see
    # _generate_insights_task's docstring for why this isn't done inline.
    background_tasks.add_task(
        _generate_insights_task, run.id, all_subjects, faculty_by_dept, rooms_by_dept,
        all_blocks, all_curricula, req.semester, result, conflicts, metrics
    )

    return {
        "run_id": run.id,
        "label": label,
        "assignments": [
            {
                "block": a.block.block_code,
                "subject": a.subject.code,
                "faculty": a.faculty.name,
                "room": a.room.room_code,
                "time": f"{a.time.day} {a.time.start}-{a.time.end}",
                "dept": a.block.dept_code,
                "is_ge": is_ge_subject(a.subject),
                "faculty_dept": a.faculty.dept_code,
                "merged_block_code": a.merged_block_code or None,
                "category": _assignment_category(a.subject.subject_type, is_ge_subject(a.subject), a.subject.code),
                "program": a.block.program
            } for a in result
        ],
        "conflicts": conflicts,
        "resolved_conflicts": resolved_conflicts,
        "reflection": reflection_report,
        "metrics": metrics,
        "trace": trace,
        "scheduling_brief": None,
    }



@router.get("/audit-logs")
def get_all_audit_logs(skip: int = 0, limit: int = 20, db: Session = Depends(get_db), current_user=Depends(require_admin)):
    """Admin-wide activity feed, across every department — same shape as the
    per-department one (dept_router.py's /{dept}/audit-logs) so the frontend
    can render either with the same component."""
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).offset(skip).limit(limit).all()
    total = db.query(AuditLog).count()
    return {
        "items": [
            {
                "id": log.id,
                "time": str(log.created_at),
                "actor": log.actor,
                "dept": log.dept_code,
                "type": log.action_type,
                "description": log.description
            } for log in logs
        ],
        "total": total,
        "skip": skip,
        "limit": limit
    }


@router.get("/schedule/runs")
def get_all_runs(db: Session = Depends(get_db), current_user=Depends(require_admin)):
    runs = db.query(ScheduleRun).order_by(ScheduleRun.created_at.desc()).all()
    return [
        {
            "run_id": r.id,
            "label": r.label,
            "semester": r.semester,
            "created_at": str(r.created_at),
            "created_by": r.created_by
        } for r in runs
    ]


@router.get("/schedule/runs/{run_id}")
def get_run_detail(run_id: int, db: Session = Depends(get_db), current_user=Depends(require_admin)):
    run = db.query(ScheduleRun).filter_by(id=run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Schedule run not found")

    assignments = db.query(ScheduleAssignment).filter_by(run_id=run.id).all()
    conflicts = db.query(ScheduleConflict).filter_by(run_id=run.id).all()

    # block_code -> program, across every department's blocks, so the
    # Overall report can color-code by program/track without a per-row
    # lookup. Block codes are assumed unique across departments in practice.
    block_program_map = {}
    for blocks_row in db.query(BlockData).all():
        for b in (blocks_row.data or []):
            block_program_map[b.get("block_code")] = b.get("program")

    return {
        "run_id": run.id,
        "label": run.label,
        "assignments": [
            {
                "block": a.block_code,
                "subject": a.subject_code,
                "faculty": a.faculty_name,
                "room": a.room_code or a.room_name,
                "time": f"{a.time_day} {a.time_start}-{a.time_end}",
                "dept": a.dept_code,
                "is_ge": a.is_ge,
                "faculty_dept": a.faculty_dept_code,
                "category": _assignment_category(a.subject_type, a.is_ge, a.subject_code),
                "program": block_program_map.get(a.block_code) or a.block_code
            } for a in assignments
        ],
        "conflicts": [
            {
                "id": c.id,
                "dept_code": c.dept_code,
                "block": c.block_code,
                "subject": c.subject_code,
                "reason": c.reason,
                "resolutions": c.resolutions,
                "details": c.details,
                "is_ge": c.is_ge
            } for c in conflicts
        ],
        "resolved_conflicts": [c.resolutions for c in conflicts if c.resolutions],
        "reflection": run.reflection,
        "metrics": run.metrics,
        "trace": run.trace,
        "scheduling_brief": run.scheduling_brief,
    }


def _refresh_reflection_task(run_id: int, live_assignments: list, conflicts: list, metrics: dict):
    """
    Background follow-up to a second pass: recomputes the Reflection (an
    LLM call, ~100s+ on a local model) against the UPDATED assignment set so
    refinement_targets reflects what's still worth improving, rather than
    leaving stale targets that a second pass already fixed.
    """
    from database import SessionLocal
    task_db = SessionLocal()
    try:
        reflection = ReflectionAgent().review(live_assignments, conflicts, metrics)
        run = task_db.query(ScheduleRun).filter_by(id=run_id).first()
        if run:
            run.reflection = reflection
            task_db.commit()
    finally:
        task_db.close()


@router.post("/schedule/{run_id}/second_pass")
def run_second_pass(run_id: int, background_tasks: BackgroundTasks,
                     db: Session = Depends(get_db), current_user=Depends(require_admin)):
    _acquire_run_lock(db, f"2nd pass — run {run_id}")
    try:
        return _run_second_pass_impl(run_id, background_tasks, db, current_user)
    finally:
        _release_run_lock(db)


def _run_second_pass_impl(run_id, background_tasks, db, current_user):
    """
    Targeted refinement, not a full re-run: takes the Reflection Agent's
    flagged refinement_targets (subjects that DID get scheduled but landed
    in a high-penalty slot — bad time of day, big same-day gap, etc.) and,
    for each one, frees just that single assignment and re-searches for a
    better room/time/faculty with every OTHER committed assignment still
    held fixed as a hard constraint. Only adopts a candidate that scores
    strictly better than what was there before; otherwise the original
    placement is restored untouched. This can't fix two subjects fighting
    over the same best slot (only one target is freed at a time) — that
    needs a real backtracking scheduler, a separate, bigger undertaking —
    but it reliably cleans up slots that were never contested in the first
    place and just got a suboptimal pick during the greedy first pass.
    """
    run = db.query(ScheduleRun).filter_by(id=run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Schedule run not found")

    reflection = run.reflection or {}
    targets = list(dict.fromkeys(reflection.get("refinement_targets") or []))
    if not targets:
        raise HTTPException(
            status_code=400,
            detail="No refinement targets on this run — nothing for a second pass to improve."
        )

    # The LLM is instructed to return subject codes, but a model can still
    # drift off-format (e.g. returning department codes instead) — check
    # targets actually match something in this run before doing any work,
    # rather than silently returning an empty improved/unchanged/skipped.
    real_subject_codes = {a.subject_code for a in db.query(ScheduleAssignment).filter_by(run_id=run_id).all()}
    targets = [t for t in targets if t in real_subject_codes]
    if not targets:
        raise HTTPException(
            status_code=400,
            detail="This run's refinement_targets don't match any subject in it (the AI may have "
                   "returned department names instead of subject codes) — nothing safe to refine."
        )

    all_subjects, faculty_by_dept, rooms_by_dept, all_blocks, all_curricula, ready_depts = \
        _gather_scheduling_context(db, run.semester)

    subject_by_code = {s.code: s for s in all_subjects}
    block_by_code = {b.block_code: b for b in all_blocks}
    # Room codes are globally unique (dept-prefixed, e.g. "CENG-Rm101"), so a
    # flat lookup also correctly finds a room used cross-department — unlike
    # faculty names below, which are only unique scoped to their own dept.
    room_by_code = {r.room_code: r for rlist in rooms_by_dept.values() for r in rlist}

    db_assignments = db.query(ScheduleAssignment).filter_by(run_id=run_id).all()

    # Replay every persisted assignment into a CNP-style state so the
    # refinement search sees the exact same world the original run
    # committed — every assignment besides the flagged targets stays a
    # hard constraint the whole time.
    state = {"faculty": {}, "room": {}, "block": {}, "block_day_pref": {}}
    live_by_db_id = {}
    for db_a in db_assignments:
        subj = subject_by_code.get(db_a.subject_code)
        blk = block_by_code.get(db_a.block_code)
        dept_faculty = faculty_by_dept.get(db_a.faculty_dept_code, [])
        fac = next((f for f in dept_faculty if f.name == db_a.faculty_name), None)
        room = room_by_code.get(db_a.room_code)
        if not (subj and blk and fac and room):
            # Data has drifted since the run (a subject/room/faculty was
            # renamed or removed) — can't safely replay this one, so it's
            # left out of the state entirely rather than guessed at.
            continue
        time = TimeRange(day=db_a.time_day, start=db_a.time_start, end=db_a.time_end)
        a_obj = Assignment(faculty=fac, subject=subj, room=room, time=time, block=blk,
                            merged_block_code=db_a.merged_block_code or "")
        state["faculty"].setdefault(fac.faculty_code, []).append(a_obj)
        state["room"].setdefault(room.room_code, []).append(a_obj)
        state["block"].setdefault(blk.block_code, []).append(a_obj)
        fac.current_load += subj.units
        live_by_db_id[db_a.id] = a_obj

    room_agent = RoomAgent()
    improved, unchanged, skipped = [], [], []

    for db_a in db_assignments:
        if db_a.subject_code not in targets:
            continue
        old_a = live_by_db_id.get(db_a.id)
        if not old_a:
            skipped.append({"block": db_a.block_code, "subject": db_a.subject_code, "reason": "could not replay (data drift since the run)"})
            continue

        subj, blk, fac_old, room_old = old_a.subject, old_a.block, old_a.faculty, old_a.room
        old_score = score_slot(subj, room_old, old_a.time,
                                [a for a in state["block"].get(blk.block_code, []) if a is not old_a])

        state["faculty"][fac_old.faculty_code].remove(old_a)
        state["room"][room_old.room_code].remove(old_a)
        state["block"][blk.block_code].remove(old_a)
        fac_old.current_load -= subj.units

        subject_dept = blk.dept_code
        timeslots = get_timeslots_for_subject(subj, {}, "standard")
        ordered_faculty = ordered_faculty_for_subject(subject_dept, faculty_by_dept)
        ordered_rooms = ordered_rooms_for_subject(subject_dept, rooms_by_dept)

        new_a = _schedule_one(
            blk, subj, ordered_faculty, ordered_rooms, timeslots, state,
            [], [], subject_dept, room_agent, record_conflict=False
        )

        adopted = False
        if new_a:
            new_score = score_slot(subj, new_a.room, new_a.time,
                                    [a for a in state["block"].get(blk.block_code, []) if a is not new_a])
            if new_score < old_score:
                adopted = True
                db_a.faculty_name = new_a.faculty.name
                db_a.room_name = new_a.room.name
                db_a.room_code = new_a.room.room_code
                db_a.time_day = new_a.time.day
                db_a.time_start = new_a.time.start
                db_a.time_end = new_a.time.end
                db_a.faculty_dept_code = new_a.faculty.dept_code
                live_by_db_id[db_a.id] = new_a
                improved.append({
                    "block": blk.block_code, "subject": subj.code,
                    "old": {"faculty": fac_old.name, "room": room_old.room_code, "time": f"{old_a.time.day} {old_a.time.start}-{old_a.time.end}", "penalty": old_score},
                    "new": {"faculty": new_a.faculty.name, "room": new_a.room.room_code, "time": f"{new_a.time.day} {new_a.time.start}-{new_a.time.end}", "penalty": new_score},
                })
            else:
                # Not actually better — undo the trial placement _schedule_one
                # just committed into state.
                state["faculty"][new_a.faculty.faculty_code].remove(new_a)
                state["room"][new_a.room.room_code].remove(new_a)
                state["block"][blk.block_code].remove(new_a)
                new_a.faculty.current_load -= subj.units

        if not adopted:
            state["faculty"].setdefault(fac_old.faculty_code, []).append(old_a)
            state["room"].setdefault(room_old.room_code, []).append(old_a)
            state["block"].setdefault(blk.block_code, []).append(old_a)
            fac_old.current_load += subj.units
            unchanged.append({"block": blk.block_code, "subject": subj.code, "penalty": old_score})

    # Recomputing the Reflection is another LLM call — deferred to the
    # background exactly like the initial run, so this endpoint responds
    # with the concrete before/after diff right away. Marking it
    # "generating" here (same sentinel run_schedule uses) makes the
    # frontend's existing polling pick this up automatically. ReflectionAgent
    # only ever reads len(conflicts), so the persisted rows are enough here.
    run.reflection = {**reflection, "status": "generating"}
    _persist_faculty_loads(db, faculty_by_dept)
    db.commit()

    still_open_conflicts = db.query(ScheduleConflict).filter_by(run_id=run_id).all()
    background_tasks.add_task(
        _refresh_reflection_task, run.id, list(live_by_db_id.values()),
        still_open_conflicts, run.metrics or {}
    )

    return {
        "run_id": run.id,
        "targets_requested": len(targets),
        "improved": improved,
        "unchanged": unchanged,
        "skipped": skipped,
    }


# -------------------------
# USER MANAGEMENT
# -------------------------
class CreateUserRequest(BaseModel):
    username: str
    password: str
    role: str
    dept_code: str = None


@router.post("/users/create")
def create_user(req: CreateUserRequest, db: Session = Depends(get_db),
                current_user=Depends(require_admin)):
    existing = db.query(User).filter_by(username=req.username).first()
    if existing:
        raise HTTPException(status_code=400, detail="Username already exists")

    user = User(
        username=req.username,
        password_hash=hash_password(req.password),
        role=req.role,
        dept_code=req.dept_code.upper() if req.dept_code else None
    )
    db.add(user)
    db.commit()
    return {"status": "created", "username": req.username, "role": req.role}


@router.get("/users")
def list_users(db: Session = Depends(get_db), current_user=Depends(require_admin)):
    users = db.query(User).all()
    return [
        {
            "id": u.id,
            "username": u.username,
            "role": u.role,
            "dept_code": u.dept_code,
            "created_at": str(u.created_at)
        } for u in users
    ]


@router.delete("/users/{user_id}")
def delete_user(user_id: int, db: Session = Depends(get_db),
                current_user=Depends(require_admin)):
    user = db.query(User).filter_by(id=user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You can't delete your own account while logged in as it.")

    if user.role == "admin":
        remaining_admins = db.query(User).filter_by(role="admin").count()
        if remaining_admins <= 1:
            raise HTTPException(status_code=400, detail="Can't delete the last remaining admin account — it would lock everyone out.")

    db.add(AuditLog(
        dept_code=user.dept_code,
        actor=current_user.username,
        action_type="User Deletion",
        description=f"Deleted {user.role} account '{user.username}' (id={user.id})."
    ))
    db.delete(user)
    db.commit()
    return {"status": "deleted"}


class ResetConfirmRequest(BaseModel):
    confirm: str


def _require_exact_confirm(confirm: str, expected: str):
    # The frontend already requires typing this exact phrase before it
    # even sends the request -- but that check lived ONLY in the React
    # component, so any direct API call (a stray script, a retried
    # request, curl) could wipe this data with zero confirmation at all.
    # Enforcing it server-side closes that gap; the frontend's own prompt
    # is unchanged, it's just no longer the only thing stopping this.
    if (confirm or "").strip() != expected:
        raise HTTPException(
            status_code=400,
            detail=f"Type exactly \"{expected}\" in the confirm field to proceed."
        )


@router.delete("/reset/schedule_data")
def reset_schedule_data(req: ResetConfirmRequest, db: Session = Depends(get_db), current_user=Depends(require_admin)):
    _require_exact_confirm(req.confirm, "RESET")
    lock = db.query(ScheduleRunLock).filter_by(id=1).first()
    if lock and lock.is_running:
        raise HTTPException(status_code=409, detail=f"A schedule run ('{lock.run_label}') is in progress — wait for it to finish first.")
    db.query(ScheduleAssignment).delete()
    db.query(ScheduleConflict).delete()
    db.query(ScheduleRun).delete()
    # Blocks are re-derived each run from whatever's in BlockData (manual
    # entries, seed_default_blocks, etc.) -- leaving old rows behind here
    # was letting a department re-add/re-seed blocks for a fresh attempt
    # on top of what was never cleared, duplicating the same block_code
    # under a new row instead of replacing it.
    db.query(BlockData).delete()
    db.commit()
    return {"status": "cleared", "message": "All schedule runs and blocks deleted"}


@router.delete("/reset/all")
def reset_all(req: ResetConfirmRequest, db: Session = Depends(get_db), current_user=Depends(require_admin)):
    _require_exact_confirm(req.confirm, "RESET ALL")
    lock = db.query(ScheduleRunLock).filter_by(id=1).first()
    if lock and lock.is_running:
        raise HTTPException(status_code=409, detail=f"A schedule run ('{lock.run_label}') is in progress — wait for it to finish first.")
    db.query(ScheduleAssignment).delete()
    db.query(ScheduleConflict).delete()
    db.query(ScheduleRun).delete()
    db.query(FacultyData).delete()
    db.query(RoomData).delete()
    db.query(BlockData).delete()
    db.query(DeptReady).delete()
    db.commit()
    return {"status": "cleared", "message": "All schedule data, faculty, rooms, blocks, and ready status cleared"}

@router.get("/schedule/export/{run_id}")
def export_schedule_run(run_id: int, db: Session = Depends(get_db), current_user=Depends(require_admin)):
    run = db.query(ScheduleRun).filter(ScheduleRun.id == run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Schedule run not found")
        
    zip_buffer = generate_export_zip(run_id, db)
    
    return StreamingResponse(
        zip_buffer, 
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename=Schedule_Export_Run_{run_id}.zip"}
    )