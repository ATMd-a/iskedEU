import sys
from collections import Counter
from database import SessionLocal
from models_db import Program, FacultyData
from sqlalchemy.orm.attributes import flag_modified

APPLY = "--apply" in sys.argv

db = SessionLocal()

def subject_vocab_for(dept_code, pool):
    counts = Counter()
    want_ge = (pool == "ge")
    for prog in db.query(Program).filter_by(dept_code=dept_code).all():
        for s in (prog.subjects or []):
            is_ge = str(s.get("priority") or "").strip().lower() == "ge"
            if is_ge != want_ge:
                continue
            spec = s.get("specializations") or []
            if isinstance(spec, str):
                spec = [x.strip() for x in spec.split(",") if x.strip()]
            for t in spec:
                counts[t] += 1
    return [t for t, _ in counts.most_common()]

total_faculty = 0
total_additions = 0
preview = []

for row in db.query(FacultyData).all():
    vocab = subject_vocab_for(row.dept_code, row.pool)
    if not vocab:
        continue
    data = list(row.data or [])
    for i, f in enumerate(data):
        existing = list(f.get("specialization") or [])
        existing_lower = {x.lower() for x in existing}
        n_add = i % 3  # 0 -> stay at 3, 1 -> +1 (4), 2 -> +2 (5)
        if n_add == 0:
            continue
        added = []
        offset = i
        attempts = 0
        while len(added) < n_add and attempts < len(vocab) * 2:
            cand = vocab[(offset + attempts) % len(vocab)]
            attempts += 1
            if cand.lower() not in existing_lower and cand not in added:
                added.append(cand)
        if added:
            f["specialization"] = existing + added
            total_additions += len(added)
            if len(preview) < 25:
                preview.append((row.dept_code, row.pool, f.get("name"), existing, added))
        total_faculty += 1
    row.data = data
    flag_modified(row, "data")

if APPLY:
    db.commit()
db.close()

print(f"faculty scanned: {total_faculty}, tag-additions made: {total_additions}")
print()
for p in preview:
    print(p)
print()
print("APPLIED" if APPLY else "DRY RUN")
