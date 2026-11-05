"""Real LangGraph, Biomni, PaperQA ToolSelector/RCS/answer with mock HTTP only."""
import json
import os
from pathlib import Path
import re
import sys
import time
import unittest
from unittest.mock import patch

import httpx

os.environ.setdefault('LITELLM_LOCAL_MODEL_COST_MAP', 'True')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.main import SearchRequest, public_paper
from app.llm import ChatModel
from app.paperqa_agent import run_paperqa
from app.research_graph import run_research_graph


class EndToEndTests(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, omit_native_usage=False):
        calls, review_count = [], 0
        async def provider(request):
            nonlocal review_count
            body = json.loads(request.content)
            calls.append(body)
            messages = body['messages']
            prompt = '\n'.join(str(m.get('content') or '') for m in messages)
            finish = 'stop'
            if body.get('tools'):
                number = len([m for m in messages if m['role'] == 'tool'])
                supplemental = 'previous completed research left' in prompt
                steps = [('read_papers', {'paper_ids': ['p1']}),
                         ('gather_evidence', {'question': 'treatment duration' if supplemental else 'reported dose'}),
                         ('gen_answer', {}), ('complete', {'has_successful_answer': True})]
                name, args = steps[min(number, 3)]
                message = {'role': 'assistant', 'content': None, 'tool_calls': [{
                    'id': 'tool' + str(number), 'type': 'function', 'function': {'name': name, 'arguments': json.dumps(args)}}]}
                finish = 'tool_calls'
            elif 'AVAILABLE TOOLS:' in prompt:
                message = {'role': 'assistant', 'content': 'TOOLS: [1,3]\nDATA_LAKE: []\nLIBRARIES: []\n{"objectives":["dose","duration"]}'}
            elif 'Check which requested objectives' in prompt:
                review_count += 1
                key = re.search(r'pqac-[a-z0-9]{8}', prompt).group(0)
                rows = [{'objective': 0, 'status': 'supported', 'evidenceKeys': [key]},
                        {'objective': 1, 'status': 'missing' if review_count == 1 else 'supported',
                         'evidenceKeys': [] if review_count == 1 else [key]}]
                message = {'role': 'assistant', 'content': json.dumps({'coverage': rows, 'supplement': review_count == 1})}
            elif 'relevance_score' in prompt:
                message = {'role': 'assistant', 'content': json.dumps({'summary': 'The dose was 50 mg and duration 5 days.', 'relevance_score': 9})}
            elif 'Valid Keys:' in prompt:
                keys = re.search(r'Valid Keys:\s*([^\n]+)', prompt).group(1)
                key = re.findall(r'pqac-[a-z0-9]{8}', keys)[0]
                text = f'The dose was 50 mg ({key}).'
                if review_count:
                    text += f' Treatment lasted 5 days ({key}).'
                message = {'role': 'assistant', 'content': text}
            else:
                raise AssertionError('Unexpected model request shape')
            result = {'id': str(len(calls)), 'object': 'chat.completion', 'created': 0,
                'model': body['model'], 'choices': [{'index': 0, 'finish_reason': finish, 'message': message}],
                'usage': {'prompt_tokens': 100, 'completion_tokens': 30, 'total_tokens': 130}}
            if omit_native_usage and body.get('tools'):
                del result['usage']
            return httpx.Response(200, json=result)

        class Sources:
            requests = 0
            openalex_api_key = ''
            async def epmc_fulltext(self, pmcid, expected=None):
                self.requests += 1
                return {'Methods': 'The dose was 50 mg. Treatment lasted 5 days. ' * 10}
        sources = Sources()
        request = SearchRequest(question='What dose and duration were reported?', budgetSeconds=150,
            seeds=[{'title': 'Source paper', 'pmid': '456', 'pmcid': 'PMC456', 'source': 'EuropePMC',
                    'abstract': 'Study of treatment.', 'date': '2025'}],
            llm={'base_url': 'https://example.test/v1', 'model': 'gpt-4o-mini', 'api_key': 'test-only-placeholder'})
        with patch('app.llm.check_base_url', lambda value: value):
            llm = ChatModel(request.llm.base_url, request.llm.model, request.llm.api_key)
        await llm.client.aclose()
        llm.client = httpx.AsyncClient(transport=httpx.MockTransport(provider),
                                     event_hooks={'response': [llm.record_model_response]})
        result = await run_paperqa(request, sources, llm, time.monotonic(), public_paper, orchestrate=run_research_graph)
        await llm.close()
        self.assertEqual(result['answer']['status'], 'success', result['answer'])
        self.assertIn('5 days', result['answer']['text'])
        self.assertEqual(review_count, 2)
        self.assertEqual(result['method'], 'langgraph_paperqa2_agent')
        self.assertEqual(result['stats']['orchestrationModelCalls'], 3)
        self.assertEqual(result['stats']['modelCalls'], len(calls))
        if not omit_native_usage:
            self.assertEqual(result['stats']['tokenCounts']['totalTokens'], 130 * len(calls))
        self.assertEqual(sources.requests, 1)
        self.assertEqual(len(result['answer']['citationMentions']), 2)
        self.assertNotIn('test-only-placeholder', json.dumps(result))
        return result

    async def test_two_real_native_passes_and_complete_usage(self):
        result = await self.exercise()
        self.assertTrue(result['stats']['tokenCountsKnown'])

    async def test_missing_native_usage_is_not_reported_as_known(self):
        result = await self.exercise(omit_native_usage=True)
        self.assertFalse(result['stats']['tokenCountsKnown'])


if __name__ == '__main__':
    unittest.main()
