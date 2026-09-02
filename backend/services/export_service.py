import io
import zipfile
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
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
