from agents.faculty_agent import bid
from core.csp import CSP
from core.models import Assignment
from backend.data.loader import faculty, subjects, rooms, timerange

def schedule():

    assignments = []  # FIXED

    for subject in subjects:

        bids = []
        for f in faculty:
            b = bid(f, subject)
            if b:
                bids.append(b)

        if not bids:
            print("No bids for", subject.code)
            continue

        bids.sort(key=lambda x: x["utility"], reverse=True)

        assigned = False

        for b in bids:
            for room in rooms:
                for time in timerange:

                    candidate = Assignment(
                        faculty=b["faculty"],
                        subject=subject,
                        room=room,
                        time=time
                    )

                    valid, reason = CSP.validate(candidate, assignments)

                    if valid:
                        assignments.append(candidate)
                        b["faculty"].current_load += subject.units
                        print(f"Assigned {subject.code} → {b['faculty'].name}")
                        assigned = True
                        break

                if assigned:
                    break
            if assigned:
                break

        if not assigned:
            print(f"FAILED: {subject.code}")

    return assignments