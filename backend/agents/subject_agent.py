from services.metrics import SYSTEM_METRICS


class SubjectAgent:

    def announce(self, subject):
        return {
            "code": subject.code,
            "specialization": subject.specializations,
            "units": subject.units
        }

    def select_winner(self, bids, subject=None):
        """Picks the highest-utility bid."""
        if not bids:
            return None
        bids.sort(key=lambda x: x["utility"], reverse=True)
        bids[0]["selection_rationale"] = "highest utility score"
        return bids[0]
