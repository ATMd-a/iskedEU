import openpyxl
import glob
import sys

APPLY = "--apply" in sys.argv

files = sorted(set(
    glob.glob("dev_data/*/*FACULTY*.xlsx") + glob.glob("dev_data/*/*Faculty*.xlsx")
))

total_changed = 0
for fp in files:
    is_ge = "GE" in fp.upper().split("/")[-1]
    wb = openpyxl.load_workbook(fp)
    ws = wb.active
    headers = [c.value for c in ws[1]]
    name_col = headers.index("name") + 1
    code_col = headers.index("faculty_code") + 1
    dept_col = headers.index("dept_code") + 1

    print(f"=== {fp} (pool={'ge' if is_ge else 'own'}) ===")
    n = 0
    changes = []
    for r in range(2, ws.max_row + 1):
        code_val = ws.cell(row=r, column=code_col).value
        if not code_val or not str(code_val).strip():
            continue
        n += 1
        dept_val = ws.cell(row=r, column=dept_col).value or fp.split("/")[1]
        dept_val = str(dept_val).strip().upper()
        old_name = ws.cell(row=r, column=name_col).value
        new_name = f"Prof {dept_val}-GE {n}" if is_ge else f"Prof {dept_val}{n}"
        changes.append((old_name, new_name))
        if APPLY:
            ws.cell(row=r, column=name_col).value = new_name

    preview = changes[:3] + changes[-1:] if len(changes) > 4 else changes
    for i, (old, new) in enumerate(preview):
        if len(changes) > 4 and i == 3:
            print("  ...")
        print(f"  {old!r:35s} -> {new!r}")
    print(f"  total rows: {len(changes)}")
    total_changed += len(changes)

    if APPLY:
        wb.save(fp)

print()
print(f"{'APPLIED' if APPLY else 'DRY RUN'} — {total_changed} faculty rows across {len(files)} files")
