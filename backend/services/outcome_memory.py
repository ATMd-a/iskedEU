import json
import os
import time
from threading import Lock

_MEMORY_PATH = os.path.join(os.path.dirname(__file__), "..", "data", "outcome_memory.json")
_lock = Lock()


def _load():
    if not os.path.exists(_MEMORY_PATH):
        return []
    try:
        with open(_MEMORY_PATH, "r") as f:
            return json.load(f)
    except (json.JSONDecodeError, FileNotFoundError):
        return []


def _save(entries):
    os.makedirs(os.path.dirname(_MEMORY_PATH), exist_ok=True)
    with open(_MEMORY_PATH, "w") as f:
        json.dump(entries, f, indent=2)


def find_similar(reason, subject_code=None, limit=3):
    entries = _load()
    scored = []
    for e in entries:
        score = 0
        if e.get("reason") == reason:
            score += 2
        if subject_code and e.get("subject_code") == subject_code:
            score += 1
        if score > 0:
            scored.append((score, e))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [e for _, e in scored[:limit]]


def record(conflict, chosen_option, resolved_by="system", outcome="pending"):
    with _lock:
        entries = _load()
        entries.append({
            "block_code": conflict.get("block"),
            "subject_code": conflict.get("subject"),
            "reason": conflict.get("reason"),
            "chosen_option": chosen_option,
            "resolved_by": resolved_by,
            "outcome": outcome,
            "timestamp": time.time()
        })
        _save(entries)