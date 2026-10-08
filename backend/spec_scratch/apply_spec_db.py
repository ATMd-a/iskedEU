import sys
sys.path.insert(0, '/app/spec_scratch')
from spec_additions_10 import ADDITIONS
from keyword_fallback import keyword_tags

LAST_RESORT = ["professional_development", "critical_thinking", "analytical_skills"]


def final_tags(existing, name, key):
    combined = list(existing)
    for t in ADDITIONS.get(key, []):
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


from database import SessionLocal
from models_db import Program
from sqlalchemy.orm.attributes import flag_modified

db = SessionLocal()
total_rows = 0
total_changed = 0
for prog in db.query(Program).all():
    subjects = list(prog.subjects or [])
    changed = False
    for s in subjects:
        pri = str(s.get("priority") or "").strip().lower()
        if pri == "ge":
            continue
        total_rows += 1
        existing = [x.strip() for x in str(s.get("specializations") or "").split(",") if x.strip()] \
            if isinstance(s.get("specializations"), str) else list(s.get("specializations") or [])
        if len(existing) >= 4:
            continue
        key = (str(s.get("code") or "").strip(), str(s.get("name") or "").strip())
        new_tags = final_tags(existing, str(s.get("name") or ""), key)
        if new_tags != existing:
            s["specializations"] = new_tags
            changed = True
            total_changed += 1
    if changed:
        prog.subjects = subjects
        flag_modified(prog, "subjects")

db.commit()
db.close()
print(f"total major subject rows: {total_rows}")
print(f"rows updated: {total_changed}")
