from core.llm import call_llm_json, LLMError
from services import outcome_memory


class ConflictResolutionAgent:
    """
    Searches outcome memory for similar past conflicts, generates 2-3
    resolution options with trade-offs and confidence levels, and hands them
    to the secretary/admin for a human decision. Never resolves anything
    on its own.
    """

    def resolve(self, conflict, subject=None, block=None, faculty_by_dept=None, rooms_by_dept=None):
        reason = conflict.get("reason", "UNKNOWN")
        subject_code = conflict.get("subject")
        block_code = conflict.get("block")

        similar_past = outcome_memory.find_similar(reason, subject_code)

        context_lines = [f"Conflict: block={block_code}, subject={subject_code}, reason={reason}"]

        if subject:
            context_lines.append(
                f"Subject requires specializations={subject.specializations}, "
                f"room_tags={subject.room_tags}, priority={subject.priority}, units={subject.units}"
            )
        if block:
            context_lines.append(f"Block: dept={block.dept_code}, students={block.students}")

        dept = block.dept_code if block else None

        if faculty_by_dept and dept:
            nearby = faculty_by_dept.get(dept, [])[:8]
            if nearby:
                context_lines.append("Nearby faculty (may not fully match): " + ", ".join(
                    f"{f.name}[{','.join(f.specialization)}] load={f.current_load}/{f.max_load}" for f in nearby
                ))

        if rooms_by_dept and dept:
            nearby_rooms = rooms_by_dept.get(dept, [])[:8]
            if nearby_rooms:
                context_lines.append("Nearby rooms: " + ", ".join(
                    f"{r.name}[{','.join(r.room_tag)}] cap={r.capacity}" for r in nearby_rooms
                ))

        if similar_past:
            context_lines.append("Similar past conflicts and what was chosen:")
            for p in similar_past:
                context_lines.append(
                    f"  - reason={p['reason']}, chosen={p['chosen_option']}, outcome={p.get('outcome')}"
                )

        system_prompt = (
            "You are the Conflict Resolution Agent in a university scheduling system. "
            "A section could not be scheduled after exhausting all candidate faculty/room/timeslot "
            "combinations. Propose 2-3 concrete resolution options for a human scheduler to choose "
            "from. Each option must be actionable and grounded ONLY in the data given — do not "
            "invent faculty or rooms that were not mentioned. "
            'Return JSON: {"options": [{"title": str, "description": str, "trade_offs": str, '
            '"confidence": "low"|"medium"|"high", "action_type": str}]}'
        )
        user_prompt = "\n".join(context_lines)

        try:
            result = call_llm_json(system_prompt, user_prompt)
            options = result.get("options", [])
            if options:
                return {"conflict": conflict, "options": options, "source": "llm"}
        except LLMError:
            pass

        # deterministic fallback if both LLM providers are unreachable
        fallback_options = [
            {
                "title": "Relax specialization match",
                "description": "Allow a partially-matching faculty member to bid, pending admin approval.",
                "trade_offs": "May reduce teaching fit; needs manual review.",
                "confidence": "low",
                "action_type": "relax_specialization"
            },
            {
                "title": "Allow cross-department room",
                "description": "Search rooms outside the owning department meeting capacity/tag requirements.",
                "trade_offs": "May create scheduling friction with the host department.",
                "confidence": "medium",
                "action_type": "cross_dept_room"
            },
            {
                "title": "Escalate to manual override",
                "description": "Flag this section for the secretary to manually assign faculty, room, and timeslot.",
                "trade_offs": "Slower, but guarantees correctness.",
                "confidence": "high",
                "action_type": "manual_review"
            }
        ]
        return {"conflict": conflict, "options": fallback_options, "source": "fallback"}

    def record_decision(self, conflict, chosen_option, resolved_by="secretary"):
        outcome_memory.record(conflict, chosen_option, resolved_by=resolved_by)