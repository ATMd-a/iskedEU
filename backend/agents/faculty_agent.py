from services.metrics import SYSTEM_METRICS


def _deterministic_utility(faculty_set, subject_set, faculty):
    overlap = len(faculty_set & subject_set)
    load_ratio = faculty.current_load / faculty.max_load if faculty.max_load else 1
    # scales utility down as load approaches max_load
    return round(overlap * 20 * (1 - load_ratio), 2)


def bid(faculty, subject):
    """Scores how well this faculty fits this subject. Deterministic, not LLM-backed."""
    SYSTEM_METRICS["bids"] += 1

    is_assigned = subject.code.strip().upper() in {c.strip().upper() for c in (faculty.assigned_subjects or [])}

    faculty_set = set(x.strip().lower() for x in faculty.specialization)
    subject_set = set(x.strip().lower() for x in subject.specializations)
    overlap = faculty_set & subject_set

    if not is_assigned:
        if not faculty_set or not subject_set:
            return None
        if not overlap:
            return None  # hard eligibility gate

    utility = _deterministic_utility(faculty_set, subject_set, faculty)
    rationale = f"{len(overlap)} matching specialization(s), load {faculty.current_load}/{faculty.max_load}"

    if is_assigned:
        # secretary-assigned bids always outrank normal utility scores
        utility += 10000
        rationale = f"secretary-assigned to {subject.code}; " + rationale

    return {
        "faculty": faculty,
        "utility": utility,
        "rationale": rationale
    }