import threading

_local = threading.local()


def _default():
    return {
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


class _MetricsProxy:
    """Dict-like facade over thread-local counters, so overlapping schedule runs don't corrupt each other's metrics."""

    def _data(self):
        if not hasattr(_local, "data"):
            _local.data = _default()
        return _local.data

    def __getitem__(self, key):
        return self._data()[key]

    def __setitem__(self, key, value):
        self._data()[key] = value

    def __contains__(self, key):
        return key in self._data()

    def __iter__(self):
        return iter(self._data())


SYSTEM_METRICS = _MetricsProxy()


def reset_metrics():
    """Starts this thread's counters fresh."""
    _local.data = _default()


def get_metrics():
    m = SYSTEM_METRICS
    llm_time = None
    schedule_time = None

    if m["llm_start"] and m["llm_end"]:
        llm_time = m["llm_end"] - m["llm_start"]

    if m["schedule_start"] and m["schedule_end"]:
        schedule_time = m["schedule_end"] - m["schedule_start"]

    return {
        "llm_calls": m["llm_calls"],
        "csp_checks": m["csp_checks"],
        "bids": m["bids"],
        "assignments": m["assignments"],
        "llm_runtime": llm_time,
        "schedule_runtime": schedule_time,
        "total_runtime": (
            m["schedule_end"] - m["schedule_start"]
            if m["schedule_end"] else None
        )
    }
