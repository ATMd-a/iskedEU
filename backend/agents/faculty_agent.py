from services.metrics import SYSTEM_METRICS
from core.llm import call_llm_json, LLMError


def _deterministic_utility(faculty_set, subject_set, faculty):
    overlap = len(faculty_set & subject_set)
    load_ratio = faculty.current_load / faculty.max_load if faculty.max_load else 1
    return round(overlap * 20 * (1 - load_ratio * 0.3), 2)


def bid(faculty, subject):

    SYSTEM_METRICS["bids"] += 1

    faculty_set = set(x.strip().lower() for x in faculty.specialization)
    subject_set = set(x.strip().lower() for x in subject.specializations)

    if not faculty_set or not subject_set:
        return None

    overlap = faculty_set & subject_set
    if not overlap:
        return None  # hard eligibility gate — no LLM call wasted on a non-match

    system_prompt = (
        "You are a Faculty Bidding Agent in a Contract Net Protocol scheduling system. "
        "Given a faculty member's specialization and a subject's requirements, produce a "
        "utility score (integer 0-100) representing how strong a fit this faculty is, and a "
        "short natural language rationale (max 25 words). Consider: depth of specialization "
        "overlap, current teaching load vs max load, and subject priority. "
        'Return JSON: {"utility": <int 0-100>, "rationale": "<string>"}'
    )
    user_prompt = (
        f"Faculty: {faculty.name} ({faculty.faculty_code}), dept={faculty.dept_code}\n"
        f"Faculty specializations: {faculty.specialization}\n"
        f"Current load: {faculty.current_load}/{faculty.max_load}\n"
        f"Subject: {subject.code} - {subject.name}\n"
        f"Subject requires: {subject.specializations}, priority={subject.priority}, units={subject.units}\n"
        f"Matching tags: {list(overlap)}"
    )

    try:
        result = call_llm_json(system_prompt, user_prompt)
        SYSTEM_METRICS["llm_calls"] = SYSTEM_METRICS.get("llm_calls", 0) + 1
        utility = float(result.get("utility", 0))
        rationale = result.get("rationale", "")
    except LLMError:
        # deterministic fallback keeps the scheduler running if both LLMs are down
        utility = _deterministic_utility(faculty_set, subject_set, faculty)
        rationale = f"[fallback] {len(overlap)} matching specialization(s), load {faculty.current_load}/{faculty.max_load}"

    return {
        "faculty": faculty,
        "utility": utility,
        "rationale": rationale
    }