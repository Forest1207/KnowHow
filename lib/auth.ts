import {readJsonBody} from './request-body.mjs';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { OWNER_BOOTSTRAP_ENABLED, AUTH_ORIGIN } from './auth-config';
type AuthEnv = {DB:D1Database;BETTER_AUTH_SECRET?:string};
type Identity = {provider:string;subject:string;email:string};
type Member = {id:string;role:string;active:number};
type Invitation = {id:string;email:string};
type Account = {id:string;email:string};
type AuthReply = {user?:Account;token?:string};
const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:responseHeaders});
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status})}
export function strictOrigin(r:Request){const u=new URL(r.url);if(r.headers.get('origin')!==u.origin||r.headers.get('sec-fetch-site')==='cross-site')fail('跨站请求已拒绝',403)}
async function body(r:Request){if(!r.headers.get('content-type')?.startsWith('application/json'))fail('请求需要 JSON',415);return readJsonBody(r,8192,{invalidJson:'请求无效',invalidObject:'请求无效'})}
const email=(v:unknown)=>typeof v==='string'?v.trim().toLowerCase():'';
const validEmail=(v:string)=>v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
async function hash(v:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
function token(){const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}
export function passwordEnabled(E:AuthEnv){return typeof E.BETTER_AUTH_SECRET==='string'&&E.BETTER_AUTH_SECRET.length>=32}
export function auth(E:AuthEnv){if(!passwordEnabled(E))fail('邮箱登录暂未启用',503);return betterAuth({
 database:drizzleAdapter(drizzle(E.DB,{schema}),{provider:'sqlite',schema}),
 secret:E.BETTER_AUTH_SECRET,baseURL:AUTH_ORIGIN,basePath:'/api/auth',trustedOrigins:[AUTH_ORIGIN],
 emailAndPassword:{enabled:true,minPasswordLength:12,maxPasswordLength:128,autoSignIn:true,requireEmailVerification:false},
 account:{accountLinking:{enabled:false}},
 session:{expiresIn:7*24*60*60,updateAge:24*60*60,cookieCache:{enabled:false}},
 advanced:{useSecureCookies:true,cookiePrefix:'pkm',defaultCookieAttributes:{httpOnly:true,secure:true,sameSite:'lax',path:'/'},ipAddress:{ipAddressHeaders:['cf-connecting-ip']}},
 rateLimit:{enabled:true,storage:'database',window:60,max:30,customRules:{'/sign-in/email':{window:60,max:5}}},
 logger:{disabled:true}
})}
export function chatGPTIdentity(r:Request){const subject=r.headers.get('oai-authenticated-user-id');if(!subject)return null;let name='';try{if(r.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8')name=decodeURIComponent(r.headers.get('oai-authenticated-user-full-name')||'')}catch{}const mail=email(r.headers.get('oai-authenticated-user-email'));return {provider:'chatgpt',subject,email:mail,name:name||mail||'个人账户'}}
export async function identity(E:AuthEnv,r:Request){if(passwordEnabled(E)&&r.headers.get('cookie')){const s=await auth(E).api.getSession({headers:r.headers});if(s?.user)return {provider:'password',subject:s.user.id,email:email(s.user.email),name:s.user.name||s.user.email}}return chatGPTIdentity(r)}
export async function memberFor(E:AuthEnv,i:Identity|null){if(!i)return null;return E.DB.prepare('SELECT m.id,m.role,m.active FROM identities i JOIN members m ON m.id=i.member_id WHERE i.id=? AND m.active=1').bind(`${i.provider}:${i.subject}`).first<Member>()}
export async function resolveMember(E:AuthEnv,r:Request){const i=await identity(E,r);if(!i)return null;const m=await memberFor(E,i);return m?{...m,email:i.email,displayName:i.name,method:i.provider}:null}
function assertExpectedMember(r:Request,m:{id:string}){const expected=r.headers.get('x-pkm-user');if(expected&&expected!==m.id)fail('登录账户已变化，请刷新后重试',409)}
async function owner(E:AuthEnv,r:Request){const m=await resolveMember(E,r);if(m?.role!=='owner')fail('无权进行此操作',403);assertExpectedMember(r,m);return m}
async function attempt(E:AuthEnv,key:string,max=5,seconds=60){const now=Date.now(),window=Math.floor(now/(seconds*1000))*seconds*1000;await E.DB.prepare('DELETE FROM auth_attempts WHERE key IN (SELECT key FROM auth_attempts WHERE window<? LIMIT 100)').bind(now-86400000).run();const row=await E.DB.prepare('INSERT INTO auth_attempts(key,count,window) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window=excluded.window THEN count+1 ELSE 1 END,window=excluded.window RETURNING count').bind(key,window).first<{count:number}>();if(!row||row.count>max)fail('尝试次数过多，请稍后再试',429)}
async function inviteFor(E:AuthEnv,t:unknown){if(typeof t!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(t))fail('邀请无效或已失效',403);const row=await E.DB.prepare('SELECT * FROM invitations WHERE token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?').bind(await hash(t),Date.now()).first<Invitation>();if(!row)fail('邀请无效或已失效',403);return row}
async function grant(E:AuthEnv,invite:Invitation,i:Identity){const id='pkm_'+crypto.randomUUID(),now=Date.now();await E.DB.batch([
 E.DB.prepare('UPDATE invitations SET used_at=?,used_by=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?').bind(now,id,invite.id,now),
 E.DB.prepare("INSERT INTO members(id,role,active,created_at) SELECT ?,'member',1,? WHERE EXISTS(SELECT 1 FROM invitations WHERE id=? AND used_by=?)").bind(id,now,invite.id,id),
 E.DB.prepare('INSERT INTO identities(id,member_id,provider,subject,email) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE id=?)').bind(`${i.provider}:${i.subject}`,id,i.provider,i.subject,i.email,id)
 ]);const m=await memberFor(E,i);if(m?.id!==id)fail('邀请已被使用，请重新申请',403);return m}
async function currentMember(E:AuthEnv,r:Request){const i=await identity(E,r),m=await memberFor(E,i);if(!i||!m)fail('请先登录受邀账户',403);assertExpectedMember(r,m);return {i,m}}
function sessionResponse(result:Response){const h=new Headers(responseHeaders);h.set('Content-Type','application/json');for(const c of result.headers.getSetCookie())h.append('Set-Cookie',c);return new Response(JSON.stringify({success:true}),{headers:h})}
async function linkIdentity(E:AuthEnv,m:Member,i:Identity){await E.DB.prepare('INSERT OR IGNORE INTO identities(id,member_id,provider,subject,email) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE id=? AND active=1)').bind(`${i.provider}:${i.subject}`,m.id,i.provider,i.subject,i.email,m.id).run();const linked=await memberFor(E,i);if(linked?.id!==m.id)fail('此登录方式已属于另一份资料库，不能自动合并',409)}
async function provePassword(E:AuthEnv,r:Request,mail:string,password:unknown){if(typeof password!=='string'||password.length<1||password.length>128)fail('请输入密码');await attempt(E,'link-password:'+await hash(mail),5,300);const result=await auth(E).api.signInEmail({body:{email:mail,password},headers:r.headers,asResponse:true});if(!result.ok)throw Object.assign(new Error('密码验证失败'),{status:403,code:'invalid_password'});const d=await result.clone().json() as AuthReply;if(!d.user?.id||!d.token||email(d.user.email)!==mail)throw Object.assign(new Error('密码验证失败'),{status:403,code:'invalid_password'});return {result,user:d.user}}
export async function authRoutes(E:AuthEnv,r:Request):Promise<Response|null>{const path=new URL(r.url).pathname;
 if(path==='/api/login-config'&&r.method==='GET'){const c=chatGPTIdentity(r);const initialized=!!(await E.DB.prepare("SELECT value FROM auth_settings WHERE key='owner'").first());const init=OWNER_BOOTSTRAP_ENABLED&&!!c&&!initialized;return json({ownerInitialized:initialized,bootstrapEnabled:OWNER_BOOTSTRAP_ENABLED,passwordEnabled:passwordEnabled(E),chatgptSignInPath:'/signin-with-chatgpt?return_to=%2F',chatgptSignedIn:!!c,bootstrapAvailable:!!init})}
 if(path==='/api/account/login-methods'&&r.method==='GET'){
  const {i,m}=await currentMember(E,r);const rows=await E.DB.prepare('SELECT provider,email FROM identities WHERE member_id=?').bind(m.id).all();const candidate=chatGPTIdentity(r);const existing=i.provider==='chatgpt'?!!await E.DB.prepare('SELECT id FROM auth_user WHERE email=?').bind(i.email).first():true;
  return json({methods:rows.results,currentMethod:i.provider,email:i.email,passwordAccountExists:existing,chatgptCandidate:candidate?{subject:candidate.subject,email:candidate.email}:null,chatgptSignInPath:'/signin-with-chatgpt?return_to=%2F%23link-chatgpt'});
 }
 if(path==='/api/account/link-password'&&r.method==='POST'){
  strictOrigin(r);const {i,m}=await currentMember(E,r);if(i.provider!=='chatgpt')fail('请先使用 ChatGPT 登录后添加邮箱登录',409);const b=await body(r);if(b.confirmed!==true||!validEmail(i.email))fail('请确认将此登录方式绑定到当前资料库');
  const existing=await E.DB.prepare('SELECT id FROM auth_user WHERE email=?').bind(i.email).first();let result:Response,user:Account;
  if(existing){({result,user}=await provePassword(E,r,i.email,b.password))}else{
   if(typeof b.password!=='string'||b.password.length<12||b.password.length>128)fail('密码需要 12–128 位');await attempt(E,'link-password:'+await hash(i.email),5,300);
   result=await auth(E).api.signUpEmail({body:{email:i.email,password:b.password,name:i.name},headers:r.headers,asResponse:true});if(!result.ok)fail('无法添加邮箱登录，请稍后重试',400);const d=await result.clone().json() as AuthReply;if(!d.user?.id||!d.token)fail('账户创建未完成',503);user=d.user;
  }
  const real=await E.DB.prepare('SELECT id,email FROM auth_user WHERE id=?').bind(user.id).first<Account & {email_verified?:number}>();if(!real||email(real.email)!==i.email)fail('账户验证失败',503);
  await linkIdentity(E,m,{provider:'password',subject:real.id,email:i.email});return sessionResponse(result);
 }
 if(path==='/api/account/link-chatgpt'&&r.method==='POST'){
  strictOrigin(r);const {i,m}=await currentMember(E,r);if(i.provider!=='password')fail('请先使用邮箱密码登录后绑定 ChatGPT',409);const b=await body(r),candidate=chatGPTIdentity(r);if(!candidate)fail('请先验证 ChatGPT 账户',401);if(b.confirmed!==true||b.expectedChatgptId!==candidate.subject)fail('ChatGPT 账户已变化，请核对后重新确认',409);
  if(typeof b.password!=='string'||b.password.length<1||b.password.length>128)fail('请输入密码');await attempt(E,'link-password:'+await hash(i.email),5,300);const proof=await auth(E).api.verifyPassword({body:{password:b.password},headers:r.headers,asResponse:true});if(!proof.ok)throw Object.assign(new Error('密码验证失败'),{status:403,code:'invalid_password'});await linkIdentity(E,m,candidate);return json({success:true});
 }
 if(path.startsWith('/api/auth/')){
  if(path==='/api/auth/sign-out'&&r.method==='POST'&&!passwordEnabled(E)){strictOrigin(r);return json({success:true})}
  if(!['/api/auth/sign-in/email','/api/auth/sign-out'].includes(path)||r.method!=='POST')return json({error:'未找到接口'},404);
  strictOrigin(r);
  if(path==='/api/auth/sign-in/email'){await attempt(E,'login-global',100);const b=await body(r.clone() as Request);if(!validEmail(email(b.email)))return json({error:'邮箱或密码不正确'},401);await attempt(E,'login:'+await hash(email(b.email)),5);}
  const result=await auth(E).handler(r);const h=new Headers(result.headers);for(const [k,v]of Object.entries(responseHeaders))h.set(k,v);
  if(result.ok)return new Response(JSON.stringify({success:true}),{status:200,headers:h});
  return new Response(JSON.stringify({error:result.status===429?'尝试次数过多，请稍后再试':'邮箱或密码不正确'}),{status:result.status,headers:h});
 }
 if(path==='/api/owner/bootstrap'&&r.method==='POST'){
  strictOrigin(r);if(!OWNER_BOOTSTRAP_ENABLED)return json({error:'未找到接口'},404);const b=await body(r),i=chatGPTIdentity(r);if(!i||b.confirmed!==true)fail('请通过 ChatGPT 登录并确认',403);
  const now=Date.now();await E.DB.batch([
   E.DB.prepare("INSERT OR IGNORE INTO auth_settings(key,value) VALUES('owner',?)").bind(i.subject),
   E.DB.prepare("INSERT OR IGNORE INTO members(id,role,active,created_at) SELECT ?,'owner',1,? WHERE EXISTS(SELECT 1 FROM auth_settings WHERE key='owner' AND value=?)").bind(i.subject,now,i.subject),
   E.DB.prepare("INSERT OR IGNORE INTO identities(id,member_id,provider,subject,email) SELECT ?,?,'chatgpt',?,? WHERE EXISTS(SELECT 1 FROM auth_settings WHERE key='owner' AND value=?)").bind('chatgpt:'+i.subject,i.subject,i.subject,i.email,i.subject)
  ]);if((await memberFor(E,i))?.role!=='owner')fail('账户初始化已完成',403);return json({success:true});
 }
 if(path==='/api/register'&&r.method==='POST'){
  strictOrigin(r);await attempt(E,'register-global',100,300);const b=await body(r),mail=email(b.email);
  if(!validEmail(mail)||typeof b.password!=='string'||b.password.length<12||b.password.length>128)fail('请填写有效邮箱和 12–128 位密码');
  const invite=await inviteFor(E,b.inviteToken);await attempt(E,'register:'+await hash(mail),3,300);if(invite.email!==mail)fail('邮箱与邀请不匹配',403);
  const result=await auth(E).api.signUpEmail({body:{email:mail,password:b.password,name:typeof b.name==='string'?b.name.trim().slice(0,100)||mail:mail},headers:r.headers,asResponse:true});
  if(!result.ok)return json({error:'无法注册，请检查资料；已有账户请先登录再接受邀请'},400);
  const data=await result.clone().json() as AuthReply;if(!data.user?.id||!data.token)fail('注册未完成，请重试',503);
  const real=await E.DB.prepare('SELECT id,email,email_verified FROM auth_user WHERE id=?').bind(data.user.id).first<Account & {email_verified?:number}>();if(!real||email(real.email)!==mail||real.email_verified)fail('注册验证失败',503);
  await grant(E,invite,{provider:'password',subject:real.id,email:mail});
  const h=new Headers(responseHeaders);h.set('Content-Type','application/json');for(const cookie of result.headers.getSetCookie())h.append('Set-Cookie',cookie);return new Response(JSON.stringify({success:true}),{headers:h});
 }
 if(path==='/api/invitations/redeem'&&r.method==='POST'){
  strictOrigin(r);const b=await body(r),i=await identity(E,r);if(!i)fail('请先登录',401);await attempt(E,'redeem:'+await hash(`${i.provider}:${i.subject}`),5);
  if(await memberFor(E,i))return json({success:true});const invite=await inviteFor(E,b.inviteToken);if(i.email!==invite.email)fail('登录邮箱与邀请不匹配',403);await grant(E,invite,i);return json({success:true});
 }
 if(path==='/api/invitations'&&r.method==='GET'){await owner(E,r);const result=await E.DB.prepare('SELECT id,email,created_at AS createdAt,expires_at AS expiresAt,used_at AS usedAt,revoked_at AS revokedAt FROM invitations ORDER BY created_at DESC LIMIT 100').all();return json({invitations:result.results})}
 if(path==='/api/invitations'&&r.method==='POST'){
  strictOrigin(r);const m=await owner(E,r),b=await body(r),mail=email(b.email);if(b.confirmed!==true||!validEmail(mail))fail('请填写有效邮箱并确认授予访问权限');await attempt(E,'invite:'+m.id,10,3600);
  const raw=token(),now=Date.now(),expires=now+48*3600000,id=crypto.randomUUID();await E.DB.prepare('INSERT INTO invitations(id,token_hash,email,created_at,expires_at,created_by) VALUES(?,?,?,?,?,?)').bind(id,await hash(raw),mail,now,expires,m.id).run();return json({id,email:mail,url:AUTH_ORIGIN+'/#invite='+raw,expiresAt:expires});
 }
 if(path==='/api/invitations/revoke'&&r.method==='POST'){strictOrigin(r);await owner(E,r);const b=await body(r);if(typeof b.id!=='string')fail('邀请无效');await E.DB.prepare('UPDATE invitations SET revoked_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL').bind(Date.now(),b.id).run();return json({success:true})}
 return null;
}
