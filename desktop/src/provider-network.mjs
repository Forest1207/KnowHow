// OS DNS preflight uses the same resolver policy as the pinned HTTPS transport.
export async function checkDesktopProvider(base, fetcher, diagnostics) {
  const observation = {resolver: 'system', family: 'A/AAAA', reason: 'lookup'};
  try {
    if (typeof fetcher?.validateDestination !== 'function') throw Object.assign(new TypeError('Secure network validation unavailable'), {status: 503});
    await fetcher.validateDestination(base); observation.reason = 'public_address';
  } catch (error) {
    observation.reason = error?.status === 400 ? 'unsafe_address' : 'dns_unavailable';
    observation.exception = error?.name === 'TimeoutError' ? 'TimeoutError' : 'TypeError';
    throw Object.assign(new TypeError(error?.status === 400 ? 'API 地址解析到非公网地址或无有效地址，已拒绝' : '系统 DNS 解析暂时不可用，请检查网络或系统 DNS 设置'), {status: error?.status === 400 ? 400 : 503});
  } finally { diagnostics?.push(observation); }
}
