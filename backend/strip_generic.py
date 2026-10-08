import glob, openpyxl, sys

APPLY = "--apply" in sys.argv
GENERIC = {"professional_development", "critical_thinking", "analytical_skills"}

files = sorted(glob.glob("/app/dev_data/*/*.xlsx"))
curriculum_files = [f for f in files if "FACULTY" not in f.upper() and "ROOM" not in f.upper()]

total_changed = 0
for fp in curriculum_files:
    wb = openpyxl.load_workbook(fp)
    ws = wb.active
    headers = [c.value for c in ws[1]]
    if "specializations" not in headers or "code" not in headers:
        continue
    idx = {h: i for i, h in enumerate(headers)}
    spec_col = idx["specializations"] + 1
    code_col = idx["code"] + 1
    pri_col = idx.get("priority")
    changed_here = False
    for r in range(2, ws.max_row + 1):
        code_val = ws.cell(row=r, column=code_col).value
        if not code_val or not str(code_val).strip():
            continue
        if pri_col is not None:
            pri = str(ws.cell(row=r, column=pri_col + 1).value or "").strip().lower()
            if pri == "ge":
                continue
        spec_val = ws.cell(row=r, column=spec_col).value or ""
        spec_list = [x.strip() for x in str(spec_val).split(",") if x.strip()]
        new_list = [t for t in spec_list if t not in GENERIC]
        if new_list != spec_list:
            total_changed += 1
            changed_here = True
            if APPLY:
                ws.cell(row=r, column=spec_col).value = ", ".join(new_list)
    if APPLY and changed_here:
        wb.save(fp)

print(f"rows changed: {total_changed}")
print("APPLIED" if APPLY else "DRY RUN")
