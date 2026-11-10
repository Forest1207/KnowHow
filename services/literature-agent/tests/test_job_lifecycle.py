"""Offline lifecycle regressions, including cancellation before coroutine entry."""
import asyncio
import gc
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
import weakref
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.jobs import JobConflict, JobNotFound, JobStore
from app.progress import progress_sink, publish_progress


class Request:
    def __init__(self, budget=30, **values):
        self.budgetSeconds, self.values = budget, values

    def model_dump(self, **_):
        return {'budgetSeconds': self.budgetSeconds, **self.values}


class JobLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.store = JobStore(timeout_reserve=0)
        self.addAsyncCleanup(self.store.close)

    async def test_cancel_before_runner_starts_releases_request(self):
        called = []
        async def runner(req):
            called.append(req)
        req = Request()
        reference = weakref.ref(req)
        self.store.submit('job', req, runner)
        del req
        result = await self.store.cancel('job')
        gc.collect()
        self.assertEqual(result, {'jobId': 'job', 'status': 'cancelled'})
        self.assertEqual(called, [])
        self.assertIsNone(reference())
        self.assertIsNone(self.store.jobs['job'].task)

    async def test_external_prestart_cancellation_finalizes_record(self):
        async def runner(req):
            self.fail('Cancelled runner must not start')
        self.store.submit('job', Request(), runner)
        task = self.store.jobs['job'].task
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        self.assertEqual(self.store.view('job')['status'], 'cancelled')
        self.assertIsNotNone(self.store.jobs['job'].finished_at)
        self.assertIsNone(self.store.jobs['job'].task)

    async def test_terminal_progress_is_frozen_for_inherited_children(self):
        release = asyncio.Event()
        children = []
        async def child():
            await release.wait()
            publish_progress('researching', papersRead=99)
        async def runner(req):
            publish_progress('complete', papersRead=1)
            children.append(asyncio.create_task(child()))
            return {'papers': []}
        outside = []
        token = progress_sink.set(outside.append)
        try:
            self.store.submit('job', Request(), runner)
            await self.store.jobs['job'].task
            before = self.store.view('job')
            release.set()
            await asyncio.gather(*children)
            self.assertEqual(self.store.view('job'), before)
            publish_progress('planning')
            self.assertEqual(len(outside), 1)
        finally:
            progress_sink.reset(token)

    async def test_cancelled_caller_does_not_interrupt_runner_cleanup(self):
        entered, cleaning, release = asyncio.Event(), asyncio.Event(), asyncio.Event()
        async def runner(req):
            entered.set()
            try:
                await asyncio.Event().wait()
            finally:
                cleaning.set()
                await release.wait()
        self.store.submit('job', Request(), runner)
        task = self.store.jobs['job'].task
        await entered.wait()
        cancel = asyncio.create_task(self.store.cancel('job'))
        await cleaning.wait()
        cancel.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await cancel
        self.assertFalse(task.done())
        release.set()
        await task
        self.assertEqual(self.store.view('job')['status'], 'cancelled')

    async def test_deadline_includes_time_before_runner_starts(self):
        async def runner(req):
            await asyncio.Event().wait()
        loop = asyncio.get_running_loop()
        submitted_at = loop.time() - 31
        with patch('app.jobs.asyncio.get_running_loop', return_value=SimpleNamespace(time=lambda: submitted_at)):
            self.store.submit('job', Request(budget=30), runner)
        task = self.store.jobs['job'].task
        await asyncio.wait_for(asyncio.shield(task), timeout=1)
        self.assertEqual(self.store.view('job'), {'jobId': 'job', 'status': 'failed', 'error': 'job_timeout'})
        self.assertIsNone(self.store.jobs['job'].task)

    async def test_failure_is_redacted_and_completed_resubmission_does_not_run(self):
        calls = []
        async def runner(req):
            calls.append(req)
            raise ValueError('private credential')
        req = Request(apiKey='secret')
        self.store.submit('job', req, runner)
        await self.store.jobs['job'].task
        response = self.store.view('job')
        self.assertEqual(response, {'jobId': 'job', 'status': 'failed', 'error': 'job_failed'})
        self.assertEqual(self.store.submit('job', req, runner), response)
        self.assertEqual(len(calls), 1)
        with self.assertRaises(JobConflict):
            self.store.submit('job', Request(apiKey='changed'), runner)

    async def test_delete_completed_result_and_repeat_do_not_extend_ttl(self):
        async def runner(req):
            return {'papers': ['result']}
        self.store.submit('job', Request(), runner)
        await self.store.jobs['job'].task
        finished = self.store.jobs['job'].finished_at
        self.assertEqual(self.store.view('job')['result'], {'papers': ['result']})
        self.assertEqual(self.store.submit('job', Request(), runner), self.store.view('job'))
        self.assertIsNone(self.store.jobs['job'].task)
        first = await self.store.cancel('job')
        self.assertEqual(first, await self.store.cancel('job'))
        self.assertNotIn('result', first)
        self.assertEqual(self.store.jobs['job'].finished_at, finished)
        with patch('app.jobs.time.monotonic', return_value=finished + self.store.ttl_seconds + 1):
            with self.assertRaises(JobNotFound):
                self.store.view('job')

    async def test_shutdown_cancels_jobs_and_allows_clean_restart(self):
        async def runner(req):
            await asyncio.Event().wait()
        await self.store.start()
        sweeper = self.store.sweeper
        await self.store.start()
        self.assertIs(self.store.sweeper, sweeper)
        self.store.submit('job', Request(), runner)
        task = self.store.jobs['job'].task
        await self.store.close()
        self.assertTrue(task.done())
        self.assertEqual(self.store.jobs, {})
        self.assertIsNone(self.store.sweeper)
        with self.assertRaisesRegex(RuntimeError, 'job_store_closed'):
            self.store.submit('job', Request(), runner)
        await self.store.start()
        self.assertFalse(self.store.closed)


if __name__ == '__main__':
    unittest.main()
