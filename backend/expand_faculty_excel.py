import sys, glob, openpyxl
from database import SessionLocal
from models_db import FacultyData

APPLY = "--apply" in sys.argv

# Build name -> final specialization list straight from the already-updated
# database (source of truth now), then write that same list into the
# matching Excel file by faculty_code.
db = SessionLocal()
final_by_dept_pool = {}
for row in db.query(FacultyData).all():
    final_by_dept_pool[(row.dept_code, row.pool)] = {
        f["faculty_code"]: f["specialization"] for f in (row.data or [])
    }
db.close()

files = sorted(glob.glob("/app/dev_data/*/*FACULTY*.xlsx") + glob.glob("/app/dev_data/*/*Faculty*.xlsx"))
files = sorted(set(files))

total_changed = 0
for fp in files:
    is_ge = "GE" in fp.upper().split("/")[-1]
    dept = fp.split("/dev_data/")[1].split("/")[0]
    pool = "ge" if is_ge else "own"
    lookup = final_by_dept_pool.get((dept, pool))
    if not lookup:
        continue
    wb = openpyxl.load_workbook(fp)
    ws = wb.active
    headers = [c.value for c in ws[1]]
    code_col = headers.index("faculty_code") + 1
    spec_col = headers.index("specializations") + 1
    changed_here = False
    for r in range(2, ws.max_row + 1):
        code_val = ws.cell(row=r, column=code_col).value
        if not code_val or not str(code_val).strip():
            continue
        new_spec = lookup.get(str(code_val).strip())
        if new_spec is None:
            continue
        old_val = ws.cell(row=r, column=spec_col).value
        new_val = ", ".join(new_spec)
        if str(old_val or "") != new_val:
            total_changed += 1
            changed_here = True
            if APPLY:
                ws.cell(row=r, column=spec_col).value = new_val
    if APPLY and changed_here:
        wb.save(fp)

print(f"rows changed: {total_changed}")
print("APPLIED" if APPLY else "DRY RUN")
