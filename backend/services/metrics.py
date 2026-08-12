import time

SYSTEM_METRICS = {
    "llm_start": None,
    "llm_end": None,
    "llm_calls": 0,

    "schedule_start": None,
    "schedule_end": None,

    "csp_checks": 0,
    "bids": 0,
    "assignments": 0,
    "conflicts": 0 
}


def reset_metrics():
    global SYSTEM_METRICS
    for k in SYSTEM_METRICS:
        SYSTEM_METRICS[k] = 0 if isinstance(SYSTEM_METRICS[k], int) else None


def get_metrics():
    llm_time = None
    schedule_time = None

    if SYSTEM_METRICS["llm_start"] and SYSTEM_METRICS["llm_end"]:
        llm_time = SYSTEM_METRICS["llm_end"] - SYSTEM_METRICS["llm_start"]

    if SYSTEM_METRICS["schedule_start"] and SYSTEM_METRICS["schedule_end"]:
        schedule_time = SYSTEM_METRICS["schedule_end"] - SYSTEM_METRICS["schedule_start"]

    return {
        "llm_calls": SYSTEM_METRICS["llm_calls"],
        "csp_checks": SYSTEM_METRICS["csp_checks"],
        "bids": SYSTEM_METRICS["bids"],
        "assignments": SYSTEM_METRICS["assignments"],
        "llm_runtime": llm_time,
        "schedule_runtime": schedule_time,
        "total_runtime": (
            SYSTEM_METRICS["schedule_end"] - SYSTEM_METRICS["schedule_start"]
            if SYSTEM_METRICS["schedule_end"] else None
        )
    }