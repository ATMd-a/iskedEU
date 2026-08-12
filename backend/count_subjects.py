# import sys
# import re
# import camelot

# # ── Patterns ─────────────────────────────────────────────
# CODE_RE = re.compile(r"^[A-Z]{2,}\d+[A-Z0-9-]*")
# UNIT_RE = re.compile(r"\d+\.\d{2}$")


# # ── Clean row ────────────────────────────────────────────
# def clean_row(row):
#     if row is None:
#         return None

#     parts = []
#     for c in row:
#         if c is None:
#             continue
#         c = str(c).strip()
#         if c:
#             parts.append(c)

#     return " ".join(parts).strip() if parts else None


# # ── Subject validation ────────────────────────────────────
# def is_subject(line):
#     if not line:
#         return False

#     line = re.sub(r"\s+", " ", line).strip()

#     if "Code Description" in line:
#         return False
#     if "Page" in line:
#         return False
#     if "First Year" in line or "Second Year" in line or "Third Year" in line:
#         return False

#     if not CODE_RE.match(line):
#         return False

#     if not UNIT_RE.search(line):
#         return False

#     return True


# # ── Main ─────────────────────────────────────────────────
# def count_subjects(pdf_path):

#     subjects = []

#     tables = camelot.read_pdf(
#         pdf_path,
#         pages="all",
#         flavor="stream",
#         split_text=True
#     )

#     for table in tables:
#         df = table.df

#         for _, row in df.iterrows():
#             line = clean_row(row.values)

#             if is_subject(line):
#                 subjects.append(line)

#     # ── Deduplicate ─────────────────────────────────────
#     seen = set()
#     unique = []

#     for s in subjects:
#         m = CODE_RE.match(s)
#         if not m:
#             continue

#         code = m.group(0)

#         if code not in seen:
#             seen.add(code)
#             unique.append(s)

#     # ── Output ─────────────────────────────────────────
#     print("\n===== SUBJECT COUNT =====")
#     print(f"Raw detected: {len(subjects)}")
#     print(f"Unique subjects: {len(unique)}\n")

#     for i, s in enumerate(unique, 1):
#         print(f"{i:03d}. {s}")


# # ── Entry ───────────────────────────────────────────────
# if __name__ == "__main__":
#     if len(sys.argv) < 2:
#         print("Usage: python count_subjects.py file.pdf")
#         sys.exit(1)

#     count_subjects(sys.argv[1])