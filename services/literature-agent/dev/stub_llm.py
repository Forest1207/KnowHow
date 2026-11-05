"""Deterministic OpenAI-compatible stub for local plumbing checks (no real model).
Run: python dev/stub_llm.py  (listens on 127.0.0.1:8799). Judgements use keyword overlap only."""
import json, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEYWORDS = ['single-cell', 'single cell', 'scrna', 'hepatocellular', 'hcc', 'liver', 'graph neural', 'molecular', 'message passing']

def reply(prompt, system):
    if 'mutually exclusive queries' in prompt:
        q = re.search(r'User Query: (.*)', prompt).group(1)
        return json.dumps({'queries': [q, q + ' review', ' '.join(q.split()[:4])]})
    if 'which sections to look at' in prompt:
        names = json.loads(re.search(r'Sections: (\[.*?\])\nReply', prompt, re.S).group(1))
        return json.dumps({'sections': [n for n in names if re.search(r'intro|related|background', n, re.I)][:3] or names[:2]})
    if 'Evaluate whether the following paper' in prompt:
        title = re.search(r'Title: (.*)', prompt).group(1).lower(); abstract = (re.search(r'Abstract: (.*)', prompt) or [None, ''])[1].lower()
        hits = sum(k in title + ' ' + abstract for k in KEYWORDS)
        return f"Decision: {'True' if hits >= 2 else 'False'}\nReason: stub keyword overlap {hits}."
    if 'relevance_score' in system:
        text = re.sub(r'\s+', ' ', prompt)[:400]
        hits = sum(k in prompt.lower() for k in KEYWORDS)
        return json.dumps({'summary': ('Stub summary: ' + text[:200]) if hits else '', 'relevance_score': min(10, 2 * hits)})
    return 'OK'

class H(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        msgs = body['messages']; system = ' '.join(m['content'] for m in msgs if m['role'] == 'system' and isinstance(m['content'], str))
        prompt = '\n'.join(m['content'] if isinstance(m['content'], str) else ' '.join(p.get('text', '') for p in m['content']) for m in msgs if m['role'] == 'user')
        out = json.dumps({'id': 'stub', 'object': 'chat.completion', 'created': 0, 'model': body['model'], 'choices': [{'index': 0, 'finish_reason': 'stop', 'message': {'role': 'assistant', 'content': reply(prompt, system)}}],
                          'usage': {'prompt_tokens': 1, 'completion_tokens': 1, 'total_tokens': 2}}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(out))); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass

ThreadingHTTPServer(('127.0.0.1', 8799), H).serve_forever()
