// Rebuilt from the reviewed design: Chromium owns TLS/cookies; the authenticated
// CONNECT relay pins public DNS answers and cannot reach loopback or LAN hosts.
import {createServer} from 'node:http';
import {connect as nativeConnect, isIP} from 'node:net';
import {lookup as nativeLookup} from 'node:dns/promises';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {isPublicAddress, publicTarget} from './network.mjs';
export async function createBrowserProxy({lookup = nativeLookup, connect = nativeConnect} = {}) {
  const username = 'knowhow', password = randomBytes(32).toString('hex');
  const auth = Buffer.from('Basic ' + Buffer.from(username + ':' + password).toString('base64'));
  const sockets = new Set(); let tunnels = 0, closed = false, closePromise;
  const server = createServer((_req, res) => { res.writeHead(403); res.end(); });
  server.headersTimeout = 10000; server.requestTimeout = 10000; server.maxHeadersCount = 40; server.maxConnections = 128;
  server.on('connection', socket => { sockets.add(socket); socket.setTimeout(15000, () => socket.destroy()); socket.once('close', () => sockets.delete(socket)); });
  server.on('connect', async (request, client, head) => {
    const reject = code => { if (!client.destroyed) client.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n${code.startsWith('407') ? 'Proxy-Authenticate: Basic realm="KnowHow Browser"\r\n' : ''}\r\n`); };
    const given = Buffer.from(request.headers['proxy-authorization'] || '');
    if (given.length !== auth.length || !timingSafeEqual(given, auth)) return reject('407 Proxy Authentication Required');
    if (closed || tunnels >= 64) return reject('503 Service Unavailable');
    let hostname;
    try { if (!/^[a-z0-9.[\]:-]+:443$/i.test(request.url)) throw Error(); ({hostname} = publicTarget('https://' + request.url + '/')); }
    catch { return reject('403 Forbidden'); }
    tunnels++;
    let upstream, released = false;
    const release = () => { if (!released) { released = true; tunnels--; } upstream?.destroy(); client.destroy(); };
    client.once('close', release); client.once('error', release);
    try {
      const records = isIP(hostname) ? [{address: hostname, family: isIP(hostname)}] : await lookup(hostname, {all: true, verbatim: true});
      if (!Array.isArray(records) || !records.length || records.some(x => !isPublicAddress(x.address) || isIP(x.address) !== x.family)) throw Error();
      if (closed || client.destroyed) return release();
      upstream = connect({host: records[0].address, family: records[0].family, port: 443});
      sockets.add(upstream); upstream.once('close', () => { sockets.delete(upstream); release(); });
      upstream.once('error', () => { reject('502 Bad Gateway'); release(); });
      upstream.setTimeout(120000, release);
      upstream.once('connect', () => {
        if (closed || client.destroyed) return release();
        client.setTimeout(120000, release); client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        client.pipe(upstream); upstream.pipe(client);
      });
    } catch { reject('403 Forbidden'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  return {host: '127.0.0.1', port, username, password, rules: `http://127.0.0.1:${port}`, close() {
    if (!closePromise) { closed = true; for (const socket of sockets) socket.destroy(); closePromise = new Promise(resolve => server.close(resolve)); }
    return closePromise;
  }};
}
