from core.models import Faculty, Subject, Room, TimeRange, Block, Curriculum
from data.faculty_rules import apply_type_rules, min_load_for
#from services.llm_service import classify_subject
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
            # skip invalid rows loudly instead of silently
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
    """Reinterprets an ambiguous bare-hour end time (e.g. "3:00") as PM when it would otherwise precede the start."""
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
        min_required = min_load_for(norm_type)
        if max_load < min_required:
            print(f"[load_faculty_from_excel] SKIPPED faculty '{data.get('faculty_code')}': "
                  f"max_load is {max_load} for type '{norm_type}', must be at least {min_required}.")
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

        # default to available if the column is blank
        avail_raw = data.get("is_available")
        is_available = True if avail_raw is None or str(avail_raw).strip() == "" else \
            str(avail_raw).strip() in ("1", "True", "true", "TRUE", "1.0", "Yes", "yes", "YES")

        capacity = int(data.get("capacity") or 0)
        if capacity <= 0:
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