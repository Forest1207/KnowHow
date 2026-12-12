import {homeHtml} from '../lib/home-ui';
import {html} from '../lib/ui';
import {loginHtml} from '../lib/login-ui';
import {resolveMember} from '../lib/auth';
import {env} from 'cloudflare:workers';
export const dynamic='force-dynamic';
export async function GET(request:Request){let collaborationOrigin='';try{const url=new URL((env as unknown as Record<string,string>).COLLAB_SERVICE_URL);if(['http:','https:'].includes(url.protocol)){url.protocol=url.protocol==='https:'?'wss:':'ws:';collaborationOrigin=' '+url.origin}}catch{}let permitted=false;try{permitted=!!env.DB&&!!await resolveMember({DB:env.DB,BETTER_AUTH_SECRET:env.BETTER_AUTH_SECRET},request)}catch{}return new Response(permitted?html:(new URL(request.url).searchParams.has('workspace')||new URL(request.url).searchParams.has('invite')?loginHtml:homeHtml),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' data: blob:${collaborationOrigin}; frame-ancestors 'self' https://chatgpt.com; base-uri 'none'; form-action 'self'; object-src 'none'; frame-src 'self' https:; worker-src 'self' blob:`}})}
