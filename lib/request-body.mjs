const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), {status});
};

export async function readRequestBytes(request, maxBytes, tooLarge = '请求过大') {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    await request.body?.cancel().catch(() => {});
    fail(tooLarge, 413);
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        fail(tooLarge, 413);
      }
      chunks.push(value);
    }
  } finally {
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
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail(invalidJson);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(invalidObject);
  return value;
}
