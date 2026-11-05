import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import httpx

os.environ.setdefault('LITELLM_LOCAL_MODEL_COST_MAP', 'True')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.llm import ChatModel, LLMError
from app.paperqa_agent import RuntimeLLM
from lmi import LiteLLMModel


class ModelUsageTests(unittest.IsolatedAsyncioTestCase):
    async def test_one_attempt_and_actual_usage(self):
        with patch('app.llm.check_base_url', lambda value: value):
            model = ChatModel('https://example.test/v1', 'dummy', 'dummy')
        await model.client.aclose()
        requests = []
        async def handle(request):
            requests.append(request)
            return httpx.Response(200, json={'choices': [{'message': {'content': '{}'}}],
                'usage': {'prompt_tokens': 20, 'completion_tokens': 3, 'total_tokens': 23}})
        model.client = httpx.AsyncClient(transport=httpx.MockTransport(handle))
        await model.chat('test', max_attempts=1)
        self.assertEqual(model.usage, {'inputTokens': 20, 'outputTokens': 3, 'totalTokens': 23})
        self.assertEqual(model.usage_requests, 1)
        await model.client.aclose()
        async def fail(request):
            requests.append(request)
            raise httpx.ReadTimeout('outcome unknown')
        model.client = httpx.AsyncClient(transport=httpx.MockTransport(fail))
        model.default_max_attempts = 1
        with self.assertRaises(LLMError):
            await model.chat('test')
        self.assertEqual(len(requests), 2)
        self.assertEqual(model.calls, 2)
        self.assertEqual(model.usage_requests, 1)
        await model.close()

    async def test_native_failure_blocks_second_dispatch(self):
        model = RuntimeLLM(name='dummy')
        state = {'failed': False, 'requests': 0}
        def count():
            if state['failed']:
                raise RuntimeError('prior_model_outcome_unconfirmed')
            state['requests'] += 1
        model._on_request = count
        model._on_failure = lambda: state.update(failed=True)
        async def fail(*args, **kwargs):
            raise TimeoutError('unknown')
        with patch.object(LiteLLMModel, 'acompletion', new=fail):
            with self.assertRaises(TimeoutError):
                await model.acompletion([])
            with self.assertRaisesRegex(RuntimeError, 'prior_model_outcome_unconfirmed'):
                await model.acompletion([])
        self.assertEqual(state['requests'], 1)


if __name__ == '__main__':
    unittest.main()
