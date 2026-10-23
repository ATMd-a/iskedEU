"""
Faculty availability/load used to be forced by employment `type` (Full-time
pinned to a fixed whole-day schedule and a 24-unit cap, Part-time pinned to
a fixed until-5pm schedule and a 14-unit cap, regardless of what was
entered). That policy has been removed — every type now keeps whatever
availability/units the secretary sets manually, same as Contractual always
did. normalize_type() is still called everywhere a Faculty record is
constructed or edited so the type label itself stays consistent.

What's left is a minimum, not a fixed value: Full-time must carry at least
18 units and Part-time at least 12 — a real employment-status floor, not a
scheduling convenience — enforced wherever a Faculty record is written
(manual create/edit, Excel upload). Every other type just needs >0.
"""

DAYS = ["M", "T", "W", "TH", "F"]

MIN_LOAD = {
    "Full-time": 18,
    "Part-time": 12,
}


def normalize_type(raw):
    t = (raw or "").strip().lower().replace("-", "").replace(" ", "")
    if t in ("fulltime", "permanent"):
        return "Full-time"
    if t == "parttime":
        return "Part-time"
    return raw.strip() if (raw or "").strip() else "Contractual"


def min_load_for(norm_type):
    """The lowest units a faculty of this (already-normalized) type may be
    saved with — 18 for Full-time, 12 for Part-time, 1 (i.e. >0) otherwise."""
    return MIN_LOAD.get(norm_type, 1)


def apply_type_rules(raw_type, requested_max_load, requested_availability):
    """
    Returns (normalized_type, max_load, availability). max_load and
    availability are no longer type-driven — every type keeps exactly what
    was requested; only the type label gets normalized. Callers still need
    to enforce min_load_for() themselves (this function doesn't reject
    anything, it only normalizes the type label).
    """
    return normalize_type(raw_type), requested_max_load, requested_availability
