"""Single-process, ephemeral jobs. Restart loses jobs; clients must not resubmit blindly."""
import asyncio
import hashlib
import json
import time
from dataclasses import dataclass
from typing import Any, Awaitable, Callable
from .progress import progress_sink


class JobNotFound(Exception):
    pass


class JobConflict(Exception):
    pass


@dataclass
class Job:
    digest: str
    status: str = 'running'
    result: Any = None
    error: str | None = None
    finished_at: float | None = None
    task: asyncio.Task | None = None
    progress: dict | None = None


class JobStore:
    def __init__(self, ttl_seconds: float = 600, cleanup_interval: float = 30,
                 timeout_reserve: float = 10):
        self.jobs: dict[str, Job] = {}
        self.ttl_seconds = ttl_seconds
        self.cleanup_interval = cleanup_interval
        self.timeout_reserve = timeout_reserve
        self.sweeper: asyncio.Task | None = None
        self.closed = False

    async def start(self):
        self.closed = False
        if self.sweeper is None or self.sweeper.done():
            self.sweeper = asyncio.create_task(self._sweep(), name='literature-job-cleanup')

    async def _sweep(self):
        try:
            while True:
                await asyncio.sleep(self.cleanup_interval)
                self.prune()
        except asyncio.CancelledError:
            pass

    def prune(self):
        now = time.monotonic()
        for key, job in list(self.jobs.items()):
            if job.finished_at is not None and now - job.finished_at >= self.ttl_seconds:
                self.jobs.pop(key, None)

    @staticmethod
    def fingerprint(request) -> str:
        # Hash the complete effective request, including credential changes, but
        # never retain its serialized form or expose its digest to clients.
        value = json.dumps(request.model_dump(mode='json'), sort_keys=True,
                           separators=(',', ':'), ensure_ascii=False)
        return hashlib.sha256(value.encode()).hexdigest()

    def submit(self, key: str, request, runner: Callable[[Any], Awaitable[Any]]) -> dict:
        if self.closed:
            raise RuntimeError('job_store_closed')
        self.prune()
        digest = self.fingerprint(request)
        previous = self.jobs.get(key)
        if previous is not None:
            if previous.digest != digest:
                raise JobConflict()
            return self.view(key)
        job = Job(digest=digest)
        self.jobs[key] = job
        # The only retained request reference is in the live coroutine. Job
        # records never contain a request, model configuration or API key.
        payload = {'request': request, 'runner': runner}
        job.task = asyncio.create_task(self._run(job, payload), name='literature-job')
        # Also clear on pre-start cancellation, where coroutine finally never runs.
        job.task.add_done_callback(lambda _task: payload.clear())
        return self.view(key)

    async def _run(self, job: Job, payload):
        def update_progress(value):
            job.progress = {**value, 'sequence': (job.progress or {}).get('sequence', 0) + 1}
        token = progress_sink.set(update_progress)
        try:
            async with asyncio.timeout(payload['request'].budgetSeconds + self.timeout_reserve):
                result = await payload['runner'](payload['request'])
            job.result = result
            job.status = 'completed'
        except asyncio.CancelledError:
            job.status = 'cancelled'
            job.result = None
        except TimeoutError:
            job.status = 'failed'
            job.error = 'job_timeout'
        except Exception:
            # Do not retain an exception/traceback: its frames can hold credentials.
            job.status = 'failed'
            job.error = 'job_failed'
        finally:
            progress_sink.reset(token)
            payload.clear()
            job.finished_at = time.monotonic()
            job.task = None

    def view(self, key: str) -> dict:
        self.prune()
        job = self.jobs.get(key)
        if job is None:
            raise JobNotFound()
        response = {'jobId': key, 'status': job.status}
        if job.progress is not None:
            response['progress'] = dict(job.progress)
        if job.status == 'completed':
            response['result'] = job.result
        if job.error:
            response['error'] = job.error
        return response

    async def cancel(self, key: str) -> dict:
        self.prune()
        job = self.jobs.get(key)
        if job is None:
            raise JobNotFound()
        task = job.task
        if task is not None:
            if not task.done() and not task.cancelling():
                task.cancel()
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                # Cancellation before _run started has no finally block; a
                # cancelled caller must not interrupt an already running cleanup.
                if not task.done():
                    raise
            job.task = None
        job.status, job.result, job.error = 'cancelled', None, None
        job.finished_at = job.finished_at or time.monotonic()
        return self.view(key)

    async def close(self):
        self.closed = True
        if self.sweeper is not None:
            self.sweeper.cancel()
            await asyncio.gather(self.sweeper, return_exceptions=True)
            self.sweeper = None
        tasks = [job.task for job in self.jobs.values() if job.task is not None]
        for task in tasks:
            if not task.done() and not task.cancelling():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self.jobs.clear()
