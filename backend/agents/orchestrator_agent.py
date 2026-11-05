import time
from collections import defaultdict
from typing import TypedDict, Optional

from langgraph.graph import StateGraph, START, END

from core.cnp_scheduler import run_cnp
from core.llm import call_llm_json, LLMError
from agents.reflection_agent import ReflectionAgent


class _InsightState(TypedDict):
    brief: Optional[dict]
    reflection: Optional[dict]


class OrchestratorAgent:
    """Runs the schedule, and generates the pre-run Brief and post-run Reflection."""

    def __init__(self):
        self.reflection_agent = ReflectionAgent()

    def _build_brief(self, subjects, faculty_by_dept, rooms_by_dept, blocks, curricula, semester):
        faculty_counts = {d: len(f) for d, f in faculty_by_dept.items()}
        room_counts = {d: len(r) for d, r in rooms_by_dept.items()}
        block_counts = defaultdict(int)
        for b in blocks:
            block_counts[b.dept_code] += 1

        stats = (
            f"Semester: {semester}\n"
            f"Total subjects: {len(subjects)}\n"
            f"Total blocks: {len(blocks)}, per dept: {dict(block_counts)}\n"
            f"Faculty per dept: {faculty_counts}\n"
            f"Rooms per dept: {room_counts}\n"
        )

        system_prompt = (
            "You are the Orchestrator Agent for a university scheduling system. Before the run "
            "starts, review the department data and produce a short Scheduling Brief: call out "
            "likely bottlenecks (departments with far more subjects/blocks than faculty or rooms) "
            "and any obvious risk to completing the run. Be concise. "
            'Return JSON: {"brief": str, "bottlenecks": [str, ...]}'
        )

        try:
            result = call_llm_json(system_prompt, stats)
            result.setdefault("source", "llm")
            return result
        except LLMError:
            bottlenecks = []
            for d, count in block_counts.items():
                if faculty_counts.get(d, 0) < count:
                    bottlenecks.append(f"{d}: fewer faculty ({faculty_counts.get(d,0)}) than blocks ({count})")
                if room_counts.get(d, 0) < count:
                    bottlenecks.append(f"{d}: fewer rooms ({room_counts.get(d,0)}) than blocks ({count})")
            return {"brief": f"[fallback] {stats}", "bottlenecks": bottlenecks, "source": "fallback"}

    def run(self, subjects, faculty, rooms, blocks, curricula, semester):
        """Runs the CNP scheduler and returns immediately; call generate_insights() separately for the LLM parts."""
        start = time.time()
        print("🧠 Orchestrator: Starting scheduling run")

        result, trace, conflicts, metrics = run_cnp(
            subjects, faculty, rooms, blocks, curricula, semester
        )

        metrics = dict(metrics)
        metrics["orchestrator_runtime_seconds"] = round(time.time() - start, 4)

        print("🧠 Orchestrator: Scheduling complete")

        return result, trace, conflicts, metrics

    def generate_insights(self, subjects, faculty, rooms, blocks, curricula, semester,
                           result, conflicts, metrics):
        """Runs the Brief and Reflection LLM calls as a 2-node LangGraph. Meant to run as a background task."""
        def brief_node(state):
            return {"brief": self._build_brief(subjects, faculty, rooms, blocks, curricula, semester)}

        def reflection_node(state):
            return {"reflection": self.reflection_agent.review(result, conflicts, metrics, faculty)}

        graph = StateGraph(_InsightState)
        graph.add_node("brief", brief_node)
        graph.add_node("reflection", reflection_node)
        graph.add_edge(START, "brief")
        graph.add_edge("brief", "reflection")
        graph.add_edge("reflection", END)

        final_state = graph.compile().invoke({"brief": None, "reflection": None})

        # resolutions are generated on demand per conflict, not here (see dept_router.py's resolve_ai)
        return {"brief": final_state["brief"], "resolutions": [], "reflection": final_state["reflection"]}