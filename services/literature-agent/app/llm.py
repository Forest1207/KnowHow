"""OpenAI-compatible chat client used for the PaSa crawler/selector roles."""
import asyncio
import ipaddress
import json
import math
import os
import re
import socket
from urllib.parse import urlparse

import httpx

ALLOW_PRIVATE = os.environ.get('LITAGENT_ALLOW_PRIVATE_LLM') == '1'  # local development only


class LLMError(Exception):
    pass


def check_base_url(base_url: str) -> str:
    """Only public HTTPS endpoints, so a request cannot reach services next to this container."""
    u = urlparse(base_url)
    if u.scheme not in (('https', 'http') if ALLOW_PRIVATE else ('https',)) or not u.hostname or u.username or u.password or u.query or u.fragment:
        raise LLMError('invalid model base URL')
    if not ALLOW_PRIVATE:
        try:
            infos = socket.getaddrinfo(u.hostname, u.port or 443, proto=socket.IPPROTO_TCP)
        except OSError as e:
            raise LLMError('model host does not resolve') from e
        if not infos or any(not ipaddress.ip_address(i[4][0]).is_global for i in infos):
            raise LLMError('model host is not public')
    return base_url.rstrip('/')


def strip_thinking(text: str) -> str:
    return re.sub(r'<think>[\s\S]*?</think>', '', text or '').strip()


def json_object(text: str) -> dict:
    body = strip_thinking(text)
    start, end = body.find('{'), body.rfind('}')
    if start < 0 or end <= start:
        return {}
    try:
        value = json.loads(body[start:end + 1])
    except json.JSONDecodeError:
        return {}
    return value if isinstance(value, dict) else {}


class ChatModel:
    def __init__(self, base_url: str, model: str, api_key: str, concurrency: int = 8, timeout: float = 90):
        self.base_url = check_base_url(base_url)
        self.model = model
        self.api_key = api_key
        self.deepseek = urlparse(self.base_url).hostname == 'api.deepseek.com'
        self.semaphore = asyncio.Semaphore(concurrency)
        self.client = httpx.AsyncClient(timeout=timeout, follow_redirects=False)
        self.logprobs = True  # switched off after the first provider that rejects it
        self.calls = 0

    async def close(self):
        await self.client.aclose()

    async def chat(self, prompt: str, max_tokens: int = 600, logprobs: bool = False) -> dict:
        body = {'model': self.model, 'messages': [{'role': 'user', 'content': prompt}], 'temperature': 0, 'max_tokens': max_tokens, 'stream': False}
        if self.deepseek:
            body['thinking'] = {'type': 'disabled'}
        want = logprobs and self.logprobs
        if want:
            body.update(logprobs=True, top_logprobs=5)
        async with self.semaphore:
            for attempt in range(3):
                self.calls += 1
                try:
                    r = await self.client.post(self.base_url + '/chat/completions', json=body, headers={'Authorization': 'Bearer ' + self.api_key})
                except httpx.HTTPError as e:
                    if attempt == 2:
                        raise LLMError('model request failed') from e
                    await asyncio.sleep(2 * (attempt + 1))
                    continue
                if r.status_code == 400 and want:
                    self.logprobs = want = False
                    body.pop('logprobs', None); body.pop('top_logprobs', None)
                    continue
                if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                    await asyncio.sleep(3 * (attempt + 1))
                    continue
                if r.status_code != 200:
                    raise LLMError(f'model returned HTTP {r.status_code}')
                choice = (r.json().get('choices') or [{}])[0]
                return {'text': strip_thinking((choice.get('message') or {}).get('content') or ''), 'logprobs': (choice.get('logprobs') or {}).get('content')}
        raise LLMError('model request failed')

    async def decide(self, prompt: str) -> tuple[float, str]:
        """PaSa selector: score = P(True). Uses token log-probabilities when the provider returns them."""
        out = await self.chat(prompt, max_tokens=160, logprobs=True)
        text = out['text']
        for token in out['logprobs'] or []:
            if token.get('token', '').strip() in ('True', 'False'):
                probs = {'True': 0.0, 'False': 0.0}
                for alt in token.get('top_logprobs') or []:
                    t = alt.get('token', '').strip()
                    if t in probs:
                        probs[t] += math.exp(alt.get('logprob', -100))
                if probs['True'] + probs['False'] > 0:
                    return probs['True'] / (probs['True'] + probs['False']), reason_of(text)
                break
        m = re.search(r'Decision\s*[:：]?\s*\**\s*(True|False)', text, re.I) or re.search(r'\b(True|False)\b', text)
        return (1.0 if m and m.group(1).lower() == 'true' else 0.0), reason_of(text)


def reason_of(text: str) -> str:
    m = re.search(r'Reason\s*[:：]\s*([\s\S]+)', text, re.I)
    reason = (m.group(1) if m else text)
    reason = re.sub(r'\n?\s*Decision\s*[:：][\s\S]*$', '', reason, flags=re.I)
    return ' '.join(reason.split())[:400]
