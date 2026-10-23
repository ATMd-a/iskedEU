import io
import zipfile
from xml.sax.saxutils import escape
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, PageBreak, Spacer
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
# Wall posters — printable, landscape, laid out as an actual weekly
# timetable grid (days across, timeslots down the side) rather than a flat
# list, so a printed poster reads the same way the Schedule Report's
# on-screen grid does. Two shapes:
#   - Single-target: one block or one room, one landscape page, normal
#     printer paper.
#   - "All": the same grid repeated once per block/room, one page each
#     (unchanged behavior from before, just now a grid instead of a list).
#   - Overall: the WHOLE department's timetable, every block/room/faculty
#     at once — too dense for one page, so it's tiled across 4 landscape
#     pages in a 2x2 layout meant to be printed and taped together into one
#     big wall board.
# ---------------------------------------------------------------------------

_POSTER_DAY_EXPAND = {
    "MW": ["Monday", "Wednesday"],
    "TTH": ["Tuesday", "Thursday"],
    "F": ["Friday"],
    "SAT": ["Saturday"],
    "SUN": ["Sunday"],
}
_POSTER_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

# The system's own standard timeslot grid (see ConflictsTab.jsx's
# MANUAL_TIMESLOTS / core/cnp_scheduler.py's generate_timeslots_for_day) —
# every real class's start time falls inside exactly one of these windows,
# even though its own duration (derived from subject units) may be shorter
# than the window. Posters bucket by window for a clean grid; the cell text
# shows a class's own real start–end time, not the window's.
_POSTER_WINDOWS = [
    ("06:00", "07:30"), ("07:30", "09:00"), ("09:00", "10:30"), ("10:30", "12:00"),
    ("13:00", "14:30"), ("14:30", "16:00"), ("16:00", "18:00"), ("18:00", "20:00"),
]


def _to_minutes(hhmm):
    try:
        h, m = hhmm.split(":")
        return int(h) * 60 + int(m)
    except (ValueError, AttributeError):
        return 0


def _window_index(time_start):
    """Which _POSTER_WINDOWS row a class starting at time_start belongs in."""
    start_min = _to_minutes(time_start)
    for i, (w_start, w_end) in enumerate(_POSTER_WINDOWS):
        if _to_minutes(w_start) <= start_min < _to_minutes(w_end):
            return i
    return len(_POSTER_WINDOWS) - 1


def _expand_by_day(assignments, filter_attr=None, filter_value=None):
    """
    Optionally filters to one block/room, then expands each compound
    meeting day (MW/TTH) into one (day, assignment) entry per real day.
    """
    out = []
    for a in assignments:
        if filter_attr and (getattr(a, filter_attr) or None) != filter_value:
            continue
        for day in _POSTER_DAY_EXPAND.get(a.time_day, [a.time_day]):
            out.append((day, a))
    return out


def _build_grid(day_assignment_pairs):
    """
    { day: { window_index: [assignment, ...] } } — a list per cell (not a
    single value) because the Overall poster can have several classes
    running at the same day/window across different rooms/blocks; a
    single-block or single-room poster will just always have 0 or 1.
    """
    grid = {}
    days_present = set()
    for day, a in day_assignment_pairs:
        days_present.add(day)
        grid.setdefault(day, {}).setdefault(_window_index(a.time_start), []).append(a)
    ordered_days = [d for d in _POSTER_DAYS if d in days_present]
    return grid, (ordered_days or ["Monday"])


def _poster_styles():
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PosterTitle", parent=styles["Title"], fontSize=24,
        alignment=TA_CENTER, spaceAfter=4, textColor=colors.HexColor("#1a1a1a")
    )
    subtitle_style = ParagraphStyle(
        "PosterSubtitle", parent=styles["Normal"], fontSize=13,
        alignment=TA_CENTER, textColor=colors.HexColor("#800000"),
        fontName="Helvetica-Bold", spaceAfter=3
    )
    meta_style = ParagraphStyle(
        "PosterMeta", parent=styles["Normal"], fontSize=9,
        alignment=TA_CENTER, textColor=colors.grey, spaceAfter=10
    )
    cell_style = ParagraphStyle(
        "PosterCell", parent=styles["Normal"], fontSize=9,
        alignment=TA_LEFT, leading=11
    )
    cell_style_dense = ParagraphStyle(
        "PosterCellDense", parent=styles["Normal"], fontSize=6.5,
        alignment=TA_LEFT, leading=8
    )
    return title_style, subtitle_style, meta_style, cell_style, cell_style_dense


def _grid_table_data(grid, days, window_range, cell_fn, cell_style):
    """
    Builds the [["Time", day1, day2, ...], [window, cell, cell, ...], ...]
    matrix Table() expects, for whichever slice of windows this page/tile
    is responsible for (window_range lets the Overall poster hand each
    tile only half the rows).
    """
    header = ["Time"] + days
    data = [header]
    for w_idx in window_range:
        w_start, w_end = _POSTER_WINDOWS[w_idx]
        row = [Paragraph(f"{w_start}<br/>{w_end}", cell_style)]
        for day in days:
            entries = grid.get(day, {}).get(w_idx, [])
            row.append(Paragraph(cell_fn(entries), cell_style) if entries else "")
        data.append(row)
    return data


def _grid_table_style(n_cols):
    return TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#800000")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, 0), 11),
        ("BACKGROUND", (0, 1), (0, -1), colors.HexColor("#f0e6e6")),
        ("FONTNAME", (0, 1), (0, -1), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.75, colors.HexColor("#cccccc")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (0, 0), (0, -1), "CENTER"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ])


def _single_target_cell(entries, columns):
    a = entries[0]
    parts = [getattr(a, col) for col in columns]
    return f"{a.time_start}-{a.time_end}<br/>" + "<br/>".join(escape(str(p) or "—") for p in parts)


def _build_single_page_poster(title, subtitle, meta_line, grid, days, cell_fn):
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=landscape(A4),
        topMargin=14 * mm, bottomMargin=12 * mm, leftMargin=14 * mm, rightMargin=14 * mm
    )
    title_style, subtitle_style, meta_style, cell_style, _ = _poster_styles()
    elements = [
        Paragraph(escape(title), title_style),
        Paragraph(escape(subtitle), subtitle_style),
        Paragraph(escape(meta_line), meta_style),
    ]
    data = _grid_table_data(grid, days, range(len(_POSTER_WINDOWS)), cell_fn, cell_style)
    usable_w = landscape(A4)[0] - 28 * mm
    time_col_w = 24 * mm
    day_col_w = (usable_w - time_col_w) / len(days)
    t = Table(data, colWidths=[time_col_w] + [day_col_w] * len(days), repeatRows=1)
    t.setStyle(_grid_table_style(len(days) + 1))
    elements.append(t)
    doc.build(elements)
    buffer.seek(0)
    return buffer


def generate_block_posters_pdf(assignments, dept_code, semester_label, generated_label, target_block=None):
    """
    target_block=None -> one landscape page per block (every block in
    `assignments`). A specific block_code -> just that one page/PDF.
    """
    meta_line = f"{semester_label}  ·  Generated {generated_label}"
    block_codes = [target_block] if target_block else sorted({a.block_code for a in assignments})

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=landscape(A4),
        topMargin=14 * mm, bottomMargin=12 * mm, leftMargin=14 * mm, rightMargin=14 * mm
    )
    title_style, subtitle_style, meta_style, cell_style, _ = _poster_styles()
    elements = []

    for idx, block_code in enumerate(block_codes):
        pairs = _expand_by_day(assignments, "block_code", block_code)
        grid, days = _build_grid(pairs)
        elements.append(Paragraph(escape(str(block_code)), title_style))
        elements.append(Paragraph(escape(f"{dept_code} — Class Schedule"), subtitle_style))
        elements.append(Paragraph(escape(meta_line), meta_style))

        cell_fn = lambda entries: _single_target_cell(entries, ["subject_code", "faculty_name", "room_name"])
        data = _grid_table_data(grid, days, range(len(_POSTER_WINDOWS)), cell_fn, cell_style)
        usable_w = landscape(A4)[0] - 28 * mm
        time_col_w = 24 * mm
        day_col_w = (usable_w - time_col_w) / len(days)
        t = Table(data, colWidths=[time_col_w] + [day_col_w] * len(days), repeatRows=1)
        t.setStyle(_grid_table_style(len(days) + 1))
        elements.append(t)

        if idx < len(block_codes) - 1:
            elements.append(PageBreak())

    if not block_codes:
        elements.append(Paragraph("No classes scheduled.", cell_style))

    doc.build(elements)
    buffer.seek(0)
    return buffer


def generate_room_posters_pdf(assignments, dept_code, semester_label, generated_label, target_room=None):
    """target_room=None -> one landscape page per room; a name -> just that one."""
    meta_line = f"{semester_label}  ·  Generated {generated_label}"
    room_names = [target_room] if target_room else sorted({a.room_name for a in assignments})

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=landscape(A4),
        topMargin=14 * mm, bottomMargin=12 * mm, leftMargin=14 * mm, rightMargin=14 * mm
    )
    title_style, subtitle_style, meta_style, cell_style, _ = _poster_styles()
    elements = []

    for idx, room_name in enumerate(room_names):
        pairs = _expand_by_day(assignments, "room_name", room_name)
        grid, days = _build_grid(pairs)
        elements.append(Paragraph(escape(str(room_name)), title_style))
        elements.append(Paragraph(escape(f"{dept_code} — Room Schedule"), subtitle_style))
        elements.append(Paragraph(escape(meta_line), meta_style))

        cell_fn = lambda entries: _single_target_cell(entries, ["subject_code", "block_code", "faculty_name"])
        data = _grid_table_data(grid, days, range(len(_POSTER_WINDOWS)), cell_fn, cell_style)
        usable_w = landscape(A4)[0] - 28 * mm
        time_col_w = 24 * mm
        day_col_w = (usable_w - time_col_w) / len(days)
        t = Table(data, colWidths=[time_col_w] + [day_col_w] * len(days), repeatRows=1)
        t.setStyle(_grid_table_style(len(days) + 1))
        elements.append(t)

        if idx < len(room_names) - 1:
            elements.append(PageBreak())

    if not room_names:
        elements.append(Paragraph("No classes scheduled.", cell_style))

    doc.build(elements)
    buffer.seek(0)
    return buffer


# ---------------------------------------------------------------------------
# Overall Schedule poster — a different concept from the two above: not one
# page per block/room, but the WHOLE department's timetable (every class,
# every room, every block, at once) as a single giant board, split into a
# 2x2 tile of landscape pages meant to be printed and taped together. Each
# tile repeats the day header and time column of ITS OWN slice so it's
# still readable as a standalone sheet before being taped up, plus a
# corner label saying which sheet it is and which edge it tapes to.
# ---------------------------------------------------------------------------

_TILE_LAYOUT = [
    ("top-left", "tapes to the RIGHT edge of Sheet 2, and the BOTTOM edge of Sheet 3"),
    ("top-right", "tapes to the LEFT edge of Sheet 1, and the BOTTOM edge of Sheet 4"),
    ("bottom-left", "tapes to the TOP edge of Sheet 1, and the RIGHT edge of Sheet 4"),
    ("bottom-right", "tapes to the TOP edge of Sheet 2, and the LEFT edge of Sheet 3"),
]


def _overall_cell(entries):
    lines = []
    for a in sorted(entries, key=lambda x: (x.block_code or "", x.time_start)):
        lines.append(
            f"<b>{escape(str(a.block_code or '—'))}</b> {escape(str(a.subject_code or ''))}"
            f"<br/>{escape(str(a.room_name or '—'))} · {escape(str(a.faculty_name or '—'))}"
        )
    return "<br/><br/>".join(lines)


def generate_overall_schedule_poster(assignments, dept_code, semester_label, generated_label):
    """
    Returns a 4-page landscape PDF: the full department timetable (every
    day, every standard timeslot, every simultaneous class) split into a
    top-left / top-right / bottom-left / bottom-right quadrant, one per
    page, meant to be printed and physically taped together into one big
    wall board. Day columns split roughly in half for left/right, timeslot
    rows split roughly in half for top/bottom.
    """
    pairs = _expand_by_day(assignments)
    grid, days = _build_grid(pairs)
    if len(days) < 2:
        # Still produce 4 pages (consistent shape for the frontend/caller)
        # even if every class happens to land on one day — just split the
        # single day's columns oddly rather than crashing on an empty half.
        days = days + days  # harmless duplicate column header, real-world depts span 5-6 days

    mid_day = max(1, len(days) // 2)
    left_days, right_days = days[:mid_day], days[mid_day:]
    n_windows = len(_POSTER_WINDOWS)
    mid_window = n_windows // 2
    top_windows, bottom_windows = range(0, mid_window), range(mid_window, n_windows)

    quadrants = [
        (left_days, top_windows), (right_days, top_windows),
        (left_days, bottom_windows), (right_days, bottom_windows),
    ]

    meta_line = f"Generated {generated_label}"
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=landscape(A4),
        topMargin=10 * mm, bottomMargin=10 * mm, leftMargin=10 * mm, rightMargin=10 * mm
    )
    title_style, subtitle_style, meta_style, _, cell_style_dense = _poster_styles()
    sheet_label_style = ParagraphStyle(
        "SheetLabel", parent=meta_style, fontSize=9,
        textColor=colors.HexColor("#800000"), fontName="Helvetica-Bold"
    )
    elements = []

    for i, (tile_days, tile_windows) in enumerate(quadrants):
        position, tape_note = _TILE_LAYOUT[i]
        elements.append(Paragraph(escape(f"{dept_code} — Overall Schedule"), title_style))
        elements.append(Paragraph(escape(f"{semester_label}  ·  Sheet {i + 1} of 4 ({position})"), subtitle_style))
        elements.append(Paragraph(escape(meta_line), meta_style))
        elements.append(Paragraph(escape(f"Assembly: {tape_note}."), sheet_label_style))
        elements.append(Spacer(1, 4 * mm))

        data = _grid_table_data(grid, tile_days, tile_windows, _overall_cell, cell_style_dense)
        usable_w = landscape(A4)[0] - 20 * mm
        time_col_w = 20 * mm
        day_col_w = (usable_w - time_col_w) / max(1, len(tile_days))
        t = Table(data, colWidths=[time_col_w] + [day_col_w] * len(tile_days), repeatRows=1)
        t.setStyle(_grid_table_style(len(tile_days) + 1))
        elements.append(t)

        if i < len(quadrants) - 1:
            elements.append(PageBreak())

    doc.build(elements)
    buffer.seek(0)
    return buffer
