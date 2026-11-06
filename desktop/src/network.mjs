import { isIP } from 'node:net';
import { lookup as nativeLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';

const failure = (message = 'Public HTTPS request failed') => new TypeError(message);
const abortError = () => new DOMException('The request was aborted', 'AbortError');

/** Conservative public-unicast policy. Transition, mapped and special-use ranges fail closed. */
export function isPublicAddress(address) {
  if (typeof address !== 'string' || address.includes('%')) return false;
  const family = isIP(address);
  if (family === 4) {
    const [a,b,c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  if (family !== 6 || address.includes('.')) return false;
  const halves = address.toLowerCase().split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const words = halves.length === 2 ? [...left, ...Array(8-left.length-right.length).fill('0'), ...right] : left;
  const [a,b] = words.map(x => parseInt(x,16));
  return a >= 0x2000 && a <= 0x3fff &&
    !(a === 0x2001 && (b < 0x200 || b === 0xdb8)) && a !== 0x2002 &&
    !(a === 0x3fff && b < 0x1000);
}

export function publicTarget(input) {
  const raw = input instanceof Request ? input.url : String(input);
  // Do not allow URL's forgiving parser to reinterpret a malformed authority.
  if (/\s|\\/.test(raw) || !/^https:\/\//i.test(raw)) throw failure('Only public HTTPS URLs are allowed');
  let url;
  try { url = new URL(raw); } catch { throw failure('Invalid HTTPS URL'); }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw failure('Only public HTTPS URLs on port 443 are allowed');
  const authority = raw.slice(raw.indexOf('//') + 2).split(/[/?#]/)[0];
  if (authority.includes('@')) throw failure('URL credentials are not allowed');
  if (isIP(hostname)) {
    const rawHost = authority.startsWith('[') ? authority.slice(1, authority.indexOf(']')) : authority.split(':')[0];
    if (isIP(rawHost) === 0 || !isPublicAddress(hostname)) throw failure('Address is not public');
  } else {
    if (hostname.length > 253 || !hostname.includes('.') || hostname.endsWith('.') ||
      hostname.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
      /(?:^|\.)(?:localhost|local|internal|home|lan|test|invalid|example|onion)$/.test(hostname)) throw failure('Hostname is not public');
  }
  return {url, hostname};
}

export function createPublicDestinationValidator({lookup = nativeLookup, timeoutMs = 5000} = {}) {
  return async input => {
    let hostname;
    try { ({hostname} = publicTarget(input)); } catch { throw Object.assign(failure('Destination is not public HTTPS'), {status: 400}); }
    let timer;
    try {
      const records = await Promise.race([
        isIP(hostname) ? Promise.resolve([{address: hostname, family: isIP(hostname)}]) : Promise.resolve().then(() => lookup(hostname, {all: true, verbatim: true})),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new DOMException('System DNS timed out', 'TimeoutError'), {status: 503})), timeoutMs); }),
      ]);
      if (!Array.isArray(records) || !records.length || records.some(x => !isPublicAddress(x.address) || isIP(x.address) !== x.family)) throw Object.assign(failure('DNS returned a non-public address'), {status: 400});
    } catch (error) {
      if (error?.status === 400 || error?.name === 'TimeoutError') throw error;
      throw Object.assign(failure('System DNS unavailable'), {status: 503});
    } finally { clearTimeout(timer); }
  };
}

/** No proxy, shared agent, redirect following, or ambient credentials. The seam is for offline tests. */
export function createPublicFetch({lookup = nativeLookup, request = httpsRequest, maxResponseBytes = 32 * 1024 * 1024, maxRequestBytes = 8 * 1024 * 1024, timeoutMs = 120_000} = {}) {
  const fetcher = async function publicFetch(input, init) {
    const {url, hostname} = publicTarget(input);
    const source = new Request(input, init);
    const signal = source.signal;
    if (signal.aborted) throw abortError();
    return new Promise((resolve, reject) => {
      let req, incoming, controller, bodyReader, settled = false, finished = false;
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', onAbort); };
      const fail = (error) => {
        if (finished) return;
        finished = true;
        cleanup();
        if (!settled) reject(error);
        else { try { controller?.error(error); } catch {} }
        void bodyReader?.cancel().catch(() => {});
        incoming?.destroy(); req?.destroy();
      };
      const onAbort = () => fail(abortError());
      const timer = setTimeout(() => fail(failure('Public HTTPS request timed out')), timeoutMs);
      signal.addEventListener('abort', onAbort, {once:true});
      if (signal.aborted) { onAbort(); return; }
      (async () => {
        const records = isIP(hostname) ? [{address:hostname,family:isIP(hostname)}] : await lookup(hostname, {all:true,verbatim:true});
        if (finished) return;
        if (!Array.isArray(records) || records.length === 0 || records.some(r => !isPublicAddress(r.address) || isIP(r.address) !== r.family)) throw failure('DNS returned a non-public address');
        const pinned = records[0];
        const headers = Object.fromEntries(source.headers);
        // Never let a caller override routing/framing or ask for implicit compression.
        for (const key of ['host','connection','proxy-authorization','proxy-connection','transfer-encoding','content-length','upgrade','accept-encoding']) delete headers[key];
        headers['accept-encoding'] = 'identity';
        const chunks = []; let size = 0;
        if (source.body) {
          bodyReader = source.body.getReader();
          while (!finished) {
            const {value,done} = await bodyReader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxRequestBytes) throw failure('Request body exceeds limit');
            chunks.push(Buffer.from(value));
          }
        }
        if (finished) return;
        if (source.body) headers['content-length'] = String(size);
        req = request({protocol:'https:', hostname, port:443, path:url.pathname + url.search,
          method:source.method, headers, agent:false, rejectUnauthorized:true,
          servername:isIP(hostname) ? '' : hostname,
          lookup: (_name, options, callback) => {
            if (typeof options === 'function') { callback = options; options = {}; }
            if (options?.all) callback(null, [{...pinned}]);
            else callback(null, pinned.address, pinned.family);
          }
        }, res => {
          if (finished) { res.destroy(); return; }
          incoming = res;
          res.pause();
          const responseHeaders = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2) responseHeaders.append(res.rawHeaders[i], res.rawHeaders[i+1]);
          const nullBody = source.method === 'HEAD' || [204,205,304].includes(res.statusCode);
          const length = responseHeaders.get('content-length');
          if (!nullBody && length && (!/^\d+$/.test(length) || Number(length) > maxResponseBytes)) { fail(failure('Response body exceeds limit')); return; }
          const encoding = responseHeaders.get('content-encoding');
          if (encoding && encoding.toLowerCase() !== 'identity') { fail(failure('Unexpected compressed response')); return; }
          let received = 0;
          const body = new ReadableStream({
            start(c) { controller = c; },
            pull() { res.resume(); },
            cancel() { finished = true; cleanup(); res.destroy(); req.destroy(); }
          });
          res.on('data', chunk => {
            if (finished) return;
            received += chunk.length;
            if (received > maxResponseBytes) { fail(failure('Response body exceeds limit')); return; }
            if (nullBody) return;
            controller.enqueue(new Uint8Array(chunk));
            if (controller.desiredSize <= 0) res.pause();
          });
          res.on('end', () => { if (!finished) { finished = true; cleanup(); controller.close(); } });
          res.on('error', () => fail(failure()));
          res.on('aborted', () => fail(failure('Response interrupted')));
          try {
            const response = new Response(nullBody ? null : body, {status:res.statusCode, statusText:res.statusMessage, headers:responseHeaders});
            Object.defineProperty(response, 'url', {value:url.href});
            settled = true;
            resolve(response);
            if (nullBody) res.resume();
          } catch { fail(failure()); }
        });
        req.on('error', () => fail(failure()));
        req.end(chunks.length ? Buffer.concat(chunks) : undefined);
      })().catch(error => fail(error instanceof TypeError ? error : failure()));
    });
  };
  fetcher.validateDestination = createPublicDestinationValidator({lookup, timeoutMs: Math.min(timeoutMs, 5000)});
  return fetcher;
}

export const publicFetch = createPublicFetch();
