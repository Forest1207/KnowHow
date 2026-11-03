import {homeHtml} from '../lib/home-ui';
import {html} from '../lib/ui';
import {loginHtml} from '../lib/login-ui';
import {resolveMember} from '../lib/auth';
import {env} from 'cloudflare:workers';
export const dynamic='force-dynamic';
export async function GET(request:Request){let permitted=false;try{permitted=!!await resolveMember(env,request)}catch{}return new Response(permitted?html:(new URL(request.url).searchParams.has('workspace')||new URL(request.url).searchParams.has('invite')?loginHtml:homeHtml),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self' https://chatgpt.com; base-uri 'none'; form-action 'self'; object-src 'none'; frame-src "+(permitted?"https:":"'none'")+"; worker-src 'self'"}})}
