import time
from services.llm_service import classify_subject
from services.metrics import SYSTEM_METRICS

# -------------------------
# NORMALIZE
# -------------------------
def normalize(text: str) -> str:
    return text.strip().lower() if text else ""


# -------------------------
# ENRICH ONE SUBJECT
# -------------------------
def enrich_subject(subject):

    SYSTEM_METRICS["llm_calls"] += 1

    llm = classify_subject(subject.name)

    subject.specializations = [
        normalize(s) for s in llm.get("specializations", [])
    ]

    subject.room_tags = [
        normalize(t) for t in llm.get("room_tags", [])
    ]

    subject.subject_type = llm.get("subject_type", "lecture")

    return subject


# -------------------------
# ENRICH ALL SUBJECTS
# -------------------------
def enrich_all_subjects(subjects):

    SYSTEM_METRICS["llm_start"] = SYSTEM_METRICS["llm_start"] or time.time()

    result = [enrich_subject(s) for s in subjects]

    SYSTEM_METRICS["llm_end"] = time.time()

    return result


# -------------------------
# ✅ ADD THIS (FIX YOUR ERROR)
# -------------------------
def get_enrichment_stats():

    llm_time = None

    if SYSTEM_METRICS["llm_start"] and SYSTEM_METRICS["llm_end"]:
        llm_time = SYSTEM_METRICS["llm_end"] - SYSTEM_METRICS["llm_start"]

    return {
        "llm_calls": SYSTEM_METRICS["llm_calls"],
        "llm_runtime_seconds": llm_time
    }