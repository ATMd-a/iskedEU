import time
from collections import defaultdict

from core.cnp_scheduler import run_cnp
from core.llm import call_llm_json, LLMError
from agents.conflict_resolution_agent import ConflictResolutionAgent
from agents.reflection_agent import ReflectionAgent


class OrchestratorAgent:
    """
    LLM-powered supervisor. Reads all department data pre-run, produces the
    Scheduling Brief with bottleneck analysis, delegates section sequencing
    to run_cnp's priority sort, routes failed sections to the Conflict
    Resolution Agent, and triggers the Reflection Agent post-run.
    """

    def __init__(self):
        self.conflict_agent = ConflictResolutionAgent()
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
            return call_llm_json(system_prompt, stats)
        except LLMError:
            bottlenecks = []
            for d, count in block_counts.items():
                if faculty_counts.get(d, 0) < count:
                    bottlenecks.append(f"{d}: fewer faculty ({faculty_counts.get(d,0)}) than blocks ({count})")
                if room_counts.get(d, 0) < count:
                    bottlenecks.append(f"{d}: fewer rooms ({room_counts.get(d,0)}) than blocks ({count})")
            return {"brief": f"[fallback] {stats}", "bottlenecks": bottlenecks}

    def run(self, subjects, faculty, rooms, blocks, curricula, semester):
        start = time.time()
        print("🧠 Orchestrator: Starting scheduling run")

        brief = self._build_brief(subjects, faculty, rooms, blocks, curricula, semester)

        result, trace, conflicts, metrics = run_cnp(
            subjects, faculty, rooms, blocks, curricula, semester
        )

        subject_map = {s.code: s for s in subjects}
        block_map = {b.block_code: b for b in blocks}

        resolutions = []
        for c in conflicts:
            resolution = self.conflict_agent.resolve(
                c,
                subject=subject_map.get(c.get("subject")),
                block=block_map.get(c.get("block")),
                faculty_by_dept=faculty,
                rooms_by_dept=rooms
            )
            resolutions.append(resolution)

        reflection = self.reflection_agent.review(result, conflicts, metrics)

        metrics = dict(metrics)
        metrics["orchestrator_runtime_seconds"] = round(time.time() - start, 4)

        print("🧠 Orchestrator: Scheduling complete")

        return result, trace, conflicts, metrics, {
            "brief": brief,
            "resolutions": resolutions,
            "reflection": reflection
        }