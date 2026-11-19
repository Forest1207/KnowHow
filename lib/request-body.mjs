import {withSignal} from './response-lifecycle.mjs';

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), {status});
};

function cancelInput(stream, reason) {
  try { void Promise.resolve(stream?.cancel(reason)).catch(() => {}); }
  catch { /* Cancellation must not replace the request error. */ }
}

export async function readRequestBytes(request, maxBytes, tooLarge = '请求过大') {
  const signal = request.signal;
  if (Number(request.headers.get('content-length')) > maxBytes) {
    cancelInput(request.body);
    fail(tooLarge, 413);
  }
  if (!request.body) { signal?.throwIfAborted(); return new Uint8Array(); }
  const reader = request.body.getReader(), chunks = [];
  let size = 0, completed = false;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const {done, value} = await withSignal(reader.read(), signal);
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) fail(tooLarge, 413);
      chunks.push(value);
    }
    completed = true;
  } finally {
    if (!completed) cancelInput(reader, signal?.reason);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readJsonBody(request, maxBytes = 7 * 1024 * 1024, {
  invalidJson = 'JSON 格式无效', invalidObject = '请求需要 JSON 对象'
} = {}) {
  const bytes = await readRequestBytes(request, maxBytes);
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch {
    fail(invalidJson);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(invalidObject);
  return value;
}
