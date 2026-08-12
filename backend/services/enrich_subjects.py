# from services.llm_service import classify_subject
# import csv, json

# def enrich():
#     output = []

#     with open("data/subjects.csv", newline="") as f:
#         reader = csv.DictReader(f)

#         for row in reader:
#             llm = classify_subject(row["name"])

#             output.append({
#                 "code": row["code"],
#                 "name": row["name"],
#                 "specializations": llm["specializations"],
#                 "room_tags": llm["room_tags"],
#                 "subject_type": llm["subject_type"]
#             })

#     with open("data/subjects_enriched.json", "w") as f:
#         json.dump(output, f, indent=2)