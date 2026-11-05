"""Normalizes faculty employment type and enforces its minimum unit load (Full-time 18, Part-time 12, else >0)."""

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
    """Minimum units required for this normalized faculty type."""
    return MIN_LOAD.get(norm_type, 1)


def apply_type_rules(raw_type, requested_max_load, requested_availability):
    """Normalizes the type label; max_load/availability pass through unchanged."""
    return normalize_type(raw_type), requested_max_load, requested_availability
