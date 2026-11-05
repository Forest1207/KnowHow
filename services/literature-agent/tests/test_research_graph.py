"""Deterministic offline checks of the real LangGraph and Biomni components."""
import asyncio
import json
import os
from pathlib import Path
import sys
import unittest

os.environ.setdefault('LITELLM_LOCAL_MODEL_COST_MAP', 'True')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.research_graph import (run_research_graph, validated_objectives, validated_coverage,
                                evidence_for_review, biomni_tools, RESEARCH_TOOLS)
from app.progress import progress_sink

EVIDENCE = {'contextId': 'pqac-12345678', 'paperId': 'p1', 'title': 'Real paper',
            'section': 'Methods', 'evidenceLevel': 'fulltext_passages', 'excerpt': 'The dose was 50 mg.'}


class Model:
    def __init__(self, replies):
        self.replies, self.calls, self.prompts = iter(replies), 0, []

    async def chat(self, prompt, **options):
        self.calls += 1
        self.prompts.append(prompt)
        assert options['max_attempts'] == 1
        reply = next(self.replies)
        if isinstance(reply, BaseException):
            raise reply
        return {'text': reply if isinstance(reply, str) else json.dumps(reply)}


def coverage(*statuses, supplement=False):
    return {'coverage': [{'objective': i, 'status': status,
                         'evidenceKeys': [] if status == 'missing' else [EVIDENCE['contextId']]}
                        for i, status in enumerate(statuses)], 'supplement': supplement}


class GraphTests(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, replies, status='success', evidence=True, budget=150):
        model, rounds, events = Model(replies), [], []
        async def run(*args):
            rounds.append(args)
        token = progress_sink.set(events.append)
        try:
            result = await run_research_graph('Compare dose and duration.', model, run,
                lambda: {'status': status, 'papersRead': 1, 'evidence': [EVIDENCE] if evidence else []},
                lambda: budget)
        finally:
            progress_sink.reset(token)
        return result, model, rounds, events

    async def test_real_graph_and_official_retriever_bounded_supplement(self):
        result, model, rounds, events = await self.exercise([
            'TOOLS: [0, 1, 3]\nDATA_LAKE: []\nLIBRARIES: []\n{"objectives":["dose","duration"]}',
            coverage('supported', 'missing', supplement=True),
            coverage('supported', 'supported')])
        self.assertEqual(result['rounds'], 2)
        self.assertFalse(result['persistent'])
        self.assertEqual(model.calls, 3)
        self.assertEqual(rounds[0][0], ['dose', 'duration'])
        self.assertEqual(rounds[1][1], ['duration'])
        self.assertEqual(rounds[0][4], ['paper_search', 'read_papers', 'gather_evidence'])
        self.assertEqual([e['stage'] for e in events], ['planning', 'researching', 'reviewing', 'supplementing', 'reviewing', 'complete'])
        self.assertTrue(all(set(e) <= {'version', 'stage', 'round', 'completedObjectives', 'totalObjectives', 'papersRead'} for e in events))
        self.assertIn('AVAILABLE TOOLS', model.prompts[0])  # Official Biomni prompt actually used.
        self.assertIn('The dose was 50 mg.', model.prompts[1])

    async def test_complete_evidence_stops_after_one_native_run(self):
        result, model, rounds, _ = await self.exercise([{'objectives': ['dose']}, coverage('supported')])
        self.assertEqual(len(rounds), 1)
        self.assertEqual(result['reason'], 'covered')

    async def test_failed_or_truncated_execution_is_not_retried(self):
        for status in ('fail', 'truncated'):
            result, model, rounds, _ = await self.exercise([{'objectives': ['dose']}], status=status)
            self.assertEqual((len(rounds), model.calls), (1, 1))
            self.assertEqual(result['reason'], 'incomplete_execution')

    async def test_missing_evidence_does_not_hallucinate_coverage(self):
        result, model, rounds, _ = await self.exercise([{'objectives': ['dose']}], evidence=False)
        self.assertEqual(result['completedObjectives'], 0)
        self.assertEqual(model.calls, 1)

    async def test_unknown_citation_cannot_trigger_supplement(self):
        review = coverage('partial', supplement=True)
        review['coverage'][0]['evidenceKeys'] = ['pqac-unknown']
        result, _, rounds, _ = await self.exercise([{'objectives': ['dose']}, review])
        self.assertEqual(len(rounds), 1)
        self.assertEqual(result['reason'], 'review_unavailable')

    async def test_planner_failure_preserves_original_question_without_retry(self):
        result, model, rounds, _ = await self.exercise([ValueError('invalid'), coverage('supported')])
        self.assertEqual(rounds[0][0], ['Compare dose and duration.'])
        self.assertEqual(model.calls, 2)

    async def test_budget_blocks_extra_planning_and_review(self):
        result, model, rounds, _ = await self.exercise([], budget=24)
        self.assertEqual(model.calls, 0)
        self.assertLess(rounds[0][2], 24)
        self.assertEqual(result['reason'], 'time_budget')

    async def test_maximum_two_passes_even_if_reviewer_keeps_requesting(self):
        result, model, rounds, _ = await self.exercise([
            {'objectives': ['dose']}, coverage('missing', supplement=True), coverage('missing', supplement=True)])
        self.assertEqual(len(rounds), 2)
        self.assertEqual(result['reason'], 'bounded_completion')

    async def test_cancellation_propagates_without_a_new_native_request(self):
        model = Model([asyncio.CancelledError()])
        rounds = []
        async def run(*args):
            rounds.append(args)
        with self.assertRaises(asyncio.CancelledError):
            await run_research_graph('dose', model, run, lambda: {}, lambda: 150)
        self.assertEqual(rounds, [])

    def test_scope_and_evidence_validation(self):
        self.assertEqual(validated_objectives({'objectives': ['cancer']}, 'dose'), ['dose'])
        self.assertEqual(validated_coverage(coverage('supported'), ['dose'], []), [])
        self.assertEqual(evidence_for_review({'evidence': [EVIDENCE, EVIDENCE]}), [EVIDENCE])
        self.assertEqual(biomni_tools('TOOLS: [-999,999]\nDATA_LAKE: []\nLIBRARIES: []'), [])
        self.assertTrue(set(biomni_tools('TOOLS: [-1]')) <= {t['name'] for t in RESEARCH_TOOLS})


if __name__ == '__main__':
    unittest.main()
