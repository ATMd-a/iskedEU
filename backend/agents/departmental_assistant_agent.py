from core.llm import call_llm_json, LLMError


class DepartmentalAssistantAgent:
    """
    Conversational interface, one instance per college. Answers secretary
    natural language queries, proactively flags curriculum coverage gaps,
    and supports mid-semester changes. Every proposed action must be
    confirmed by the secretary before execution.
    """

    def __init__(self, dept_code):
        self.dept_code = dept_code

    def chat(self, message, context=None):
        """
        context example:
        {
            "recent_conflicts": [...],
            "faculty_summary": [...],
            "curriculum_gaps": [...],
            "schedule_summary": "..."
        }
        """
        context = context or {}

        system_prompt = (
            f"You are the Departmental Assistant for {self.dept_code}. Help the department "
            "secretary with scheduling questions, proactively flag curriculum coverage gaps, and "
            "support decisions during mid-semester changes. You NEVER perform an action yourself — "
            "if the request implies a change (reassign faculty, move a room, edit a block), describe "
            "it as a proposed_action for the secretary to confirm; never claim it's already done. "
            'Return JSON: {"reply": str, "proposed_action": {"type": str, "details": str} or null}'
        )
        user_prompt = f"Context: {context}\n\nSecretary message: {message}"

        try:
            result = call_llm_json(system_prompt, user_prompt, temperature=0.4)
            result.setdefault("proposed_action", None)
            result.setdefault("source", "llm")
            return result
        except LLMError:
            return {
                "reply": (
                    "I'm having trouble reaching the AI service right now. Please try again "
                    "shortly, or check the Conflict Resolution and Audit Trail screens directly."
                ),
                "proposed_action": None,
                "source": "fallback"
            }