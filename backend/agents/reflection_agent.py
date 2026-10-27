from collections import defaultdict
from core.llm import call_llm_json, LLMError
from core.heuristics import score_slot


class ReflectionAgent:
    """
    Evaluates the full schedule output against quality targets, flags
    suboptimal greedy slot choices, checks fairness of slot distribution
    across departments, and proposes a targeted second-pass refinement.
    """

    def review(self, assignments, conflicts, metrics, faculty_by_dept=None):
        # Deterministic, not left to the LLM (which is non-deterministic and
        # falls back on failure) -- a real institutional rule: a Full-time
        # faculty member isn't genuinely full-time under 18 units. Computed
        # from the full roster (not just `assignments`) specifically so a
        # Full-time faculty member with ZERO assignments this run -- the
        # worst case -- still gets caught, not just ones who got at least
        # one subject.
        underloaded_flags = []
        for dept, faculty_list in (faculty_by_dept or {}).items():
            under = [f for f in faculty_list if f.type == "Full-time" and f.current_load < 18]
            if under:
                underloaded_flags.append(f"{dept}: {len(under)} full-time faculty under the 18-unit minimum load")

        if not assignments:
            return {
                "summary": "No assignments were produced; nothing to reflect on.",
                "flags": underloaded_flags,
                "refinement_suggested": False,
                "refinement_targets": []
            }

        # deterministic aggregation first — cheap, and grounds the LLM in real numbers
        dept_counts = defaultdict(int)
        faculty_load = defaultdict(int)
        penalty_total = 0
        high_penalty_assignments = []

        for a in assignments:
            dept_counts[a.block.dept_code] += 1
            faculty_load[a.faculty.faculty_code] += a.subject.units
            penalty = score_slot(a.subject, a.room, a.time)
            penalty_total += penalty
            if penalty >= 15:
                high_penalty_assignments.append({
                    "block": a.block.block_code,
                    "subject": a.subject.code,
                    "faculty": a.faculty.name,
                    "time": f"{a.time.day} {a.time.start}-{a.time.end}",
                    "penalty": penalty
                })

        avg_penalty = round(penalty_total / len(assignments), 2)
        dept_distribution = dict(dept_counts)

        stats_summary = (
            f"Total assignments: {len(assignments)}\n"
            f"Total conflicts: {len(conflicts)}\n"
            f"Average slot penalty score: {avg_penalty}\n"
            f"Assignments per department: {dept_distribution}\n"
            f"Top 5 faculty by load: {sorted(faculty_load.items(), key=lambda x: x[1], reverse=True)[:5]}\n"
            f"High-penalty assignments (score>=15): {len(high_penalty_assignments)}"
        )

        system_prompt = (
            "You are the Reflection Agent, a post-run quality reviewer for a university "
            "scheduling system. Review the aggregate statistics of a completed run. Flag any "
            "fairness issues (one department getting disproportionately worse slots) and "
            "suboptimal greedy choices in your summary/flags text. "
            "Separately, decide whether a targeted second-pass refinement is worth running: "
            "set refinement_suggested to true only if the high-penalty assignments list below is "
            "non-empty, and if so set refinement_targets to the exact \"subject\" code of each one "
            "you'd want re-attempted (copy the codes verbatim from that list — e.g. \"CSHCI101\", "
            "never a department code like \"CENG\" or a general theme). If the list is empty, "
            "refinement_suggested must be false and refinement_targets must be []. "
            'Return JSON: {"summary": str, "flags": [str, ...], "refinement_suggested": bool, '
            '"refinement_targets": [str, ...]}'
        )
        user_prompt = stats_summary + f"\n\nHigh-penalty assignments needing a second pass (subject codes to use verbatim in refinement_targets): {high_penalty_assignments[:10]}"

        stats_block = {
            "avg_penalty": avg_penalty,
            "dept_distribution": dept_distribution,
            "high_penalty_count": len(high_penalty_assignments)
        }

        try:
            result = call_llm_json(system_prompt, user_prompt)
            result.setdefault("stats", stats_block)
            result.setdefault("source", "llm")
            result["flags"] = [*(result.get("flags") or []), *underloaded_flags]
            return result
        except LLMError:
            return {
                "summary": f"[fallback] {stats_summary}",
                "flags": ([f"{len(high_penalty_assignments)} assignments scored >=15 penalty"] if high_penalty_assignments else []) + underloaded_flags,
                "refinement_suggested": len(high_penalty_assignments) > 0,
                "refinement_targets": [a["subject"] for a in high_penalty_assignments[:5]],
                "stats": stats_block,
                "source": "fallback"
            }