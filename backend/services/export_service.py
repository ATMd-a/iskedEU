import io
import zipfile
from xml.sax.saxutils import escape
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, PageBreak
from models_db import ScheduleAssignment

MAROON_FILL = PatternFill(start_color="800000", end_color="800000", fill_type="solid")
WHITE_FONT = Font(color="FFFFFF", bold=True)
BLACK_FONT = Font(color="000000")
BOLD_FONT = Font(bold=True)
THIN_BORDER = Border(
    left=Side(style='thin'), right=Side(style='thin'),
    top=Side(style='thin'), bottom=Side(style='thin')
)

def create_master_excel(assignments):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Master Schedule"
    
    headers = ["Department", "Block", "Subject", "Faculty", "Room", "Day", "Start Time", "End Time"]
    for col_num, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col_num, value=header)
        cell.fill = MAROON_FILL
        cell.font = WHITE_FONT
        cell.alignment = Alignment(horizontal="center")
        
    for row_num, a in enumerate(assignments, 2):
        ws.cell(row=row_num, column=1, value=a.dept_code)
        ws.cell(row=row_num, column=2, value=a.block_code)
        ws.cell(row=row_num, column=3, value=a.subject_code)
        ws.cell(row=row_num, column=4, value=a.faculty_name)
        ws.cell(row=row_num, column=5, value=a.room_name)
        ws.cell(row=row_num, column=6, value=a.time_day)
        ws.cell(row=row_num, column=7, value=a.time_start)
        ws.cell(row=row_num, column=8, value=a.time_end)
        
    for col in ws.columns:
        max_length = 0
        column = col[0].column_letter
        for cell in col:
            try:
                if len(str(cell.value)) > max_length:
                    max_length = len(cell.value)
            except:
                pass
        adjusted_width = (max_length + 2)
        ws.column_dimensions[column].width = adjusted_width
        
    return wb

def create_department_excel(assignments, dept_code):
    wb = openpyxl.Workbook()
    
    # 1. Blocks Sheet
    ws_blocks = wb.active
    ws_blocks.title = "Block Schedules"
    headers = ["Block", "Subject", "Faculty", "Room", "Day", "Start Time", "End Time"]
    for col_num, header in enumerate(headers, 1):
        cell = ws_blocks.cell(row=1, column=col_num, value=header)
        cell.fill = MAROON_FILL
        cell.font = WHITE_FONT
        cell.alignment = Alignment(horizontal="center")
        
    for row_num, a in enumerate(sorted(assignments, key=lambda x: str(x.block_code)), 2):
        ws_blocks.cell(row=row_num, column=1, value=a.block_code)
        ws_blocks.cell(row=row_num, column=2, value=a.subject_code)
        ws_blocks.cell(row=row_num, column=3, value=a.faculty_name)
        ws_blocks.cell(row=row_num, column=4, value=a.room_name)
        ws_blocks.cell(row=row_num, column=5, value=a.time_day)
        ws_blocks.cell(row=row_num, column=6, value=a.time_start)
        ws_blocks.cell(row=row_num, column=7, value=a.time_end)
    
    # 2. Faculty Sheet
    ws_faculty = wb.create_sheet(title="Faculty Timetables")
    headers = ["Faculty", "Subject", "Block", "Room", "Day", "Start Time", "End Time"]
    for col_num, header in enumerate(headers, 1):
        cell = ws_faculty.cell(row=1, column=col_num, value=header)
        cell.fill = MAROON_FILL
        cell.font = WHITE_FONT
        cell.alignment = Alignment(horizontal="center")
        
    for row_num, a in enumerate(sorted(assignments, key=lambda x: str(x.faculty_name)), 2):
        ws_faculty.cell(row=row_num, column=1, value=a.faculty_name)
        ws_faculty.cell(row=row_num, column=2, value=a.subject_code)
        ws_faculty.cell(row=row_num, column=3, value=a.block_code)
        ws_faculty.cell(row=row_num, column=4, value=a.room_name)
        ws_faculty.cell(row=row_num, column=5, value=a.time_day)
        ws_faculty.cell(row=row_num, column=6, value=a.time_start)
        ws_faculty.cell(row=row_num, column=7, value=a.time_end)
        
    # Auto-adjust columns for all sheets
    for sheet in wb.sheetnames:
        ws = wb[sheet]
        for col in ws.columns:
            max_length = 0
            column = col[0].column_letter
            for cell in col:
                try:
                    if len(str(cell.value)) > max_length:
                        max_length = len(cell.value)
                except:
                    pass
            ws.column_dimensions[column].width = max_length + 2
            
    return wb

def generate_export_zip(run_id, db):
    assignments = db.query(ScheduleAssignment).filter(ScheduleAssignment.run_id == run_id).all()
    
    # Group by dept
    by_dept = {}
    for a in assignments:
        if a.dept_code not in by_dept:
            by_dept[a.dept_code] = []
        by_dept[a.dept_code].append(a)
        
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zip_file:
        
        # Create Master Excel
        master_wb = create_master_excel(assignments)
        master_buffer = io.BytesIO()
        master_wb.save(master_buffer)
        master_buffer.seek(0)
        zip_file.writestr("Master_Schedule.xlsx", master_buffer.read())
        
        # Create Dept Folders and Excels
        for dept, dept_assignments in by_dept.items():
            dept_wb = create_department_excel(dept_assignments, dept)
            dept_buffer = io.BytesIO()
            dept_wb.save(dept_buffer)
            dept_buffer.seek(0)
            zip_file.writestr(f"Departments/{dept}/{dept}_Schedule.xlsx", dept_buffer.read())
            
    zip_buffer.seek(0)
    return zip_buffer


# ---------------------------------------------------------------------------
# Wall posters — one printable page per block (or per room), meant to be
# printed and physically posted on classroom walls / room doors, not read
# on screen. Large type, minimal columns, one subject per row per meeting
# day (a class meeting "MW" gets its own row under Monday AND Wednesday, so
# the sheet reads the way a person scanning a wall poster actually expects).
# ---------------------------------------------------------------------------

_POSTER_DAY_EXPAND = {
    "MW": ["Monday", "Wednesday"],
    "TTH": ["Tuesday", "Thursday"],
    "F": ["Friday"],
    "SAT": ["Saturday"],
    "SUN": ["Sunday"],
}
_POSTER_DAY_ORDER = {
    "Monday": 1, "Tuesday": 2, "Wednesday": 3, "Thursday": 4,
    "Friday": 5, "Saturday": 6, "Sunday": 7
}


def _group_for_poster(assignments, group_attr):
    """
    Groups assignments by the given attribute (e.g. "block_code" or
    "room_name"), expanding each compound meeting day (MW/TTH) into one row
    per real day, sorted day-then-time so each page reads top-to-bottom the
    way a physical weekly schedule does.
    """
    grouped = {}
    for a in assignments:
        group_val = getattr(a, group_attr) or "—"
        for day in _POSTER_DAY_EXPAND.get(a.time_day, [a.time_day]):
            grouped.setdefault(group_val, []).append({"day": day, "assignment": a})
    for rows in grouped.values():
        rows.sort(key=lambda r: (
            _POSTER_DAY_ORDER.get(r["day"], 9), r["assignment"].time_start
        ))
    return grouped


def _poster_styles():
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PosterTitle", parent=styles["Title"], fontSize=28,
        alignment=TA_CENTER, spaceAfter=6, textColor=colors.HexColor("#1a1a1a")
    )
    subtitle_style = ParagraphStyle(
        "PosterSubtitle", parent=styles["Normal"], fontSize=14,
        alignment=TA_CENTER, textColor=colors.HexColor("#800000"),
        fontName="Helvetica-Bold", spaceAfter=4
    )
    meta_style = ParagraphStyle(
        "PosterMeta", parent=styles["Normal"], fontSize=10,
        alignment=TA_CENTER, textColor=colors.grey, spaceAfter=18
    )
    return title_style, subtitle_style, meta_style


def _build_poster_pdf(grouped, columns, heading_fn, row_fn, meta_line):
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        topMargin=25 * mm, bottomMargin=20 * mm, leftMargin=18 * mm, rightMargin=18 * mm
    )
    title_style, subtitle_style, meta_style = _poster_styles()
    elements = []

    group_keys = sorted(grouped.keys(), key=lambda x: str(x))
    for idx, group_val in enumerate(group_keys):
        rows = grouped[group_val]
        big_title, subtitle = heading_fn(group_val, rows)

        elements.append(Paragraph(escape(str(big_title)), title_style))
        if subtitle:
            elements.append(Paragraph(escape(str(subtitle)), subtitle_style))
        elements.append(Paragraph(escape(meta_line), meta_style))

        table_data = [columns] + [row_fn(r) for r in rows]
        if len(table_data) == 1:
            table_data.append(["No classes scheduled."] + [""] * (len(columns) - 1))

        col_width = (A4[0] - 36 * mm) / len(columns)
        t = Table(table_data, colWidths=[col_width] * len(columns), repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#800000")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 12),
            ("FONTSIZE", (0, 1), (-1, -1), 11),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f5f5f5")]),
            ("GRID", (0, 0), (-1, -1), 0.75, colors.HexColor("#cccccc")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ]))
        elements.append(t)

        if idx < len(group_keys) - 1:
            elements.append(PageBreak())

    doc.build(elements)
    buffer.seek(0)
    return buffer


def generate_block_posters_pdf(assignments, dept_code, semester_label, generated_label):
    grouped = _group_for_poster(assignments, "block_code")
    meta_line = f"{semester_label}  ·  Generated {generated_label}"

    def heading(block_code, rows):
        return block_code, f"{dept_code} — Class Schedule"

    def row(r):
        a = r["assignment"]
        return [r["day"], f"{a.time_start} - {a.time_end}", a.subject_code, a.faculty_name, a.room_name]

    columns = ["Day", "Time", "Subject", "Faculty", "Room"]
    return _build_poster_pdf(grouped, columns, heading, row, meta_line)


def generate_room_posters_pdf(assignments, dept_code, semester_label, generated_label):
    grouped = _group_for_poster(assignments, "room_name")
    meta_line = f"{semester_label}  ·  Generated {generated_label}"

    def heading(room_name, rows):
        return room_name, f"{dept_code} — Room Schedule"

    def row(r):
        a = r["assignment"]
        return [r["day"], f"{a.time_start} - {a.time_end}", a.subject_code, a.block_code, a.faculty_name]

    columns = ["Day", "Time", "Subject", "Block", "Faculty"]
    return _build_poster_pdf(grouped, columns, heading, row, meta_line)
