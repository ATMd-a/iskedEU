"""
Faculty availability/load is derived from employment `type`, not manually
entered per person — per policy: Full-time faculty are available the whole
day and capped at a fixed unit load; Part-time faculty are available until
5pm and capped at a lower fixed load; every other type (e.g. Contractual)
keeps whatever availability/load the secretary sets manually.

Call apply_type_rules() at every point a Faculty record is constructed or
edited (Excel upload, DB rehydration before a scheduling run, and the
single-faculty edit endpoint) so the rule holds regardless of how the
record got there.
"""

from core.models import TimeRange

FULLTIME_MAX_LOAD = 24
PARTTIME_MAX_LOAD = 14
DAYS = ["M", "T", "W", "TH", "F"]


def normalize_type(raw):
    t = (raw or "").strip().lower().replace("-", "").replace(" ", "")
    if t in ("fulltime", "permanent"):
        return "Full-time"
    if t == "parttime":
        return "Part-time"
    return raw.strip() if (raw or "").strip() else "Contractual"


def apply_type_rules(raw_type, requested_max_load, requested_availability):
    """
    Returns (normalized_type, max_load, availability).
    Full-time/Part-time are fully determined by type — whatever was
    requested for max_load/availability is ignored. Anything else keeps
    the requested values as-is (secretary/Excel controlled).
    """
    norm = normalize_type(raw_type)
    if norm == "Full-time":
        return norm, FULLTIME_MAX_LOAD, [TimeRange(day=d, start="07:30", end="20:30") for d in DAYS]
    if norm == "Part-time":
        return norm, PARTTIME_MAX_LOAD, [TimeRange(day=d, start="07:30", end="17:00") for d in DAYS]
    return norm, requested_max_load, requested_availability
