import {withSignal} from './response-lifecycle.mjs';

const clockSQL = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  signal.throwIfAborted();
  const abort = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
  signal.addEventListener('abort', abort, {once: true});
});

export async function acquireIdentifierGate(db, provider, signal) {
  const token = crypto.randomUUID(), spacing = provider === 'arxiv' ? 3000 : 1000;
  const release = (retry = 0) => db.prepare(`UPDATE identifier_gate SET token=NULL,lease_until=0,spacing=MAX(spacing,?),next_at=${clockSQL}+MAX(spacing,?,?) WHERE provider=? AND token=?`).bind(spacing, spacing, retry, provider, token).run();
  signal.throwIfAborted();
  await withSignal(db.prepare('INSERT OR IGNORE INTO identifier_gate(provider) VALUES(?)').bind(provider).run(), signal);
  for (;;) {
    signal.throwIfAborted();
    let acquired, abandoned = false;
    const claim = Promise.resolve(db.prepare(`UPDATE identifier_gate SET token=?,lease_until=${clockSQL}+30000 WHERE provider=? AND lease_until<=${clockSQL} AND next_at<=${clockSQL} RETURNING spacing`).bind(token, provider).first());
    const cleanup = () => { try { void Promise.resolve(release()).catch(() => {}); } catch {} };
    // SQL may commit after cancellation or lose its acknowledgement; release only this token.
    void claim.then(row => { acquired = row; if (abandoned && row) cleanup(); }, cleanup);
    try {
      await withSignal(claim, signal);
      signal.throwIfAborted();
    } catch (error) {
      abandoned = true;
      if (acquired) cleanup();
      throw error;
    }
    if (acquired) return release;
    await sleep(250, signal);
  }
}
