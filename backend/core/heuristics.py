from dataclasses import dataclass

@dataclass
class TimeRange:
    start: str
    end: str
    day: str


# Expands a compound day code (MW/TTH) to its real weekdays.
COMPOUND_DAYS = {"MW": ["M", "W"], "TTH": ["T", "TH"], "F": ["F"], "SAT": ["SAT"], "SUN": ["SUN"]}

# Gaps up to this many minutes count as a normal break.
GAP_GRACE_MINUTES = 30

# Gaps this long or longer get a heavy extra penalty.
GAP_SEVERE_MINUTES = 180
GAP_SEVERE_PENALTY = 500


def _to_minutes(t):
    h, m = map(int, t.split(":"))
    return h * 60 + m


def _gap_penalty(time, block_assignments):
    """Penalty for idle time between this slot and the block's nearest same-day class."""
    if not block_assignments:
        return 0

    cand_days = set(COMPOUND_DAYS.get(time.day, [time.day]))
    cand_start, cand_end = _to_minutes(time.start), _to_minutes(time.end)

    min_gap = None
    for a in block_assignments:
        a_days = set(COMPOUND_DAYS.get(a.time.day, [a.time.day]))
        if not cand_days & a_days:
            continue  # different day

        a_start, a_end = _to_minutes(a.time.start), _to_minutes(a.time.end)
        if a_end <= cand_start:
            gap = cand_start - a_end
        elif cand_end <= a_start:
            gap = a_start - cand_end
        else:
            continue  # overlapping

        if min_gap is None or gap < min_gap:
            min_gap = gap

    if min_gap is None or min_gap <= GAP_GRACE_MINUTES:
        return 0

    penalty = round((min_gap - GAP_GRACE_MINUTES) / 30) * 2
    if min_gap >= GAP_SEVERE_MINUTES:
        penalty += GAP_SEVERE_PENALTY
    return penalty


def score_slot(subject, room, time, block_assignments=None):

    score = 0

    hour = int(time.start.split(":")[0])

    # early morning penalty
    if hour < 7:
        score += 3

    # evening penalty
    if hour >= 18:
        score += 5

    # lunch penalty
    if time.start == "12:00":
        score += 4

    # long idle gap penalty — keeps a block's day compact
    score += _gap_penalty(time, block_assignments or [])

    return score
