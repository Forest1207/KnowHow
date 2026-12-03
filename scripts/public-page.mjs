/** Optional build origin for crawlers; relative URLs keep previews portable by default. */
export function publicPageUrls(value='') {
  const configured = value.trim();
  let origin = '';
  if (configured) {
    let url;
    try {url = new URL(configured)} catch {throw Error('KNOWHOW_PUBLIC_ORIGIN must be an HTTP(S) origin')}
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw Error('KNOWHOW_PUBLIC_ORIGIN must be an HTTP(S) origin without credentials, path, query or fragment');
    }
    origin = url.origin;
  }
  return {canonical:origin+'/home', image:origin+'/home-social-studio.jpg?v=1'};
}
export function renderPublicPage(template, origin) {
  const urls = publicPageUrls(origin);
  return template.replaceAll('__KNOWHOW_CANONICAL__',urls.canonical).replaceAll('__KNOWHOW_SOCIAL_IMAGE__',urls.image);
}
