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
    """
    LLM-powered supervisor. Reads all department data pre-run, produces the
    Scheduling Brief with bottleneck analysis, delegates section sequencing
    to run_cnp's priority sort, and triggers the Reflection Agent post-run.
    Conflict resolution suggestions are generated on demand elsewhere (see
    dept_router.py's resolve_ai endpoint), not as part of this run.
    """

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
        """
        Fast path only — runs the actual CNP scheduler and returns
        immediately. The Scheduling Brief and Reflection are both LLM
        calls (each ~100s+ on a local Ollama model) and are NOT generated
        here anymore; call generate_insights() separately for those, ideally
        as a background task, so a slow LLM provider doesn't block the
        request that's waiting on the actual schedule.
        """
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
        """
        The slow, LLM-backed half of a run: the pre-run Scheduling Brief and
        the post-run Reflection, run as a 2-node LangGraph (brief -> reflection).
        Split out from run() so it can be executed after the response for the
        actual schedule has already gone out (see admin_router.py's use of
        BackgroundTasks) instead of making the caller wait through two
        ~100s+ LLM calls before seeing their schedule.
        """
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

        # AI resolution suggestions are NOT generated here. A run can
        # produce hundreds of conflicts, and generating suggestions for
        # every one of them eagerly — one real LLM call each — would turn
        # this into a task lasting tens of minutes to hours. They're
        # generated on demand per conflict instead — see dept_router.py's
        # resolve_ai endpoint (now its own ReAct loop, see
        # agents/conflict_resolution_agent.py).
        return {"brief": final_state["brief"], "resolutions": [], "reflection": final_state["reflection"]}