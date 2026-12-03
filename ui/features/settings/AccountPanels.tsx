import {renderPanel} from '../../core/react-panel';
type Provider='chatgpt'|'password';
type LoginMethods={methods:{provider:Provider;email:string}[];currentMethod:Provider;chatgptCandidate:unknown;chatgptSignInPath:string};
type AccountProps={data:LoginMethods|null;loading:boolean;busy:boolean;onLink:(provider:Provider)=>void;canNavigate:()=>boolean};
export function AccountMethods({data,loading,busy,onLink,canNavigate}:AccountProps){
 if(loading)return <p className="hint" role="status">正在读取登录方式…</p>;
 if(!data)return null;
 const linked=new Set(data.methods.map(method=>method.provider)),showAction=(data.currentMethod==='chatgpt'&&!linked.has('password'))||(data.currentMethod==='password'&&!linked.has('chatgpt'));
 return <>{(['chatgpt','password'] as const).map(provider=>{const method=data.methods.find(item=>item.provider===provider);return <div key={provider} className="account-login-method"><div><span>{provider==='password'?'邮箱和密码':'ChatGPT'}</span>{method?.email&&<p className="hint">{method.email}</p>}</div><span className="pill">{method?'已关联':'未关联'}</span></div>})}{showAction&&<div className="account-login-actions">
 {data.currentMethod==='chatgpt'&&!linked.has('password')&&<button type="button" className="outline" disabled={busy} onClick={()=>onLink('password')}>添加邮箱和密码</button>}
 {data.currentMethod==='password'&&!linked.has('chatgpt')&&(data.chatgptCandidate?<button type="button" className="outline" disabled={busy} onClick={()=>onLink('chatgpt')}>关联 ChatGPT</button>:<a className="outline" id="linkChatgptSignIn" href={data.chatgptSignInPath} target="_top" aria-disabled={busy} onClick={event=>{if(busy||!canNavigate())event.preventDefault()}}>关联 ChatGPT</a>)}
 </div>}</>;
}
type Invitation={id:string;email:string;expiresAt:string;status?:string;revokedAt?:string|null;usedAt?:string|null;redeemedAt?:string|null};
type InvitationProps={invitations:Invitation[];busy:boolean;status:(invitation:Invitation)=>string;formatTime:(value:string)=>string;onRevoke:(invitation:Invitation)=>void};
export function InvitationList({invitations,busy,status,formatTime,onRevoke}:InvitationProps){
 if(!invitations.length)return <p className="invitation-list-empty">暂无邀请</p>;
 return <>{invitations.map(invitation=>{const label=status(invitation);return <div key={invitation.id} className="invitation-record"><div className="invitation-record-info"><div className="invitation-record-email">{invitation.email}</div><p className="hint">{label} · {formatTime(invitation.expiresAt)} 到期</p></div>{label==='待接受'&&<button type="button" className="outline" disabled={busy} onClick={()=>onRevoke(invitation)}>撤销</button>}</div>})}</>;
}
export function mountAccountMethods(host:HTMLElement,props:AccountProps){return renderPanel(host,current=><AccountMethods {...props} onLink={provider=>{if(current())props.onLink(provider)}} canNavigate={()=>current()&&props.canNavigate()}/>)}
export function mountInvitations(host:HTMLElement,props:InvitationProps){host.setAttribute('aria-busy',String(props.busy));return renderPanel(host,current=><InvitationList {...props} onRevoke={invitation=>{if(current())props.onRevoke(invitation)}}/>)}
