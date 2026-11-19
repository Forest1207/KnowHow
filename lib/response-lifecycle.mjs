// One deadline covers response headers and body consumption.
export function requestDeadline(timeoutMs, reason = new DOMException('Request timed out', 'TimeoutError')) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(reason), timeoutMs);
  return {signal: controller.signal, dispose: () => clearTimeout(timer)};
}

function cancelStream(stream, reason) {
  try { void Promise.resolve(stream?.cancel(reason)).catch(() => {}); }
  catch { /* Cleanup must not replace the request outcome. */ }
}

export function cancelResponse(response, reason) {
  cancelStream(response?.body, reason);
}

export function withSignal(promise, signal) {
  if (!signal) return Promise.resolve(promise);
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason); };
    signal.addEventListener('abort', abort, {once: true});
    Promise.resolve(promise).then(
      value => { signal.removeEventListener('abort', abort); resolve(value); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
    if (signal.aborted) abort();
  });
}

// A custom transport may resolve after aborting. Release that late response too.
export async function fetchWithSignal(fetcher, url, options) {
  const signal = options?.signal;
  signal?.throwIfAborted();
  const pending = Promise.resolve(fetcher(url, options));
  let received;
  void pending.then(response => {
    received = response;
    if (signal?.aborted) cancelResponse(response, signal.reason);
  }, () => {});
  try {
    const response = await withSignal(pending, signal);
    signal?.throwIfAborted();
    return response;
  } catch (error) {
    if (signal?.aborted && received) cancelResponse(received, signal.reason);
    throw error;
  }
}

async function consumeResponse(response, {maxBytes, signal}, onChunk) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError('Invalid response byte limit');
  let reader, completed = false;
  try {
    signal?.throwIfAborted();
    const tooLarge = () => Object.assign(new Error('response_too_large'), {code: 'response_too_large'});
    if (Number(response.headers?.get('content-length')) > maxBytes) throw tooLarge();
    if (!response.body) { completed = true; return 0; }
    reader = response.body.getReader();
    let size = 0;
    for (;;) {
      signal?.throwIfAborted();
      const {done, value} = await withSignal(reader.read(), signal);
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw tooLarge();
      onChunk(value);
    }
    completed = true;
    return size;
  } finally {
    if (reader) {
      if (!completed) cancelStream(reader, signal?.reason);
      reader.releaseLock();
    } else if (!completed) cancelResponse(response, signal?.reason);
  }
}

export async function readResponseText(response, {maxBytes, signal, fatal = false} = {}) {
  const decoder = new TextDecoder('utf-8', {fatal});
  let raw = '';
  await consumeResponse(response, {maxBytes, signal}, chunk => { raw += decoder.decode(chunk, {stream: true}); });
  return raw + decoder.decode();
}

export async function readResponseBytes(response, {maxBytes, signal} = {}) {
  const chunks = [];
  const size = await consumeResponse(response, {maxBytes, signal}, chunk => chunks.push(chunk.slice()));
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
