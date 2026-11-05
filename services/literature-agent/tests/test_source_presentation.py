"""Exercise official PaperQA serialization without external model requests.

Run with the literature-agent requirements installed:
    python -m unittest discover -s services/literature-agent/tests
"""
import os
from pathlib import Path
import sys
import time
import tempfile
import unittest
from types import SimpleNamespace

os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from paperqa import Docs
from paperqa.types import Context
from app.evidence import chunks, excerpt_candidates, settings_for
from app.paperqa_agent import Corpus, RuntimeSettings
from app.main import SearchRequest

BODY = "\n\n".join(f"Observation {i}. " + "The measured value was 0.1. " * 55 for i in range(4))


class SourcePresentationTests(unittest.IsolatedAsyncioTestCase):
    async def test_index_capture_and_official_answer_serializer(self):
        req = SearchRequest(question="Which value was measured?", seeds=[{
            "title": "A source paper", "pmid": "456", "pmcid": "PMC456",
            "source": "EuropePMC", "abstract": "Abstract.", "date": "2025"}],
            llm={"base_url": "https://example.test/v1", "model": "dummy", "api_key": "dummy"})
        class Sources:
            async def epmc_fulltext(self, pmcid, expected=None):
                return {"Methods": BODY, "Protocol (part 2)": "Original heading retained.", "Page 7": "Original page text."}
        corpus = Corpus(req, Sources(), SimpleNamespace(), time.monotonic() + 90)
        directory = tempfile.TemporaryDirectory(prefix="knowhow-presentation-test-")
        self.addCleanup(directory.cleanup)
        corpus.settings = settings_for("https://example.test/v1", "dummy", "dummy", 16,
                                      index_directory=directory.name)
        state = SimpleNamespace(docs=Docs(), session=SimpleNamespace(contexts=[], context=""))
        await corpus.add_documents(list(corpus.by_id.values()), state)
        texts = corpus.document_texts["p1"]
        methods = [t for t in texts if t.source_section == "Methods"]
        self.assertGreater(len(methods), 1)
        self.assertTrue(all("(part " in t.name for t in methods))
        state.session.contexts = [Context(text=t, context="The value was 0.1.", score=9, question="q") for t in texts]
        await corpus.capture(state)
        contexts = list(corpus.contexts.values())
        self.assertEqual(len({c["contextId"] for c in contexts}), len(texts))
        for c, t in zip(contexts, texts):
            self.assertEqual(c["excerpt"], t.text)
            self.assertEqual(c["section"], t.source_section)
        self.assertTrue(all(c["section"] == "Methods" for c in contexts[:len(methods)]))
        self.assertIn("Protocol (part 2)", [c["section"] for c in contexts])
        self.assertIn("Page 7", [c["section"] for c in contexts])
        settings = RuntimeSettings(**corpus.settings.model_dump(exclude={"md5"}))
        settings._corpus = corpus
        settings.prompts.context_inner = "{name}: {text}\nSource section: {source_section}\n{original_excerpt}"
        prompt = await settings.context_serializer(state.session.contexts, "q", None)
        self.assertNotIn("Methods (part ", prompt)
        self.assertIn("Protocol (part 2)", prompt)
        self.assertIn("Source section: Page 7", prompt)
        for c in contexts:
            self.assertIn(c["contextId"], prompt)
            self.assertIn(c["excerpt"], prompt)

    async def test_unscored_fallback_keeps_real_heading_and_verbatim_text(self):
        result = excerpt_candidates("measured value", [({"id": "p1"}, {
            "Methods": BODY, "Protocol (part 2)": "Original part heading.", "Page 7": "Page text."})], 12)
        self.assertGreater(sum(p["section"] == "Methods" for p in result), 1)
        expected = {text.strip() for _, text in chunks("Methods", BODY)}
        self.assertEqual({p["excerpt"] for p in result if p["section"] == "Methods"}, expected)
        self.assertTrue(all(p["score"] is None for p in result))
        self.assertIn("Protocol (part 2)", [p["section"] for p in result])
        self.assertIn("Page 7", [p["section"] for p in result])


if __name__ == "__main__":
    unittest.main()
