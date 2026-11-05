// This module replaces cloud authentication only in the desktop bundle.
// Requests reach here only after server.mjs validates its private launch token.
const localUser = {id: 'local-device', displayName: '本机工作区', email: '', role: 'owner', active: 1, method: 'local'};
export function identity() { return {provider: 'local', subject: localUser.id, name: localUser.displayName}; }
export function resolveMember() { return localUser; }
export function strictOrigin(request) {
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw Object.assign(Error('跨站请求已拒绝'), {status: 403});
  }
}
export function authRoutes(_environment, request) {
  const path = new URL(request.url).pathname;
  if (path.startsWith('/api/auth') || path.startsWith('/api/account') || path.startsWith('/api/invitations') || path.startsWith('/api/owner') || path === '/api/register' || path === '/api/login-config') {
    return Response.json({error: '桌面版使用本机工作区；云账号关联和同步尚未启用'}, {status: 404});
  }
  return null;
}
