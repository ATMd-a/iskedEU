from dataclasses import dataclass

@dataclass
class TimeRange:
    start: str
    end: str
    day: str


# A slot's day code is a fixed meeting pattern (MW/TTH always meet both
# constituent days); gap-checking needs the real weekday(s) it occupies,
# mirroring the same expansion csp.py's availability check already uses.
COMPOUND_DAYS = {"MW": ["M", "W"], "TTH": ["T", "TH"], "F": ["F"], "SAT": ["SAT"], "SUN": ["SUN"]}

# A gap this short or shorter (minutes) counts as a normal break, not idle
# dead time worth steering away from.
GAP_GRACE_MINUTES = 30

# A gap this long or longer (3 hours) is a real vacant stretch in a block's
# day, not just an inconvenient wait between classes -- penalized far more
# heavily than the linear scale below so the scheduler goes well out of its
# way to avoid it, same soft-preference/heavy-penalty pattern as the
# GE/Major day-cluster and faculty day-span rules.
GAP_SEVERE_MINUTES = 180
GAP_SEVERE_PENALTY = 500


def _to_minutes(t):
    h, m = map(int, t.split(":"))
    return h * 60 + m


def _gap_penalty(time, block_assignments):
    """
    How much idle dead time this candidate slot would leave between it and
    the block's nearest already-assigned class on the same real weekday.
    0 if there's no class yet that day, or the gap is within the grace
    window; escalates steadily beyond that so a multi-hour vacant gap
    heavily outweighs the minor time-of-day penalties below.
    """
    if not block_assignments:
        return 0

    cand_days = set(COMPOUND_DAYS.get(time.day, [time.day]))
    cand_start, cand_end = _to_minutes(time.start), _to_minutes(time.end)

    min_gap = None
    for a in block_assignments:
        a_days = set(COMPOUND_DAYS.get(a.time.day, [a.time.day]))
        if not cand_days & a_days:
            continue  # different day — not relevant to same-day compactness

        a_start, a_end = _to_minutes(a.time.start), _to_minutes(a.time.end)
        if a_end <= cand_start:
            gap = cand_start - a_end
        elif cand_end <= a_start:
            gap = a_start - cand_end
        else:
            continue  # overlapping — CSP already prevents this, ignore defensively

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
