"""Job progress is request-scoped, bounded metadata and cancellation is real."""
import asyncio
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.jobs import JobStore, JobConflict
from app.progress import publish_progress


class JobTests(unittest.IsolatedAsyncioTestCase):
    async def test_concurrent_progress_isolation_and_idempotence(self):
        store, stop = JobStore(), asyncio.Event()
        async def runner(req):
            publish_progress('planning', papersRead=req.count)
            await stop.wait()
            publish_progress('complete', papersRead=req.count)
            return {'papers': []}
        def req(count):
            return SimpleNamespace(budgetSeconds=30, count=count, model_dump=lambda **_: {'count': count})
        one, two = req(1), req(2)
        store.submit('one', one, runner)
        store.submit('two', two, runner)
        await asyncio.sleep(.01)
        self.assertEqual(store.view('one')['progress']['papersRead'], 1)
        self.assertEqual(store.view('two')['progress']['papersRead'], 2)
        self.assertEqual(store.submit('one', one, runner)['progress']['sequence'], 1)
        with self.assertRaises(JobConflict):
            store.submit('one', two, runner)
        stop.set()
        await asyncio.sleep(.01)
        self.assertEqual(store.view('one')['status'], 'completed')
        self.assertEqual(store.view('one')['progress']['sequence'], 2)
        await store.close()

    async def test_cancel_stops_runner_and_progress(self):
        store, stopped = JobStore(), []
        async def runner(req):
            try:
                publish_progress('researching')
                await asyncio.Event().wait()
            finally:
                stopped.append(True)
        req = SimpleNamespace(budgetSeconds=30, model_dump=lambda **_: {})
        store.submit('one', req, runner)
        await asyncio.sleep(.01)
        result = await store.cancel('one')
        self.assertEqual(result['status'], 'cancelled')
        self.assertEqual(stopped, [True])
        self.assertIsNone(store.jobs['one'].task)
        await store.close()


if __name__ == '__main__':
    unittest.main()
