import json
from typing import TypedDict, List, Dict, Any, Optional

from langgraph.graph import StateGraph, START, END

from core.llm import call_llm_json, LLMError
from core.models import to_tag_list
from services import outcome_memory

# Bounds the worst case to MAX_REACT_STEPS reasoning calls + 1 implicit finish
# — this still runs only on demand (one conflict opened by a human), the same
# budget discipline as the rest of this codebase's LLM usage: never let an
# agent's own loop turn a single human click into an unbounded number of
# ~100s+ LLM round trips.
MAX_REACT_STEPS = 3


def _tool_list_faculty(action_input, ctx):
    tags = set(t.strip().lower() for t in action_input.get("specialization_tags", []) or [])
    matches = []
    for f in ctx["faculty_pool"]:
        f_set = set(x.lower() for x in to_tag_list(f.specialization))
        if not tags or f_set & tags:
            matches.append(f"{f.name} [{','.join(f.specialization)}] load={f.current_load}/{f.max_load}")
    return matches[:10] if matches else ["No faculty in this department's pool match those specialization tags."]


def _tool_list_rooms(action_input, ctx):
    tags = set(t.strip().lower() for t in action_input.get("room_tags", []) or [])
    min_cap = action_input.get("min_capacity") or 0
    matches = []
    for r in ctx["room_pool"]:
        r_set = set(x.lower() for x in to_tag_list(r.room_tag))
        if (not tags or r_set & tags) and r.capacity >= min_cap:
            matches.append(f"{r.name} [{','.join(r.room_tag)}] cap={r.capacity}")
    return matches[:10] if matches else ["No rooms in this department's pool match those tags/capacity."]


def _tool_check_faculty_load(action_input, ctx):
    name = (action_input.get("faculty_name") or "").strip().lower()
    for f in ctx["faculty_pool"]:
        if f.name.strip().lower() == name:
            return [f"{f.name}: load {f.current_load}/{f.max_load}, specialization={f.specialization}"]
    return [f"No faculty named '{action_input.get('faculty_name')}' found in this department's pool."]


def _tool_search_history(action_input, ctx):
    conflict = ctx["conflict"]
    reason = action_input.get("reason") or conflict.get("reason", "UNKNOWN")
    subject_code = action_input.get("subject_code") or conflict.get("subject")
    similar = outcome_memory.find_similar(reason, subject_code)
    if not similar:
        return ["No similar past conflicts recorded in outcome memory."]
    return [f"reason={p['reason']}, chosen={p['chosen_option']}, outcome={p.get('outcome')}" for p in similar]


TOOLS = {
    "list_faculty": {
        "fn": _tool_list_faculty,
        "schema": '{"specialization_tags": [str, ...]}',
        "description": "Search this department's real faculty pool for anyone matching the given specialization tags (empty list = everyone).",
    },
    "list_rooms": {
        "fn": _tool_list_rooms,
        "schema": '{"room_tags": [str, ...], "min_capacity": int}',
        "description": "Search this department's real room pool for rooms matching the given tags and minimum capacity.",
    },
    "check_faculty_load": {
        "fn": _tool_check_faculty_load,
        "schema": '{"faculty_name": str}',
        "description": "Look up one named faculty member's current teaching load.",
    },
    "search_history": {
        "fn": _tool_search_history,
        "schema": '{"reason": str, "subject_code": str}',
        "description": "Search outcome memory for similar past conflicts and what a human chose for them.",
    },
}


class ReactState(TypedDict):
    conflict: dict
    subject: Any
    block: Any
    faculty_pool: list
    room_pool: list
    scratchpad: List[Dict[str, Any]]
    steps_taken: int
    result: Optional[dict]


def _format_scratchpad(scratchpad):
    if not scratchpad:
        return "(no actions taken yet)"
    lines = []
    for step in scratchpad:
        lines.append(f"Thought: {step['thought']}")
        lines.append(f"Action: {step['action']}({json.dumps(step['action_input'])})")
        lines.append(f"Observation: {step['observation']}")
    return "\n".join(lines)


def _reason_node(state: ReactState) -> ReactState:
    conflict = state["conflict"]
    subject = state["subject"]
    block = state["block"]

    tool_desc = "\n".join(
        f'- {name}: {spec["description"]} Input schema: {spec["schema"]}'
        for name, spec in TOOLS.items()
    )

    context_lines = [
        f"Conflict: block={conflict.get('block')}, subject={conflict.get('subject')}, reason={conflict.get('reason')}"
    ]
    if subject:
        context_lines.append(
            f"Subject requires specializations={subject.specializations}, "
            f"room_tags={subject.room_tags}, units={subject.units}"
        )
    if block:
        context_lines.append(f"Block: dept={block.dept_code}, students={block.students}")

    remaining = MAX_REACT_STEPS - state["steps_taken"]
    system_prompt = (
        "You are the Conflict Resolution Agent in a university scheduling system, operating as a "
        "Reason-Act-Observe loop. A section could not be scheduled after exhausting all candidate "
        "faculty/room/timeslot combinations. You may call tools to look up this department's real "
        "faculty and rooms before proposing a fix — never invent a name or room a tool didn't "
        f"actually return. You have {remaining} tool call(s) left before you must finish.\n\n"
        f"Available tools:\n{tool_desc}\n\n"
        "At each step, respond with JSON matching exactly ONE of these two shapes:\n"
        '1. To use a tool: {"thought": str, "action": "<tool_name>", "action_input": {...per schema...}}\n'
        '2. To finish: {"thought": str, "action": "finish", "options": '
        '[{"title": str, "description": str, "trade_offs": str, '
        '"confidence": "low"|"medium"|"high", "action_type": str}, ...2-3 options...]}\n'
        "Only finish once you have gathered enough real data to ground at least one concrete option "
        "in an actual tool observation, or once you are out of tool calls."
    )
    user_prompt = "\n".join(context_lines) + "\n\nScratchpad so far:\n" + _format_scratchpad(state["scratchpad"])

    try:
        decision = call_llm_json(system_prompt, user_prompt)
    except LLMError:
        decision = {"thought": "LLM unavailable", "action": "finish", "options": []}

    action = decision.get("action", "finish")

    if action == "finish" or remaining <= 0:
        state["result"] = {"options": decision.get("options") or []}
        return state

    spec = TOOLS.get(action)
    action_input = decision.get("action_input", {}) or {}
    if not spec:
        observation = f"Unknown tool '{action}' — choose one of: {', '.join(TOOLS)}"
    else:
        ctx = {"faculty_pool": state["faculty_pool"], "room_pool": state["room_pool"], "conflict": conflict}
        observation = "; ".join(spec["fn"](action_input, ctx))

    state["scratchpad"].append({
        "thought": decision.get("thought", ""),
        "action": action,
        "action_input": action_input,
        "observation": observation,
    })
    state["steps_taken"] += 1
    return state


def _route(state: ReactState):
    return "end" if state.get("result") is not None else "reason"


def _build_graph():
    graph = StateGraph(ReactState)
    graph.add_node("reason", _reason_node)
    graph.add_edge(START, "reason")
    graph.add_conditional_edges("reason", _route, {"reason": "reason", "end": END})
    return graph.compile()


_GRAPH = _build_graph()

_FALLBACK_OPTIONS = [
    {
        "title": "Relax specialization match",
        "description": "Allow a partially-matching faculty member to bid, pending admin approval.",
        "trade_offs": "May reduce teaching fit; needs manual review.",
        "confidence": "low",
        "action_type": "relax_specialization",
    },
    {
        "title": "Allow cross-department room",
        "description": "Search rooms outside the owning department meeting capacity/tag requirements.",
        "trade_offs": "May create scheduling friction with the host department.",
        "confidence": "medium",
        "action_type": "cross_dept_room",
    },
    {
        "title": "Escalate to manual override",
        "description": "Flag this section for the secretary to manually assign faculty, room, and timeslot.",
        "trade_offs": "Slower, but guarantees correctness.",
        "confidence": "high",
        "action_type": "manual_review",
    },
]


class ConflictResolutionAgent:
    """
    Runs a bounded ReAct loop (reason -> act -> observe, repeat up to
    MAX_REACT_STEPS times) over a small toolset backed by this department's
    real faculty/room data and outcome memory, then hands 2-3 resolution
    options to a human. Never resolves anything on its own. Still only
    invoked on demand, once per conflict a human actually opens — see
    dept_router.py's resolve_ai endpoint.
    """

    def resolve(self, conflict, subject=None, block=None, faculty_by_dept=None, rooms_by_dept=None):
        dept = block.dept_code if block else None
        faculty_pool = (faculty_by_dept or {}).get(dept, [])
        room_pool = (rooms_by_dept or {}).get(dept, [])

        initial_state: ReactState = {
            "conflict": conflict,
            "subject": subject,
            "block": block,
            "faculty_pool": faculty_pool,
            "room_pool": room_pool,
            "scratchpad": [],
            "steps_taken": 0,
            "result": None,
        }

        try:
            final_state = _GRAPH.invoke(initial_state)
            options = (final_state.get("result") or {}).get("options") or []
        except Exception:
            final_state = initial_state
            options = []

        if options:
            return {"conflict": conflict, "options": options, "source": "llm", "trace": final_state["scratchpad"]}

        return {"conflict": conflict, "options": _FALLBACK_OPTIONS, "source": "fallback", "trace": final_state["scratchpad"]}

    def record_decision(self, conflict, chosen_option, resolved_by="secretary"):
        outcome_memory.record(conflict, chosen_option, resolved_by=resolved_by)
