import json, sys, glob, openpyxl
sys.path.insert(0, '/app/spec_scratch')
from spec_additions_10 import ADDITIONS
from keyword_fallback import keyword_tags

APPLY = "--apply" in sys.argv

# Broad-but-real last resort for the rare subject where neither hand-picked
# nor keyword-derived tags reach 4 -- genuine transferable-skill facets any
# curriculum committee could defensibly tag, not arbitrary filler.
LAST_RESORT = ["professional_development", "critical_thinking", "analytical_skills"]


def final_tags(existing, name, code_name_key):
    combined = list(existing)
    for t in ADDITIONS.get(code_name_key, []):
        if t not in combined:
            combined.append(t)
    if len(combined) < 4:
        for t in keyword_tags(name):
            if t not in combined:
                combined.append(t)
            if len(combined) >= 4:
                break
    if len(combined) < 4:
        for t in LAST_RESORT:
            if t not in combined:
                combined.append(t)
            if len(combined) >= 4:
                break
    return combined[:4] if len(combined) > 4 else combined


files = sorted(glob.glob('/app/dev_data/*/*.xlsx'))
curriculum_files = [f for f in files if 'FACULTY' not in f.upper() and 'ROOM' not in f.upper()]

total_rows = 0
total_changed = 0
still_short = []
sample = []

for fp in curriculum_files:
    wb = openpyxl.load_workbook(fp)
    ws = wb.active
    headers = [c.value for c in ws[1]]
    if 'specializations' not in headers or 'code' not in headers:
        continue
    idx = {h: i for i, h in enumerate(headers)}
    spec_col = idx['specializations'] + 1
    code_col = idx['code'] + 1
    name_col = idx['name'] + 1
    pri_col = idx.get('priority')

    for r in range(2, ws.max_row + 1):
        code_val = ws.cell(row=r, column=code_col).value
        if not code_val or not str(code_val).strip():
            continue
        if pri_col is not None:
            pri = str(ws.cell(row=r, column=pri_col + 1).value or '').strip().lower()
            if pri == 'ge':
                continue
        name_val = ws.cell(row=r, column=name_col).value or ''
        spec_val = ws.cell(row=r, column=spec_col).value or ''
        existing = [x.strip() for x in str(spec_val).split(',') if x.strip()]
        total_rows += 1
        if len(existing) >= 4:
            continue
        key = (str(code_val).strip(), str(name_val).strip())
        new_tags = final_tags(existing, str(name_val), key)
        if len(new_tags) < 4:
            still_short.append((fp, code_val, name_val, new_tags))
        if len(sample) < 20 and new_tags != existing:
            sample.append((fp.split('/')[-2], code_val, name_val, existing, new_tags))
        if new_tags != existing:
            total_changed += 1
            if APPLY:
                ws.cell(row=r, column=spec_col).value = ", ".join(new_tags)

    if APPLY:
        wb.save(fp)

print(f"total major rows scanned: {total_rows}")
print(f"rows changed: {total_changed}")
print(f"rows STILL short of 4 after all fallbacks: {len(still_short)}")
for s in still_short[:20]:
    print(' STILL SHORT', s)
print()
print("=== sample of changes ===")
for s in sample:
    print(s)
print()
print("APPLIED" if APPLY else "DRY RUN")
