import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopRequestHeaders, externalURL} from '../src/window-security.mjs';
const service = {origin: 'http://127.0.0.1:43210', token: 'private-test-capability', webContentsId: 7};
const base = {url: service.origin + '/api/state', resourceType: 'xhr', webContentsId: 7, frame: {url: service.origin + '/#subscriptions'}, requestHeaders: {Accept: 'application/json'}};
test('capability is limited to app main window and same-origin initiators', () => {
  assert.equal(desktopRequestHeaders(base, service)['X-KnowHow-Desktop'], service.token);
  assert.equal(desktopRequestHeaders({...base, resourceType: 'mainFrame', frame: undefined}, service)['X-KnowHow-Desktop'], service.token);
  for (const patch of [{webContentsId: 8}, {url: 'https://example.com'}, {frame: {url: 'https://example.com'}}, {frame: undefined}, {url: 'http://127.0.0.1:43211/api/state'}, {url: 'http://localhost:43210/api/state'}]) {
    const result = desktopRequestHeaders({...base, ...patch, requestHeaders: {'x-knowhow-desktop': 'forged', 'X-KnowHow-Desktop': 'forged'}}, service);
    assert.ok(!Object.keys(result).some(x => x.toLowerCase() === 'x-knowhow-desktop'));
  }
});
test('external URL boundary accepts final HTTPS targets only', () => {
  assert.equal(externalURL('https://example.com/paper?q=test#methods'), 'https://example.com/paper?q=test#methods');
  for (const value of ['about:blank', 'javascript:alert(1)', 'file:///tmp/a', 'http://example.com', 'https://user:pass@example.com', 'https://example.com/\n', 'https://example.com\\evil', 'https://example.com/' + 'a'.repeat(4096), null]) assert.equal(externalURL(value), null);
});
