"""Bounded stdio adapter for the existing literature agent; never opens a listener.

This is defense in depth for trusted packaged source, not a general Python sandbox.
No code-generation agent or arbitrary-code tool is exposed.
"""
import asyncio
import base64
import contextvars
import json
import os
import sys
import uuid

LIMIT = 16 * 1024 * 1024
wire = sys.stdout
sys.stdout = open(os.devnull, 'w')
sys.stderr = sys.stdout
job_context = contextvars.ContextVar('job', default=None)
waiting = {}
deepseek_context = contextvars.ContextVar('deepseek', default=False)


def send(value):
    line = json.dumps(value, ensure_ascii=True)
    if len(line) > LIMIT:
        raise ValueError('message_too_large')
    wire.write(line + '\n')
    wire.flush()


def audit(event, args):
    if event in ('socket.connect', 'socket.bind', 'socket.getaddrinfo', 'subprocess.Popen', 'os.system', 'os.posix_spawn'):
        raise PermissionError('direct_network_or_process_disabled')


async def main():
    # Initialize event-loop local pipes first; block every actual network connection.
    sys.addaudithook(audit)
    import httpx

    class PipeTransport(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request):
            ident = uuid.uuid4().hex
            body = await request.aread()
            if len(body) > 2 * 1024 * 1024 or len(waiting) >= 64:
                raise httpx.TransportError('request_limit')
            future = asyncio.get_running_loop().create_future()
            waiting[ident] = future
            try:
                send({'type': 'http', 'id': ident, 'job': job_context.get(), 'method': request.method,
                      'url': str(request.url), 'headers': {'content-type': request.headers.get('content-type', ''), 'accept': request.headers.get('accept', '*/*')},
                      'body': base64.b64encode(body).decode()})
                result = await asyncio.wait_for(future, 95)
                if result.get('error'):
                    raise httpx.TransportError('outbound_request_failed')
                return httpx.Response(result['status'], headers=result['headers'], content=base64.b64decode(result['body']), request=request)
            finally:
                waiting.pop(ident, None)

    original_init = httpx.AsyncClient.__init__
    def init(self, *args, **kwargs):
        kwargs.update(transport=PipeTransport(), mounts={}, proxy=None, trust_env=False, follow_redirects=False)
        original_init(self, *args, **kwargs)
    httpx.AsyncClient.__init__ = init
    sys.path.insert(0, sys.argv[1])
    from app import main as service
    from app import llm
    from app.jobs import JobNotFound, JobConflict
    def check_base(value):
        if value != 'https://model.knowhow.invalid':
            raise llm.LLMError('invalid model base URL')
        return value
    llm.check_base_url = check_base
    if hasattr(llm, 'ChatModel'):
        original_model_init = llm.ChatModel.__init__
        def model_init(self, *args, **kwargs):
            original_model_init(self, *args, **kwargs)
            self.deepseek = deepseek_context.get()
        llm.ChatModel.__init__ = model_init
    await service.jobs.start()

    async def handle(message):
        token = job_context.set(message.get('key'))
        provider_token = deepseek_context.set(message.get('deepseek') is True)
        status, body = 200, {'error': 'invalid_request'}
        try:
            key = service.job_key(message['key'])
            method = message['method']
            if method == 'POST':
                request = service.SearchRequest.model_validate(message['payload'])
                if request.llm.api_key != 'local-placeholder' or request.llm.base_url != 'https://model.knowhow.invalid':
                    raise ValueError()
                body = service.jobs.submit(key, request, service.search)
                status = 202
            elif method == 'GET':
                body = service.jobs.view(key)
            elif method == 'DELETE':
                body = await service.jobs.cancel(key)
            else:
                status = 400
        except JobNotFound:
            status, body = 404, {'error': 'job_not_found'}
        except JobConflict:
            status, body = 409, {'error': 'job_payload_conflict'}
        except Exception:
            status, body = 400, {'error': 'invalid_request'}
        finally:
            job_context.reset(token)
            deepseek_context.reset(provider_token)
        send({'type': 'result', 'id': message['id'], 'status': status, 'body': body})

    tasks = set()
    send({'type': 'ready'})
    try:
        while True:
            line = await asyncio.to_thread(sys.stdin.buffer.readline, LIMIT + 1)
            if not line:
                break
            if len(line) > LIMIT:
                raise ValueError('message_too_large')
            message = json.loads(line)
            if message.get('type') == 'http_result':
                future = waiting.get(message.get('id'))
                if future and not future.done():
                    future.set_result(message)
            elif message.get('type') == 'request':
                if len(tasks) >= 128:
                    raise ValueError('request_limit')
                task = asyncio.create_task(handle(message))
                tasks.add(task)
                task.add_done_callback(tasks.discard)
            else:
                raise ValueError('invalid_message_type')
    finally:
        await service.jobs.close()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except Exception:
        sys.exit(1)
