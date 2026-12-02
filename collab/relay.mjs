// Transport-only coordinator. It owns no database credentials or durable user data.
export class RelayHub {
 constructor(rpc,{maxConnections=200}={}){this.rpc=rpc;this.rooms=new Map();this.maxConnections=maxConnections;this.connections=0;this.polling=false}
 room(id){let room=this.rooms.get(id);if(!room){room={id,clients:new Set(),queue:Promise.resolve(),pending:0};this.rooms.set(id,room)}return room}
 serial(room,work){if(room.pending>=32)throw Object.assign(Error('同步繁忙，请稍后重试'),{status:429});room.pending++;const result=room.queue.then(work,work);room.queue=result.catch(()=>{}).finally(()=>{room.pending--});return result}
 send(client,data){if(client.closed)return;try{client.ws.send(JSON.stringify(data))}catch{this.close(client,1013,'连接中断')}}
 close(client,code=4003,reason='权限已撤销'){if(client.closed)return;client.closed=true;try{client.ws.close(code,reason)}catch{}this.remove(client)}
 remove(client){const room=this.rooms.get(client.board);if(room?.clients.delete(client)){this.connections--;this.presence(room);if(!room.clients.size&&!room.pending)this.rooms.delete(room.id)}}
 async permitted(client,write=false){try{const b=await this.rpc('access',client.board,client.member,{write});if(client.closed)return null;if(client.role!==b.role){client.role=b.role;this.send(client,{type:'role',role:b.role})}client.checkedAt=Date.now();return b}catch(e){this.close(client,[401,403,404].includes(e.status)?4003:1013,[401,403,404].includes(e.status)?'权限已撤销':'存储暂不可用');return null}}
 async connect(ws,claims){const room=this.room(claims.board);const client={ws,board:claims.board,member:claims.member,name:String(claims.name||'成员').slice(0,80),connection:crypto.randomUUID(),role:null,revision:-1,closed:false,lastCursor:0,checkedAt:0};ws.data.client=client;
  return this.serial(room,async()=>{if(room.clients.size>=20||this.connections>=this.maxConnections){this.close(client,1013,'连接数已达上限');return}
   const b=await this.permitted(client);if(!b)return;if(b.aclVersion!==claims.acl){this.close(client,4003,'共享权限已变化，请重新连接');return}
   room.clients.add(client);this.connections++;await this.snapshot(client);this.presence(room);
  });
 }
 presence(room){const members=[...room.clients].filter(c=>!c.closed).map(c=>({connection:c.connection,name:c.name}));for(const client of room.clients)this.send(client,{type:'presence',members})}
 async snapshot(client){try{const saved=await this.rpc('scene',client.board,client.member);if(client.closed||saved.revision<client.revision)return;client.role=saved.role;client.revision=saved.revision;this.send(client,{type:'snapshot',...saved})}catch(e){this.close(client,[401,403,404].includes(e.status)?4003:1013,'连接需要重新验证')}}
 async broadcast(room,except,saved){await Promise.all([...room.clients].filter(c=>c!==except).map(async c=>{const b=await this.permitted(c);if(!b)return;if(b.revision!==saved.revision){await this.snapshot(c);return}if(c.revision>saved.revision)return;c.revision=saved.revision;this.send(c,{type:'snapshot',...b,scene:saved.scene})}))}
 async update(board,member,input,client=null){const room=this.room(board);return this.serial(room,async()=>{try{const saved=await this.rpc('update',board,member,input);if(client){client.revision=Math.max(client.revision,saved.revision);this.send(client,{type:'ack',requestId:input.requestId,...saved})}await this.broadcast(room,client,saved);return saved}finally{if(!room.clients.size)this.rooms.delete(board)}})}
 async message(ws,raw){const c=ws.data.client;if(!c||c.closed)return;
  try{if(typeof raw!=='string'||new TextEncoder().encode(raw).byteLength>2*1024*1024)throw Object.assign(Error('消息过大'),{status:413});const input=JSON.parse(raw),room=this.rooms.get(c.board);if(!room)return;
   if(input.type==='cursor'){const p=input.pointer,now=Date.now();if(now-c.lastCursor<50||!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;c.lastCursor=now;if(now-c.checkedAt>2000&&!await this.permitted(c))return;for(const other of room.clients)if(other!==c&&now-other.checkedAt<3000)this.send(other,{type:'cursor',connection:c.connection,name:c.name,pointer:{x:p.x,y:p.y},selectedElementIds:{}});return}
   if(!await this.permitted(c,input.type==='update'))return;
   if(input.type==='ping'){this.send(c,{type:'pong'});return}
   if(input.type!=='update')throw Error('消息类型无效');await this.update(c.board,c.member,input.payload,c);
  }catch(e){if([401,403,404].includes(e.status)){this.close(c);return}this.send(c,{type:'error',error:e.status&&e.status<500?e.message:'同步失败，未确认内容保留在本地'})}
 }
 async check(board){const room=this.rooms.get(board);if(!room)return;await Promise.all([...room.clients].map(async c=>{const b=await this.permitted(c);if(b&&b.revision>c.revision)await this.snapshot(c)}));this.presence(room)}
 async poll(){if(this.polling)return;this.polling=true;try{for(const id of this.rooms.keys())await this.check(id)}finally{this.polling=false}}
 shutdown(){for(const room of this.rooms.values())for(const c of [...room.clients])this.close(c,1012,'服务重新启动')}
}
