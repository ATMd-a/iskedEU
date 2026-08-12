from services.metrics import SYSTEM_METRICS
from core.llm import call_llm_json, LLMError


class SubjectAgent:

    def announce(self, subject):
        return {
            "code": subject.code,
            "specialization": subject.specializations,
            "units": subject.units
        }

    def select_winner(self, bids, subject=None):
        if not bids:
            return None

        # single bid — no need to burn a call
        if len(bids) == 1 or subject is None:
            bids.sort(key=lambda x: x["utility"], reverse=True)
            return bids[0]

        system_prompt = (
            "You are the Subject Agent in a Contract Net Protocol scheduling system, evaluating "
            "faculty bids for a subject. Pick the single best bid considering utility score, "
            "the faculty's rationale, and workload balance (prefer not overloading one faculty "
            "member if scores are close). "
            'Return JSON: {"winner_index": <int, 0-based index into the bids list>, "rationale": "<string, max 30 words>"}'
        )
        bid_lines = "\n".join(
            f"{i}. faculty={b['faculty'].name} ({b['faculty'].faculty_code}), "
            f"utility={b['utility']}, load={b['faculty'].current_load}/{b['faculty'].max_load}, "
            f"rationale=\"{b.get('rationale', '')}\""
            for i, b in enumerate(bids)
        )
        user_prompt = f"Subject: {subject.code} - {subject.name} (priority={subject.priority})\nBids:\n{bid_lines}"

        try:
            result = call_llm_json(system_prompt, user_prompt)
            SYSTEM_METRICS["llm_calls"] = SYSTEM_METRICS.get("llm_calls", 0) + 1
            idx = int(result.get("winner_index", 0))
            if 0 <= idx < len(bids):
                winner = bids[idx]
                winner["selection_rationale"] = result.get("rationale", "")
                return winner
        except (LLMError, ValueError, TypeError):
            pass

        # deterministic fallback
        bids.sort(key=lambda x: x["utility"], reverse=True)
        bids[0]["selection_rationale"] = "[fallback] highest utility score"
        return bids[0]