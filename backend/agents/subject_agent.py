from services.metrics import SYSTEM_METRICS


class SubjectAgent:

    def announce(self, subject):
        return {
            "code": subject.code,
            "specialization": subject.specializations,
            "units": subject.units
        }

    def select_winner(self, bids, subject=None):
        """
        Deterministic on purpose — highest utility wins, same rule
        regardless of bid count. This runs once per subject with 2+
        bidders across a full schedule run (easily hundreds of calls), so
        an LLM judgment call here would add the same hours-long-run problem
        bid() had; the utility formula already bakes in the load-fairness
        preference this used to ask an LLM to apply. See faculty_agent.bid().
        """
        if not bids:
            return None
        bids.sort(key=lambda x: x["utility"], reverse=True)
        bids[0]["selection_rationale"] = "highest utility score"
        return bids[0]
