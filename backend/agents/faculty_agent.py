from services.metrics import SYSTEM_METRICS


def _deterministic_utility(faculty_set, subject_set, faculty):
    overlap = len(faculty_set & subject_set)
    load_ratio = faculty.current_load / faculty.max_load if faculty.max_load else 1
    # Full linear load penalty (not a soft nudge): as a faculty member's
    # in-run load climbs toward their cap, their competitiveness for new
    # subjects drops toward zero, so a less-loaded, similarly-qualified
    # colleague naturally outbids them instead of one person filling up
    # completely before anyone else gets a subject.
    return round(overlap * 20 * (1 - load_ratio), 2)


def bid(faculty, subject):
    """
    Deterministic on purpose, never LLM-backed — a full schedule run can
    call this thousands of times (once per candidate faculty per subject),
    and even a fast hosted LLM at a few seconds per call would turn that
    into a run lasting hours. The formula below was tuned and verified
    (even load distribution across equally-qualified faculty, nobody
    exceeding max_load) without needing per-bid model judgment; AI
    involvement in this app is reserved for conflict resolution, generated
    on demand per conflict instead of per bid.
    """
    SYSTEM_METRICS["bids"] += 1

    is_assigned = subject.code in (faculty.assigned_subjects or [])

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
        # Secretary explicitly assigned this faculty to this subject --
        # outrank every other bidder (normal utility stays well under 100)
        # while leaving the actual hard constraints (availability,
        # double-booking, max_load -- enforced separately in core/csp.py)
        # to decide whether they can actually take it.
        utility += 10000
        rationale = f"secretary-assigned to {subject.code}; " + rationale

    return {
        "faculty": faculty,
        "utility": utility,
        "rationale": rationale
    }