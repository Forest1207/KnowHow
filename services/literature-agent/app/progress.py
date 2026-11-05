"""Request-local, public execution receipts. Never emit prompts or model reasoning."""
from contextvars import ContextVar

progress_sink = ContextVar('research_progress_sink', default=None)
STAGES = {'planning', 'researching', 'reviewing', 'supplementing', 'complete'}


def publish_progress(stage, *, round=1, completedObjectives=0, totalObjectives=0, papersRead=0):
    sink = progress_sink.get()
    if sink is None or stage not in STAGES:
        return
    values = {'round': round, 'completedObjectives': completedObjectives,
              'totalObjectives': totalObjectives, 'papersRead': papersRead}
    if any(type(v) is not int or v < 0 for v in values.values()):
        return
    sink({'version': 1, 'stage': stage, **values})
