import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { mkdtemp,readFile,rm,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyState } from './lib/pkm.mjs';
const origin='https://knowledge-atlas-lab.wangyijun10086.chatgpt.site';
const password='LocalOnly-TestPassword-42!';
// All identities, passwords, invitations, and data are isolated local fixtures. No production grants.
async function fixture(bootstrap=true){const tmp=await mkdtemp(join(tmpdir(),'pkm-auth-'));await build({stdin:{contents:"import { handle } from './lib/api.ts';export default {fetch:handle}",resolveDir:process.cwd(),sourcefile:'entry.ts',loader:'ts'},plugins:[{name:'isolated-bootstrap-fixture',setup(b){b.onLoad({filter:/auth-config\.ts$/},async args=>({contents:(await readFile(args.path,'utf8')).replace('OWNER_BOOTSTRAP_ENABLED = false','OWNER_BOOTSTRAP_ENABLED = '+bootstrap),loader:'ts'}))}}],bundle:true,platform:'node',format:'esm',external:['cloudflare:workers','node:*'],outfile:join(tmp,'worker.mjs')});const mf=new Miniflare({modules:[{type:'ESModule',path:join(tmp,'worker.mjs'),contents:await readFile(join(tmp,'worker.mjs'),'utf8')}],modulesRoot:tmp,d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{BETTER_AUTH_SECRET:'isolated-test-secret-never-used-in-production-123456'},compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']});const db=await mf.getD1Database('DB');for(const f of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())for(const s of (await readFile('drizzle/'+f,'utf8')).split('--> statement-breakpoint'))if(s.trim())await db.prepare(s.trim()).run();const call=(path,method='GET',body,headers={})=>mf.dispatchFetch(origin+path,{method,headers:{'content-type':'application/json',...(method!=='GET'?{origin}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});return{db,call,close:async()=>{await mf.dispose();await rm(tmp,{recursive:true,force:true})}}}
const chat=(id,email)=>({'oai-authenticated-user-id':id,'oai-authenticated-user-email':email});
const cookie=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
async function owner(f){const h=chat('existing-owner','owner@example.test');assert.equal((await f.call('/api/owner/bootstrap','POST',{confirmed:true},h)).status,200);return h}
async function invite(f,h,email){const r=await f.call('/api/invitations','POST',{email,confirmed:true},h);assert.equal(r.status,200,await r.clone().text());return (await r.json()).url.split('#invite=')[1]}
test('real D1: private bootstrap, membership, invitation lifetime and authorization',async()=>{const f=await fixture();try{
for(const p of ['/api/state','/api/providers','/api/attachments/foreign','/api/session'])assert.equal((await f.call(p)).status,401,p);
const foreign=chat('stranger','stranger@example.test');for(const p of ['/api/state','/api/providers','/api/attachments/foreign','/api/session'])assert.equal((await f.call(p,'GET',undefined,foreign)).status,403,p);
assert.equal((await f.call('/api/owner/bootstrap','POST',{confirmed:true})).status,403);
const h=await owner(f);assert.equal((await f.call('/api/owner/bootstrap','POST',{confirmed:true},foreign)).status,403);
assert.equal((await (await f.call('/api/session','GET',undefined,h)).json()).user.id,'existing-owner');
assert.equal((await f.call('/api/invitations','GET',undefined,foreign)).status,403);
assert.equal((await f.call('/api/invitations','POST',{email:'a@example.test',confirmed:true},{...h,origin:'https://evil.test'})).status,403);
const t=await invite(f,h,'invitee@example.test');assert.equal((await f.call('/api/invitations/redeem','POST',{inviteToken:t},foreign)).status,403);
const ih=chat('invited-chatgpt','invitee@example.test');assert.equal((await f.call('/api/invitations/redeem','POST',{inviteToken:t},ih)).status,200);
assert.equal((await f.call('/api/state','GET',undefined,ih)).status,200);
assert.equal((await f.call('/api/invitations','GET',undefined,ih)).status,403);
assert.equal((await f.call('/api/invitations/redeem','POST',{inviteToken:t},chat('second','invitee@example.test'))).status,403);
const list=await(await f.call('/api/invitations','GET',undefined,h)).json();assert.ok(!JSON.stringify(list).includes(t));assert.ok(list.invitations[0].usedAt);
const expired=await invite(f,h,'expired@example.test');await f.db.prepare('UPDATE invitations SET expires_at=0 WHERE email=?').bind('expired@example.test').run();assert.equal((await f.call('/api/invitations/redeem','POST',{inviteToken:expired},chat('expired','expired@example.test'))).status,403);
const revoked=await invite(f,h,'revoked@example.test');const row=await f.db.prepare('SELECT id FROM invitations WHERE email=?').bind('revoked@example.test').first();await f.call('/api/invitations/revoke','POST',{id:row.id},h);assert.equal((await f.call('/api/invitations/redeem','POST',{inviteToken:revoked},chat('revoked','revoked@example.test'))).status,403);
}finally{await f.close()}});
test('real Better Auth/D1: password alone, cookie security, no automatic linking, logout and CSRF',async()=>{const f=await fixture();try{
const h=await owner(f);const t=await invite(f,h,'password@example.test');
assert.equal((await f.call('/api/auth/sign-up/email','POST',{email:'password@example.test',password,name:'P'})).status,404);
for(const p of ['/api/auth/change-email','/api/auth/link-social','/api/auth/set-password','/api/auth/update-user','/api/auth/sign-up/email/'])assert.equal((await f.call(p,'POST',{})).status,404);
const r=await f.call('/api/register','POST',{email:'password@example.test',password,name:'Password User',inviteToken:t});assert.equal(r.status,200,await r.clone().text());const c=cookie(r);assert.match(c,/pkm/);for(const sc of r.headers.getSetCookie()){assert.match(sc,/HttpOnly/i);assert.match(sc,/Secure/i);assert.match(sc,/SameSite=Lax/i)}assert.deepEqual(await r.json(),{success:true});
const ph={cookie:c};const s=await(await f.call('/api/session','GET',undefined,ph)).json();assert.equal(s.user.method,'password');assert.equal(s.user.email,'password@example.test');assert.ok(s.user.id.startsWith('pkm_'));
const stored=await f.db.prepare('SELECT email_verified FROM auth_user WHERE email=?').bind('password@example.test').first();assert.equal(stored.email_verified,0);
assert.equal((await f.call('/api/state','GET',undefined,chat('same-email-chatgpt','password@example.test'))).status,403);
assert.equal((await(await f.call('/api/session','GET',undefined,{...h,...ph})).json()).user.id,s.user.id);
const state=emptyState();state.collections=[{id:'mine',name:'Private'}];assert.equal((await f.call('/api/state','PUT',{state,revision:0},ph)).status,200);assert.equal((await(await f.call('/api/state','GET',undefined,h)).json()).state.collections.length,0);
assert.equal((await f.call('/api/state','PUT',{state,revision:1},{...ph,origin:'https://evil.test'})).status,403);
assert.equal((await f.call('/api/state','PUT',{state,revision:1},{...ph,'x-pkm-user':'other'})).status,409);
const out=await f.call('/api/auth/sign-out','POST',{},ph);assert.equal(out.status,200);assert.equal((await f.call('/api/state','GET',undefined,ph)).status,401);
const bad=await f.call('/api/auth/sign-in/email','POST',{email:'password@example.test',password:'wrong'},{});assert.equal(bad.status,401);
const login=await f.call('/api/auth/sign-in/email','POST',{email:'password@example.test',password},{});assert.equal(login.status,200,await login.clone().text());assert.deepEqual(await login.json(),{success:true});assert.equal((await f.call('/api/state','GET',undefined,{cookie:cookie(login)})).status,200);
assert.equal((await f.call('/api/auth/sign-in/email','POST',{email:'password@example.test',password},{origin:'https://evil.test'})).status,403);
}finally{await f.close()}});
test('real D1: concurrent redemption is single use and persistent account rate limit',async()=>{const f=await fixture();try{const h=await owner(f);const t=await invite(f,h,'race@example.test');const rs=await Promise.all(['racer1','racer2'].map(id=>f.call('/api/invitations/redeem','POST',{inviteToken:t},chat(id,'race@example.test'))));assert.deepEqual(rs.map(r=>r.status).sort(),[200,403]);const n=await f.db.prepare("SELECT count(*) AS n FROM members WHERE role='member'").first();assert.equal(n.n,1);for(let i=0;i<6;i++){const r=await f.call('/api/auth/sign-in/email','POST',{email:'guess@example.test',password:'not-valid-password'});if(i===5)assert.equal(r.status,429)}
}finally{await f.close()}});
test('real D1: missing Origin, inactive membership, protected attachments/providers and failed claim recovery',async()=>{const f=await fixture();try{
 const h=await owner(f),t=await invite(f,h,'recovery@example.test');
 // Force only the invitation claim to fail after Better Auth creates its user/session.
 await f.db.prepare("CREATE TRIGGER reject_test_claim BEFORE UPDATE OF used_at ON invitations WHEN NEW.email='recovery@example.test' BEGIN SELECT RAISE(IGNORE); END").run();
 const failed=await f.call('/api/register','POST',{email:'recovery@example.test',password,name:'Recovery',inviteToken:t});assert.equal(failed.status,403);assert.equal(failed.headers.getSetCookie().length,0);
 await f.db.prepare('DROP TRIGGER reject_test_claim').run();
 const login=await f.call('/api/auth/sign-in/email','POST',{email:'recovery@example.test',password});assert.equal(login.status,200);const ph={cookie:cookie(login)};
 assert.equal((await f.call('/api/state','GET',undefined,ph)).status,403);
 assert.equal((await f.call('/api/invitations/redeem','POST',{inviteToken:t},ph)).status,200);
 const missing=await f.call('/api/state','PUT',{state:emptyState(),revision:0},{...ph,origin:''});assert.equal(missing.status,403);
 const state=emptyState();state.items=[{id:'paper',title:'Private attachment',tags:[],collectionIds:[],links:[],versions:[],attachments:[]}];assert.equal((await f.call('/api/state','PUT',{state,revision:0},ph)).status,200);
 const file=await f.call('/api/attachments?itemId=paper','POST','content',ph);assert.equal(file.status,200);const id=(await file.json()).attachment.id;
 assert.equal((await f.call('/api/attachments/'+id,'GET',undefined,ph)).status,200);assert.equal((await f.call('/api/attachments/'+id,'GET',undefined,h)).status,404);
 const s=await(await f.call('/api/session','GET',undefined,ph)).json();await f.db.prepare('INSERT INTO ai_providers(id,owner,name,base_url,model,protocol,encrypted_key,active,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind('private-provider',s.user.id,'Private provider','https://api.example.test/v1','model','openai','local-only-not-a-real-key',1,new Date().toISOString()).run();
 assert.ok(!JSON.stringify(await(await f.call('/api/providers','GET',undefined,h)).json()).includes('private-provider'));
 await f.db.prepare('UPDATE members SET active=0 WHERE id=?').bind(s.user.id).run();for(const p of ['/api/session','/api/state','/api/providers','/api/attachments/'+id])assert.equal((await f.call(p,'GET',undefined,ph)).status,403);
 const dead=await invite(f,h,'dead@example.test');await f.db.prepare("UPDATE invitations SET revoked_at=1 WHERE email='dead@example.test'").run();assert.equal((await f.call('/api/register','POST',{email:'dead@example.test',password,inviteToken:dead})).status,403);
 assert.equal(await f.db.prepare("SELECT id FROM auth_user WHERE email='dead@example.test'").first(),null);
}finally{await f.close()}});

test('public build closes bootstrap even with a trusted but uninvited identity',async()=>{const f=await fixture(false);try{const h=chat('would-be-owner','owner@example.test');assert.equal((await f.call('/api/owner/bootstrap','POST',{confirmed:true},h)).status,404);const cfg=await(await f.call('/api/login-config','GET',undefined,h)).json();assert.equal(cfg.bootstrapEnabled,false);assert.equal(cfg.bootstrapAvailable,false);assert.equal(cfg.ownerInitialized,false);assert.equal((await f.call('/api/state','GET',undefined,h)).status,403);assert.equal((await f.db.prepare('SELECT count(*) AS n FROM members').first()).n,0)}finally{await f.close()}});
test('explicit linking: owner adds password and both identities enter the original library',async()=>{const f=await fixture();try{const h=await owner(f);const before=await(await f.call('/api/account/login-methods','GET',undefined,h)).json();assert.equal(before.currentMethod,'chatgpt');assert.equal(before.passwordAccountExists,false);assert.deepEqual(before.methods.map(x=>x.provider),['chatgpt']);
assert.equal((await f.call('/api/account/link-password','POST',{password,confirmed:false},h)).status,400);
assert.equal((await f.call('/api/account/link-password','POST',{password,confirmed:true},{...h,origin:'https://evil.test'})).status,403);
assert.equal((await f.call('/api/account/link-password','POST',{password,confirmed:true},{...h,'x-pkm-user':'wrong'})).status,409);
const linked=await f.call('/api/account/link-password','POST',{password,confirmed:true},h);assert.equal(linked.status,200,await linked.clone().text());const ph={cookie:cookie(linked)};
const own=await(await f.call('/api/session','GET',undefined,ph)).json();assert.equal(own.user.id,'existing-owner');assert.equal(own.user.role,'owner');assert.equal(own.user.method,'password');
const state=emptyState();state.collections=[{id:'shared',name:'Original owner library'}];assert.equal((await f.call('/api/state','PUT',{state,revision:0},ph)).status,200);assert.equal((await(await f.call('/api/state','GET',undefined,h)).json()).state.collections[0].name,'Original owner library');
const methods=await(await f.call('/api/account/login-methods','GET',undefined,ph)).json();assert.deepEqual(methods.methods.map(x=>x.provider).sort(),['chatgpt','password']);
await f.call('/api/auth/sign-out','POST',{},ph);const login=await f.call('/api/auth/sign-in/email','POST',{email:'owner@example.test',password});assert.equal(login.status,200);assert.equal((await(await f.call('/api/session','GET',undefined,{cookie:cookie(login)})).json()).user.id,'existing-owner');
}finally{await f.close()}});
test('explicit linking: password reauthentication pins ChatGPT identity and refuses merging libraries',async()=>{const f=await fixture();try{const h=await owner(f),t=await invite(f,h,'linked@example.test');const reg=await f.call('/api/register','POST',{email:'linked@example.test',password,inviteToken:t});const ph={cookie:cookie(reg)};const s=await(await f.call('/api/session','GET',undefined,ph)).json();const both={...ph,...chat('new-chatgpt','different@example.test')};
assert.equal((await f.call('/api/account/link-chatgpt','POST',{password,confirmed:true,expectedChatgptId:'changed'},both)).status,409);
const wrong=await f.call('/api/account/link-chatgpt','POST',{password:'wrong',confirmed:true,expectedChatgptId:'new-chatgpt'},both);assert.equal(wrong.status,403);assert.equal((await wrong.json()).code,'invalid_password');
const countBefore=(await f.db.prepare('SELECT count(*) AS n FROM auth_session').first()).n;assert.equal((await f.call('/api/account/link-chatgpt','POST',{password,confirmed:true,expectedChatgptId:'new-chatgpt'},both)).status,200);assert.equal((await f.db.prepare('SELECT count(*) AS n FROM auth_session').first()).n,countBefore);
assert.equal((await(await f.call('/api/session','GET',undefined,chat('new-chatgpt','different@example.test'))).json()).user.id,s.user.id);
assert.equal((await f.call('/api/account/link-chatgpt','POST',{password,confirmed:true,expectedChatgptId:'existing-owner'},{...ph,...h})).status,409);
assert.equal((await(await f.call('/api/session','GET',undefined,h)).json()).user.id,'existing-owner');
// Creating a separate invited password identity with the owner's email does not authorize a merge.
const ot=await invite(f,h,'owner@example.test'),oreg=await f.call('/api/register','POST',{email:'owner@example.test',password,inviteToken:ot});assert.equal(oreg.status,200);
const denied=await f.call('/api/account/link-password','POST',{password,confirmed:true},h);assert.equal(denied.status,409);assert.equal(denied.headers.getSetCookie().length,0);
assert.notEqual((await(await f.call('/api/session','GET',undefined,{cookie:cookie(oreg)})).json()).user.id,'existing-owner');
}finally{await f.close()}});
test('explicit linking: concurrent members cannot take the same ChatGPT identity',async()=>{const f=await fixture();try{const h=await owner(f),sessions=[];for(const mail of ['race-link-a@example.test','race-link-b@example.test']){const t=await invite(f,h,mail),r=await f.call('/api/register','POST',{email:mail,password,inviteToken:t});assert.equal(r.status,200);sessions.push({cookie:cookie(r),...chat('single-candidate','candidate@example.test')})}const results=await Promise.all(sessions.map(headers=>f.call('/api/account/link-chatgpt','POST',{password,confirmed:true,expectedChatgptId:'single-candidate'},headers)));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const n=await f.db.prepare("SELECT count(*) AS n FROM identities WHERE id='chatgpt:single-candidate'").first();assert.equal(n.n,1);const winner=await(await f.call('/api/session','GET',undefined,sessions[results.findIndex(r=>r.status===200)])).json();const entered=await(await f.call('/api/session','GET',undefined,chat('single-candidate','candidate@example.test'))).json();assert.equal(entered.user.id,winner.user.id)}finally{await f.close()}});
