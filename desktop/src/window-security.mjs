// A private capability belongs to the app's own top-level window, never to an
// embedded external page, a popup, or a different WebContents.
export function desktopRequestHeaders(details, {origin, token, webContentsId}) {
  const headers = {...details.requestHeaders};
  for (const key of Object.keys(headers)) if (key.toLowerCase() === 'x-knowhow-desktop') delete headers[key];
  let trusted = false;
  try {
    trusted = details.webContentsId === webContentsId && new URL(details.url).origin === origin &&
      (details.resourceType === 'mainFrame' || new URL(details.frame?.url).origin === origin);
  } catch {}
  if (trusted) headers['X-KnowHow-Desktop'] = token;
  return headers;
}
export function secureSession(session, window, service) {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.webRequest.onBeforeSendHeaders((details, callback) => {
    callback({requestHeaders: desktopRequestHeaders(details, {...service, webContentsId: window.webContents.id})});
  });
}
