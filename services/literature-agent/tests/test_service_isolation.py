"""Offline service boundaries using real FastAPI and native request setup."""
import asyncio
import json
import os
from pathlib import Path
import sys
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import httpx

os.environ.setdefault('LITELLM_LOCAL_MODEL_COST_MAP', 'True')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import main
from app.jobs import JobStore
from app.paperqa_agent import run_paperqa
from app.progress import publish_progress


def request(question='Question one', key='test-only-one'):
    return main.SearchRequest(question=question, llm={
        'base_url': 'https://example.test/v1', 'model': 'dummy', 'api_key': key})


class NativeIsolationTests(unittest.IsolatedAsyncioTestCase):
    def model(self, req):
        client = httpx.AsyncClient(transport=httpx.MockTransport(
            lambda _: httpx.Response(500)))
        self.addAsyncCleanup(client.aclose)
        return SimpleNamespace(base_url=req.llm.base_url, model=req.llm.model,
                               client=client, deepseek=False, calls=0)

    async def test_parallel_requests_own_docs_directories_clients_and_keys(self):
        both_entered = asyncio.Event()
        records = []

        async def native(docs, question, settings, **kwargs):
            records.append({
                'docs': docs, 'question': question, 'corpus': kwargs['corpus'],
                'directory': Path(settings.agent.index.index_directory),
                'client': settings._native_client,
                'answer_client': kwargs['llm_model']._native_client,
                'summary_client': kwargs['summary_llm_model']._native_client,
                'key': settings.llm_config['router_kwargs']['api_key'],
                'directory_exists': Path(settings.agent.index.index_directory).is_dir(),
            })
            if len(records) == 2:
                both_entered.set()
            await both_entered.wait()
            raise TimeoutError()

        requests = [request(), request('Question two', 'test-only-two')]
        models = [self.model(req) for req in requests]
        with patch('app.paperqa_agent.run_agent', side_effect=native):
            results = await asyncio.wait_for(asyncio.gather(*[
                run_paperqa(req, SimpleNamespace(requests=0), model,
                            time.monotonic(), main.public_paper)
                for req, model in zip(requests, models)
            ]), timeout=5)

        self.assertEqual(len(records), 2)
        for field in ('docs', 'corpus', 'client'):
            self.assertIsNot(records[0][field], records[1][field])
        self.assertNotEqual(records[0]['directory'], records[1]['directory'])
        by_question = {record['question']: record for record in records}
        for req, result, model in zip(requests, results, models):
            record = by_question[req.question]
            self.assertEqual(record['key'], req.llm.api_key)
            self.assertEqual(record['client'].api_key, req.llm.api_key)
            self.assertIs(record['client'], record['answer_client'])
            self.assertIs(record['client'], record['summary_client'])
            self.assertTrue(record['directory_exists'])
            self.assertFalse(record['directory'].exists())
            self.assertTrue(model.client.is_closed)
            self.assertEqual(result['answer']['status'], 'truncated')
            self.assertNotIn(req.llm.api_key, json.dumps(result))

    async def test_cancellation_closes_native_client_and_removes_directory(self):
        entered = asyncio.Event()
        captured = {}

        async def native(docs, question, settings, **kwargs):
            captured.update(directory=Path(settings.agent.index.index_directory),
                            client=settings._native_client)
            entered.set()
            await asyncio.Event().wait()

        req = request()
        model = self.model(req)
        with patch('app.paperqa_agent.run_agent', side_effect=native):
            task = asyncio.create_task(run_paperqa(req, SimpleNamespace(requests=0),
                model, time.monotonic(), main.public_paper))
            try:
                await asyncio.wait_for(entered.wait(), timeout=5)
                self.assertTrue(captured['directory'].is_dir())
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
        self.assertFalse(captured['directory'].exists())
        self.assertTrue(model.client.is_closed)
        self.assertTrue(captured['client'].is_closed())

    async def test_round_budget_cannot_extend_original_request_deadline(self):
        req = request()
        model = self.model(req)
        started = time.monotonic() - 100
        observations = []

        async def native(docs, question, settings, **kwargs):
            corpus = kwargs['corpus']
            observations.append((corpus.deadline, corpus.remaining(), settings.agent.timeout))
            raise TimeoutError()

        async def graph(question, llm, run_round, observe, remaining):
            await run_round([], [], 10000, 1)
            return {'rounds': 1, 'persistent': False}

        with patch('app.paperqa_agent.run_agent', side_effect=native):
            result = await run_paperqa(req, SimpleNamespace(requests=0), model,
                                     started, main.public_paper, orchestrate=graph)
        self.assertEqual(len(observations), 1)
        deadline, remaining, upstream_timeout = observations[0]
        self.assertLessEqual(deadline, started + req.budgetSeconds)
        self.assertGreater(remaining, 0)
        self.assertLessEqual(remaining, 50)
        self.assertGreater(upstream_timeout, remaining)
        self.assertEqual(result['answer']['status'], 'truncated')
        self.assertEqual(result['answer']['diagnostics']['runtimeFailure'], 'timeout')


class ServiceBoundaryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.store = JobStore(timeout_reserve=0)
        self.addAsyncCleanup(self.store.close)
        for name, value in (('TOKEN', 'test-service-token-' * 3), ('jobs', self.store)):
            patcher = patch.object(main, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app),
                                      base_url='http://service.test')
        self.addAsyncCleanup(self.client.aclose)
        self.headers = {'Authorization': 'Bearer ' + main.TOKEN}

    async def submit(self, key, req):
        return await self.client.post('/v1/jobs', headers={**self.headers,
            'X-KnowHow-Job-Key': key}, json=req.model_dump(mode='json'))

    async def test_parallel_jobs_idempotence_and_cancel_cleanup(self):
        entered = {'Question one': asyncio.Event(), 'Question two': asyncio.Event()}
        release = asyncio.Event()
        models, sources, runs = [], [], []

        def make_model(base_url, model, api_key, **_):
            value = SimpleNamespace(api_key=api_key, closed=False)
            async def close():
                value.closed = True
            value.close = close
            models.append(value)
            return value

        def make_sources():
            value = SimpleNamespace(closed=False)
            async def close():
                value.closed = True
            value.close = close
            sources.append(value)
            return value

        async def native(req, source, model, *args, **kwargs):
            runs.append((req.question, source, model))
            publish_progress('researching', papersRead=1 if req.question == 'Question one' else 2)
            entered[req.question].set()
            await release.wait()
            return {'papers': [req.question]}

        one, two = request(), request('Question two', 'test-only-two')
        first, second = '1' * 64, '2' * 64
        with patch.object(main, 'ChatModel', side_effect=make_model), \
                patch.object(main, 'Sources', side_effect=make_sources), \
                patch.object(main, 'run_paperqa', side_effect=native):
            try:
                for key, req in ((first, one), (second, two)):
                    self.assertEqual((await self.submit(key, req)).status_code, 202)
                await asyncio.wait_for(asyncio.gather(*(e.wait() for e in entered.values())), timeout=3)
                tasks = [self.store.jobs[key].task for key in (first, second)]
                repeated = await self.submit(first, one)
                self.assertEqual(repeated.json()['progress']['papersRead'], 1)
                conflict = await self.submit(first, two)
                self.assertEqual(conflict.status_code, 409)
                self.assertEqual(conflict.json(), {'error': 'job_payload_conflict'})
                other = await self.client.get('/v1/jobs/' + second, headers=self.headers)
                self.assertEqual(other.json()['progress']['papersRead'], 2)
                cancelled = await self.client.delete('/v1/jobs/' + first, headers=self.headers)
                self.assertEqual(cancelled.json()['status'], 'cancelled')
                self.assertTrue(models[0].closed and sources[0].closed)
                self.assertFalse(models[1].closed or sources[1].closed)
                self.assertEqual(len(runs), 2)
                self.assertIsNot(runs[0][1], runs[1][1])
                self.assertIsNot(runs[0][2], runs[1][2])
                self.assertEqual([model.api_key for model in models], ['test-only-one', 'test-only-two'])
                release.set()
                await asyncio.gather(*tasks)
                complete = await self.client.get('/v1/jobs/' + second, headers=self.headers)
                self.assertEqual(complete.json()['result'], {'papers': ['Question two']})
                self.assertTrue(models[1].closed and sources[1].closed)
                for response in (repeated, conflict, other, cancelled, complete):
                    self.assertEqual(response.headers['cache-control'], 'no-store')
                    self.assertEqual(response.headers['x-content-type-options'], 'nosniff')
                    self.assertNotIn('test-only-', response.text)
            finally:
                release.set()
                await self.store.close()

    async def test_authentication_validation_and_unknown_jobs_do_not_echo_input(self):
        req = request().model_dump(mode='json')
        with patch.object(main, 'run_paperqa') as runner:
            unauthorized = await self.client.post('/v1/jobs', json=req)
            self.assertEqual(unauthorized.status_code, 401)
            invalid_key = await self.submit('not-a-job-key', request())
            self.assertEqual(invalid_key.status_code, 400)
            req['llm']['api_key'] = {'private-input-marker': 'test-only-secret'}
            invalid = await self.client.post('/v1/jobs', headers={**self.headers,
                'X-KnowHow-Job-Key': '3' * 64}, json=req)
            self.assertEqual(invalid.status_code, 422)
            self.assertEqual(invalid.json(), {'error': 'invalid_request'})
            for method in ('get', 'delete'):
                missing = await getattr(self.client, method)('/v1/jobs/' + '4' * 64,
                                                             headers=self.headers)
                self.assertEqual(missing.status_code, 404)
                self.assertEqual(missing.json(), {'error': 'job_not_found'})
            runner.assert_not_called()
        self.assertEqual(self.store.jobs, {})

    async def test_health_reports_installed_native_versions(self):
        response = await self.client.get('/healthz')
        self.assertEqual(response.status_code, 200)
        health = response.json()
        self.assertEqual(health['paperqaVersion'], '2026.8.12')
        self.assertEqual(health['langgraphVersion'], '1.2.20')
        self.assertFalse(health['persistentResearch'])
        self.assertEqual(health['maxResearchPasses'], 2)


if __name__ == '__main__':
    unittest.main()
