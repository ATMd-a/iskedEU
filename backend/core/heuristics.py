from dataclasses import dataclass

@dataclass
class TimeRange:
    start: str
    end: str
    day: str


def score_slot(subject, room, time):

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

    return score