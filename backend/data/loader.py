import csv
import json
from core.models import Faculty, Subject, Room, TimeRange, Block, Curriculum
from data.faculty_rules import apply_type_rules
#from services.llm_service import classify_subject
from services.enrichment_service import enrich_subject
import openpyxl

def load_subjects_from_excel(file_path):
    subjects = []
    wb = openpyxl.load_workbook(file_path, data_only=True)
    ws = wb.active  # first/only sheet, e.g. BSBA-MM

    headers = [str(c.value).strip().lower() if c.value else "" for c in ws[1]]

    for row in ws.iter_rows(min_row=2, values_only=True):
        data = dict(zip(headers, row))
        if not data.get("code"):
            continue

        specializations = str(data.get("specializations") or "").split(",")
        room_tags = str(data.get("room_tags") or "").split(",")

        subjects.append(Subject(
            code=str(data["code"]).strip(),
            name=str(data.get("name") or "").strip(),
            specializations=[s.strip().lower() for s in specializations if s.strip()],
            room_tags=[t.strip().lower() for t in room_tags if t.strip()],
            units=int(data.get("units") or 0),
            additional_units=int(data.get("addl_units") or data.get("additional_units") or 0),
            priority=str(data.get("priority") or ""),
            allow_cross_dept=bool(data.get("allow_cross-dept") or 0),
            subject_type=str(data.get("subject_type") or ""),
            year=int(data.get("year") or 0),
            sem=int(data.get("sem") or 0),
            requires_scheduling=not bool(data.get("no_scheduling") or data.get("off_campus") or 0),
        ))

    return subjects

# def load_faculty(path="data/faculty.csv"):
#     faculty = []
#     with open(path, newline="") as f:
#         reader = csv.DictReader(f)
#         for row in reader:

#             specializations = row["specializations"].split(",")

#             availability = []
#             for slot in row["availability"].split("|"):
#                 day, time_range = slot.split(":", 1)
#                 start, end = time_range.split("-")
#                 availability.append(TimeRange(day=day, start=start, end=end))

#             faculty.append(Faculty(
#                 faculty_code=row["faculty_code"],   # ✅ NEW
#                 name=row["name"],
#                 dept_code=row["dept_code"],         # ✅ NEW
#                 specialization=specializations,
#                 max_load=int(row["max_load"]),
#                 current_load=int(row["current_load"]),
#                 availability=availability,
#                 type=row["type"]                    # ✅ NEW
#             ))

#     return faculty


# def load_subjects(path="data/subjects2.csv"):
#     subjects = []

#     with open(path, newline="") as f:
#         reader = csv.DictReader(f)

#         for row in reader:

#             subjects.append(Subject(
#                 code=row["code"],
#                 name=row["name"],
#                 specializations=[s.strip().lower() for s in row["specializations"].split("|") if s.strip()],
#                 room_tags=[t.strip().lower() for t in row["room_tags"].split(",") if t.strip()],
#                 units=int(row["units"]),
#                 priority=row["priority"],
#                 allow_cross_dept=bool(int(row["allow_cross_dept"])),
#                 subject_type=row["subject_type"],
#                 year=int(row.get("year", 0) or 0),   # NEW, defaults to 0 if missing
#                 sem=int(row.get("sem", 0) or 0)       # NEW, defaults to 0 if missing
#             ))

#     return subjects

# def load_rooms(path="data/rooms.csv"):
#     rooms = []

#     with open(path, newline="") as f:
#         reader = csv.DictReader(f)

#         for row in reader:

#             rooms.append(Room(
#                 room_code=row["room_code"],
#                 name=row["name"],
#                 dept_code=row["dept_code"],
#                 building=row["building"],
#                 capacity=int(row["capacity"]),
#                 room_tag=[t.strip().lower() for t in row["room_tags"].split(",")],
#             ))

#     return rooms


# def load_curricula(path="data/curriculum.csv"):
#     raw = {}

#     with open(path, newline="") as f:
#         reader = csv.DictReader(f)
#         for row in reader:
#             code = row["curriculum_code"]

#             key = (code, row["semester"])  # ✅ separate per semester

#             if key not in raw:
#                 raw[key] = {
#                     "curriculum_code": code,
#                     "dept_code": row["dept_code"],
#                     "year_level": int(row["year_level"]),
#                     "semester": int(row["semester"]),  # ✅ KEEP
#                     "subject_codes": []
#                 }

#             # raw[key]["subject_codes"].append(row["subject_code"])
#             codes = [c.strip() for c in row["subject_code"].split(",") if c.strip()]
#             raw[key]["subject_codes"].extend(codes)

#     curricula = []
#     for data in raw.values():
#         curricula.append(Curriculum(
#             curriculum_code=data["curriculum_code"],
#             dept_code=data["dept_code"],
#             year_level=data["year_level"],
#             semester=data["semester"],
#             subject_codes=data["subject_codes"]
#         ))

#     return curricula


# def load_blocks(path="data/blocks.csv"):
#     blocks = []
#     with open(path, newline="") as f:
#         reader = csv.DictReader(f)
#         for row in reader:
#             blocks.append(Block(
#                 block_code=row["block_code"],
#                 dept_code=row["dept_code"], 
#                 program=row["program"],       # ✅ NEW
#                 year_level=int(row["year_level"]),
#                 curriculum_code=row["curriculum_code"],
#                 students=int(row["students"])
#             ))

#     return blocks




def load_subjects_from_excel(file_path):
    all_programs = {}
    wb = openpyxl.load_workbook(file_path, data_only=True)
    
    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        
        # Skip empty sheets
        if not ws.max_row or ws.max_row < 2:
            continue
            
        # Check if row 1 has valid data
        first_row = [c.value for c in ws[1]]
        if not any(first_row):
            continue
            
        headers = [str(c).strip().lower() if c else "" for c in first_row]
        
        # Ensure it's a valid subjects sheet by checking for a 'code' column
        if 'code' not in headers:
            continue

        subjects = []
        for row in ws.iter_rows(min_row=2, values_only=True):
            data = dict(zip(headers, row))
            if not data.get("code"):
                continue

            specializations = str(data.get("specializations") or "").split(",")
            room_tags = str(data.get("room_tags") or "").split(",")

            units = int(data.get("units") or 0)
            year = int(data.get("year") or 0)
            sem = int(data.get("sem") or 0)
            # A blank/zero units, year, or sem cell doesn't just mean "this
            # row is incomplete" — units<=0 silently becomes a fabricated
            # 3-hour slot (see cnp_scheduler.py's _subject_requires_scheduling),
            # and an invalid year/sem makes the subject land in a curriculum
            # bucket no real block will ever reference, so it just vanishes
            # with no error anywhere. Loud and skipped, not silently kept.
            if units <= 0 or year <= 0 or sem not in (1, 2, 3):
                print(f"[load_subjects_from_excel] SKIPPED '{sheet_name}' subject "
                      f"'{data.get('code')}': units={units}, year={year}, sem={sem} "
                      f"— units must be >0, year must be >0, sem must be 1/2/3.")
                continue

            subjects.append(Subject(
                code=str(data["code"]).strip(),
                name=str(data.get("name") or "").strip(),
                specializations=[s.strip().lower() for s in specializations if s.strip()],
                room_tags=[t.strip().lower() for t in room_tags if t.strip()],
                units=units,
                additional_units=int(data.get("addl_units") or data.get("additional_units") or 0),
                priority=str(data.get("priority") or ""),
                allow_cross_dept=bool(data.get("allow_cross-dept") or data.get("allow_cross_dept") or 0),
                subject_type=str(data.get("subject_type") or ""),
                year=year,
                sem=sem,
                requires_scheduling=not bool(data.get("no_scheduling") or data.get("off_campus") or 0),
            ))

        all_programs[sheet_name.strip()] = subjects

    return all_programs


def _normalize_end_time(start_str: str, end_str: str) -> str:
    """
    Faculty availability is often written by hand with a 12-hour-style end
    time and no AM/PM marker, e.g. "07:30-3:00" meaning 7:30 AM to 3:00 PM.
    Read literally as 24-hour time, "3:00" is 3:00 AM — before the start
    time — which makes the window invalid and fails every class-slot check
    for that day. If the end hour would put the window before its own
    start, and the hour is a plausible bare-PM value (1-7), reinterpret it
    as PM instead of rejecting or silently breaking every match downstream.
    """
    try:
        sh, sm = map(int, start_str.split(":"))
        eh, em = map(int, end_str.split(":"))
    except ValueError:
        return end_str
    if eh * 60 + em <= sh * 60 + sm and 1 <= eh <= 7:
        eh += 12
    return f"{eh:02d}:{em:02d}"


def load_faculty_from_excel(file_path):
    faculty = []
    wb = openpyxl.load_workbook(file_path, data_only=True)
    ws = wb.active
    headers = [str(c.value).strip().lower() if c.value else "" for c in ws[1]]

    for row in ws.iter_rows(min_row=2, values_only=True):
        data = dict(zip(headers, row))
        if not data.get("faculty_code"):
            continue

        specializations = [s.strip().lower() for s in str(data.get("specializations") or "").split(",") if s.strip()]

        availability = []
        for slot in str(data.get("availability") or "").split("|"):
            if ":" not in slot:
                continue
            day, time_range = slot.split(":", 1)
            if "-" not in time_range:
                continue
            start, end = time_range.split("-")
            start = start.strip()
            end = _normalize_end_time(start, end.strip())
            availability.append(TimeRange(day=day.strip(), start=start, end=end))

        norm_type, max_load, availability = apply_type_rules(
            str(data.get("type") or ""), int(data.get("max_load") or 0), availability
        )
        if norm_type not in ("Full-time", "Part-time") and max_load <= 0:
            # Full-time/Part-time always get a real max_load from
            # apply_type_rules regardless of this cell -- only the other
            # types (e.g. Contractual) use the sheet's value as-is, so a
            # blank/zero cell here would silently bench that person from
            # ever receiving a real teaching load.
            print(f"[load_faculty_from_excel] SKIPPED faculty '{data.get('faculty_code')}': "
                  f"max_load is {max_load} for type '{norm_type}', must be greater than 0.")
            continue

        assigned_subjects = [s.strip() for s in str(data.get("assigned_subjects") or "").split(",") if s.strip()]

        faculty.append(Faculty(
            faculty_code=str(data["faculty_code"]).strip(),
            name=str(data.get("name") or "").strip(),
            dept_code=str(data.get("dept_code") or "").strip(),
            specialization=specializations,
            max_load=max_load,
            current_load=int(data.get("current_load") or 0),
            availability=availability,
            type=norm_type,
            assigned_subjects=assigned_subjects
        ))

    return faculty


def load_rooms_from_excel(file_path):
    rooms = []
    wb = openpyxl.load_workbook(file_path, data_only=True)
    ws = wb.active
    headers = [str(c.value).strip().lower() if c.value else "" for c in ws[1]]

    for row in ws.iter_rows(min_row=2, values_only=True):
        data = dict(zip(headers, row))
        if not data.get("room_code"):
            continue

        room_tags = [t.strip().lower() for t in str(data.get("room_tags") or "").split(",") if t.strip()]
        # Subject codes are case-sensitive (e.g. "NROTC1"), unlike room_tags.
        authorized_subjects = [c.strip() for c in str(data.get("authorized_subjects") or "").split(",") if c.strip()]

        cross_raw = data.get("cross_dept_allowed")
        cross_dept_allowed = str(cross_raw).strip() in ("1", "True", "true", "TRUE", "1.0")

        # Default available — a blank/missing column shouldn't silently
        # exclude every existing room from scheduling.
        avail_raw = data.get("is_available")
        is_available = True if avail_raw is None or str(avail_raw).strip() == "" else \
            str(avail_raw).strip() in ("1", "True", "true", "TRUE", "1.0", "Yes", "yes", "YES")

        capacity = int(data.get("capacity") or 0)
        if capacity <= 0:
            # A blank/zero capacity cell would otherwise silently pass
            # CSP.validate_room_time's `capacity < students` check for
            # NOTHING (no real block has students<=0 anymore), making this
            # room permanently unusable with no error raised anywhere --
            # skip it and say so loudly instead, same as every other
            # loader.py row this file already rejects with a print.
            print(f"[load_rooms_from_excel] SKIPPED room '{data.get('room_code')}': "
                  f"capacity is {capacity}, must be greater than 0.")
            continue

        rooms.append(Room(
            room_code=str(data["room_code"]).strip(),
            name=str(data.get("name") or "").strip(),
            dept_code=str(data.get("dept_code") or "").strip(),
            building=str(data.get("building") or "").strip(),
            capacity=capacity,
            room_tag=room_tags,
            cross_dept_allowed=cross_dept_allowed,
            is_available=is_available,
            authorized_subjects=authorized_subjects
        ))

    return rooms


# Module-level exports — same pattern as synthetic.py
# faculty = load_faculty()
# subjects = load_subjects()
# rooms = load_rooms()
# curricula = load_curricula()
# blocks = load_blocks()