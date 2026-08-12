# """
# curriculum_parser.py
# --------------------
# Parse university curriculum PDFs and append data to two Excel sheets:
#   subjects.xlsx  – subject list (Group 1)
#   schedule.xlsx  – year/semester schedule (Group 2)

# Usage:
#   python curriculum_parser.py file1.pdf [file2.pdf ...]
# """

# import re, os, sys
# from pathlib import Path
# import pdfplumber
# import pandas as pd
# from openpyxl import load_workbook, Workbook
# from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
# from openpyxl.utils import get_column_letter
# from collections import Counter

# # ── Output paths ───────────────────────────────────────────────────────────
# SUBJECTS_FILE = "subjects.xlsx"
# SCHEDULE_FILE = "schedule.xlsx"

# # ── Semester label → integer ───────────────────────────────────────────────
# YEAR_MAP = {"first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5}
# SEM_MAP  = {"first": 1, "second": 2, "summer": 3}

# # ── Subject-code regex: starts with ≥2 uppercase letters then digits/letters ─
# CODE_RE = re.compile(r"^([A-Z]{2,}\d+[A-Z0-9-]*)\b")
# # Units at end of line: 3.00 or (3.00) or (2.00)
# UNIT_RE = re.compile(r"(\d+\.\d+)")
# # Semester header — supports up to Fifth Year
# SEMHDR_RE = re.compile(
#     r"(first|second|third|fourth|fifth)\s+year\s+(first|second|summer)\s*(semester)?",
#     re.I
# )

# # ── Universal GE / non-major prefixes (apply to ALL departments) ───────────
# GE_PREFIXES = {
#     "PE",
#     "NSTP", "NROTC",
#     "EU",
#     "ENG", "FILI", "COM", "EOP", "FLR",
#     "SOC", "HUM", "SCIE", "AW", "RZ", "MAMW",
#     "CSTECHNO", "TECHNO",
#     "CSPRAC", "PRAC",
#     "IT",
# }

# def guess_priority(code: str) -> str:
#     for p in GE_PREFIXES:
#         if code.startswith(p):
#             return "GE"
#     return "Major"


# # ── PDF parsing ────────────────────────────────────────────────────────────

# def _words_to_lines(words, tol=3):
#     """Group words with similar 'top' coordinate into lines, sorted left-to-right."""
#     if not words:
#         return []
#     lines = []
#     cur_top  = words[0]["top"]
#     cur_line = []
#     for w in words:
#         if abs(w["top"] - cur_top) <= tol:
#             cur_line.append(w)
#         else:
#             lines.append(sorted(cur_line, key=lambda x: x["x0"]))
#             cur_line = [w]
#             cur_top  = w["top"]
#     if cur_line:
#         lines.append(sorted(cur_line, key=lambda x: x["x0"]))
#     return lines


# def _line_text(line_words):
#     return " ".join(w["text"] for w in line_words)


# def _extract_column_lines(page, x0, x1, y0=110):
#     """Return reconstructed text lines from a vertical slice of a page."""
#     words = [w for w in page.extract_words()
#              if w["x0"] >= x0 and w["x1"] <= x1 + 5 and w["top"] >= y0]
#     words.sort(key=lambda w: (round(w["top"] / 5) * 5, w["x0"]))
#     return [_line_text(ln) for ln in _words_to_lines(words)]

# def parse_pdf(pdf_path: str):
#     program_name = ""
#     specialization = ""
#     slug = ""

#     current_year = None
#     current_sem  = None
#     subjects     = []
#     schedule     = {}

#     seen_codes_per_sem = {}

#     with pdfplumber.open(pdf_path) as pdf:
#         for page in pdf.pages:
#             header_words = [w for w in page.extract_words() if w["top"] < 110]
#             header_text  = " ".join(w["text"] for w in sorted(header_words, key=lambda w: (w["top"], w["x0"])))
#             if not program_name:
#                 m = re.search(r"Bachelor of Science in (.+?)(?:Major|A\.Y\.|$)", header_text)
#                 if m:
#                     program_name = "Bachelor of Science in " + m.group(1).strip()
#             if not specialization:
#                 m = re.search(r"Major in (.+?)(?:A\.Y\.|$)", header_text)
#                 if m:
#                     specialization = m.group(1).strip()

#             mid = page.width / 2
#             left_lines  = _extract_column_lines(page, 0,   mid)
#             right_lines = _extract_column_lines(page, mid, page.width)
#             all_lines   = left_lines + right_lines

#             for i, raw in enumerate(all_lines):
#                 line = raw.strip()
#                 if line.startswith("Page "):
#                     continue

#                 mh = SEMHDR_RE.search(line)
#                 if mh:
#                     current_year = YEAR_MAP.get(mh.group(1).lower())
#                     current_sem  = SEM_MAP.get(mh.group(2).lower())
#                     continue

#                 mc = CODE_RE.match(line)
#                 if mc and current_year is not None:
#                     code = mc.group(1)

#                     # Collect all decimal numbers found in this line
#                     unit_matches = re.findall(r"\d+\.\d+", line)

#                     # Peek at next line if no unit found
#                     if not unit_matches and i + 1 < len(all_lines):
#                         next_line = all_lines[i + 1].strip()
#                         unit_matches = re.findall(r"\d+\.\d+", next_line)

#                     if not unit_matches:
#                         continue

#                     # Pick the first plausible unit value (must be between 1 and 9)
#                     units_raw = None
#                     for u in unit_matches:
#                         val = float(u)
#                         if 1.0 <= val <= 9.0:
#                             units_raw = u
#                             units = int(val) if val == int(val) else val
#                             break

#                     if units_raw is None:
#                         continue

#                     # Clean name: strip code, then remove any trailing digits/decimals/junk
#                     name = line[len(code):]
#                     # Remove the unit number and everything after it
#                     name = re.sub(r"\d+\.\d+.*$", "", name)
#                     # Remove stray digits that bled in from line wrapping (e.g. "Moveme2n" → "Movemen")
#                     name = re.sub(r"(?<=[a-zA-Z])\d+(?=[a-zA-Z])", "", name)
#                     # Remove trailing standalone digits
#                     name = re.sub(r"\s*\d+\s*$", "", name)
#                     # Remove dangling open parens or spaces
#                     name = re.sub(r"\s*\(?\s*$", "", name)
#                     name = name.strip()

#                     key = (current_year, current_sem)
#                     seen_codes_per_sem.setdefault(key, set())

#                     if code not in seen_codes_per_sem[key]:
#                         seen_codes_per_sem[key].add(code)
#                         subjects.append({
#                             "code": code,
#                             "name": name,
#                             "specializations": slug,
#                             "room_tags": None,
#                             "units": units,
#                             "priority": guess_priority(code),
#                             "allow_cross-dept": None,
#                             "subject_type": None,
#                             "_year": current_year,
#                             "_sem":  current_sem,
#                         })
#                         schedule.setdefault(key, [])
#                         schedule[key].append(code)

#     code_counts = Counter(s["code"] for s in subjects)

#     for s in subjects:
#         if any(s["code"].startswith(p) for p in GE_PREFIXES):
#             s["priority"] = "GE"
#         elif code_counts[s["code"]] > 1:
#             s["priority"] = "Elective"
#         else:
#             s["priority"] = "Major"

#     slug = _make_slug(program_name, specialization)
#     for s in subjects:
#         s["specializations"] = slug

#     return slug, subjects, schedule


# def _make_slug(program: str, spec: str) -> str:
#     p = program.lower()

#     KNOWN = {
#         "information technology": "bsit",
#         "computer science":       "bscs",
#         "architecture":           "bsarch",
#         "civil engineering":      "bsce",
#         "electrical engineering": "bsee",
#         "mechanical engineering": "bsme",
#         "nursing":                "bsn",
#         "education":              "bsed",
#         "accountancy":            "bsa",
#         "business administration":"bsba",
#         "psychology":             "bspsy",
#         "hotel and restaurant management": "bshrm",
#         "tourism management":     "bstm",
#         "criminology":            "bscrim",
#     }
#     base = ""
#     for key, short in KNOWN.items():
#         if key in p:
#             base = short
#             break
#     if not base:
#         stripped = re.sub(r"bachelor\s+of\s+science\s+in\s*", "", p)
#         words = re.findall(r"[a-z]+", stripped)
#         stop  = {"of", "in", "the", "and", "for", "a"}
#         base  = "bs" + "".join(w[0] for w in words if w not in stop)

#     spec_clean = spec.strip().lower()
#     meaningless = {"n/a", "na", "none", "n.a.", "-", "", "n/a."}
#     if spec_clean in meaningless:
#         return base

#     spec_words = re.findall(r"[a-z]+", spec_clean)
#     stop_spec  = {"major", "in", "specialization", "track", "of", "and",
#                   "the", "for", "a", "with"}
#     track = [w for w in spec_words if w not in stop_spec]
#     if not track:
#         return base

#     suffix = "-".join(w[:4] for w in track[:2])
#     return f"{base}-{suffix}"


# # ── Excel styling ──────────────────────────────────────────────────────────

# HEADER_FILL = PatternFill("solid", start_color="4472C4", end_color="4472C4")
# HEADER_FONT = Font(bold=True, color="FFFFFF", name="Arial", size=10)
# ALT_FILL    = PatternFill("solid", start_color="DCE6F1", end_color="DCE6F1")
# BODY_FONT   = Font(name="Arial", size=10)
# CENTER      = Alignment(horizontal="center", vertical="center", wrap_text=True)
# LEFT        = Alignment(horizontal="left",   vertical="center", wrap_text=True)
# THIN        = Side(style="thin", color="BFBFBF")
# BORDER      = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

# SUBJ_COLS  = ["code","name","specializations","room_tags","units","priority","allow_cross-dept","subject_type"]
# SCHED_COLS = ["curriculum_code","dept_code","year_level","semester","subject_code"]


# def _apply_header(ws, n):
#     for c in range(1, n+1):
#         cell = ws.cell(row=1, column=c)
#         cell.fill      = HEADER_FILL
#         cell.font      = HEADER_FONT
#         cell.alignment = CENTER
#         cell.border    = BORDER
#     ws.row_dimensions[1].height = 18


# def _apply_body_row(ws, row, n, alt=False):
#     fill = ALT_FILL if alt else None
#     for c in range(1, n+1):
#         cell = ws.cell(row=row, column=c)
#         cell.font   = BODY_FONT
#         cell.border = BORDER
#         cell.alignment = LEFT if c == 2 else CENTER
#         if fill:
#             cell.fill = fill


# def _ensure_wb(path, headers):
#     if os.path.exists(path):
#         wb = load_workbook(path)
#         ws = wb.active
#     else:
#         wb = Workbook()
#         ws = wb.active
#         ws.append(headers)
#         _apply_header(ws, len(headers))
#     return wb, ws


# # ── Writers ────────────────────────────────────────────────────────────────

# def write_subjects(subjects: list, path: str):
#     wb, ws = _ensure_wb(path, SUBJ_COLS)
#     start = ws.max_row + 1
#     for i, s in enumerate(subjects):
#         row = [s["code"], s["name"], s["specializations"], s["room_tags"],
#                s["units"], s["priority"], s["allow_cross-dept"], s["subject_type"]]
#         ws.append(row)
#         _apply_body_row(ws, start + i, len(SUBJ_COLS), alt=(i % 2 == 1))

#     widths = [12, 48, 16, 12, 7, 10, 18, 14]
#     for i, w in enumerate(widths, 1):
#         ws.column_dimensions[get_column_letter(i)].width = w
#     wb.save(path)


# def write_schedule(slug: str, schedule: dict, path: str):
#     wb, ws = _ensure_wb(path, SCHED_COLS)

#     dept   = re.match(r"[a-z]+", slug).group()
#     prefix = dept

#     existing_vals = [ws.cell(row=r, column=1).value for r in range(2, ws.max_row + 1)]
#     nums = []
#     for v in existing_vals:
#         if v and isinstance(v, str) and v.startswith(prefix):
#             n = re.search(r"\d+$", v)
#             if n:
#                 nums.append(int(n.group()))
#     next_num = max(nums, default=0) + 1

#     start = ws.max_row + 1
#     for idx, (year, sem) in enumerate(sorted(schedule.keys())):
#         codes = schedule[(year, sem)]
#         cur_code = f"{prefix}{str(next_num).zfill(2)}"
#         next_num += 1
#         subject_str = "| ".join(codes) + "|"
#         ws.append([cur_code, dept, year, sem, subject_str])
#         _apply_body_row(ws, start + idx, len(SCHED_COLS), alt=(idx % 2 == 1))

#     widths = [16, 12, 12, 12, 90]
#     for i, w in enumerate(widths, 1):
#         ws.column_dimensions[get_column_letter(i)].width = w
#     wb.save(path)


# # ── Main ───────────────────────────────────────────────────────────────────

# def process(pdf_path: str):
#     print(f"\n📄  {pdf_path}")
#     slug, subjects, schedule = parse_pdf(pdf_path)
#     print(f"    Slug     : {slug}")
#     print(f"    Subjects : {len(subjects)}")
#     print(f"    Semesters: {len(schedule)}")

#     write_subjects(subjects, SUBJECTS_FILE)
#     print(f"    ✅ → {SUBJECTS_FILE}")

#     write_schedule(slug, schedule, SCHEDULE_FILE)
#     print(f"    ✅ → {SCHEDULE_FILE}")


# if __name__ == "__main__":
#     if len(sys.argv) < 2:
#         print("Usage: python curriculum_parser.py file1.pdf [file2.pdf ...]")
#         sys.exit(1)

#     for arg in sys.argv[1:]:
#         if not os.path.isfile(arg):
#             print(f"❌ Not found: {arg}")
#         elif not arg.lower().endswith(".pdf"):
#             print(f"⚠️  Skipping non-PDF: {arg}")
#         else:
#             process(arg)

#     print(f"\n✅ Done → {SUBJECTS_FILE}  |  {SCHEDULE_FILE}")