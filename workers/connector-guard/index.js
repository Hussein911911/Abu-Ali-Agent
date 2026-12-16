// Private service-binding Worker. No public route or workers.dev endpoint.
export default {async fetch(request,env){
 if(request.method!=='POST')return Response.json({error:'METHOD_NOT_ALLOWED'},{status:405});
 const body=await request.json();
 if(typeof body.uid!=='string'||!body.uid)return Response.json({error:'INVALID_OWNER'},{status:400});
 return env.APPROVALS.get(env.APPROVALS.idFromName(body.uid)).fetch(request.url,{method:'POST',body:JSON.stringify(body)});
}};
export class ConnectorApprovals {
 constructor(state){this.state=state;}
 async fetch(request){
  const action=new URL(request.url).pathname.slice(1),body=await request.json(),now=Date.now();
  if(action==='prepare'){
   const id=crypto.randomUUID(),record={...body.record,uid:body.uid,expiresAt:now+300000,confirmed:false};
   if(JSON.stringify(record).length>400000)return Response.json({error:'OPERATION_TOO_LARGE'},{status:413});
   const pending=await this.state.storage.list({limit:21});
   if(pending.size>=20)return Response.json({error:'TOO_MANY_PENDING_CONFIRMATIONS'},{status:429});
   await this.state.storage.put(id,record);
   const alarm=await this.state.storage.getAlarm();await this.state.storage.setAlarm(Math.min(alarm||Infinity,now+310000));
   return Response.json({id,expiresAt:record.expiresAt});
  }
  if(!/^[a-f0-9-]{36}$/.test(body.id||''))return Response.json({error:'CONFIRMATION_REQUIRED'},{status:403});
  return this.state.storage.transaction(async tx=>{
   const record=await tx.get(body.id);
   if(!record||record.uid!==body.uid||record.expiresAt<=now)return Response.json({error:'CONFIRMATION_EXPIRED'},{status:403});
   if(action==='lookup')return Response.json(record);
   if(action==='confirm'){record.confirmed=true;await tx.put(body.id,record);return Response.json({confirmed:true});}
   if(action==='consume'&&record.confirmed){await tx.delete(body.id);return Response.json(record);}
   return Response.json({error:'CONFIRMATION_REQUIRED'},{status:403});
  });
 }
 async alarm(){
  const records=await this.state.storage.list();let next=Infinity;
  for(const [id,record]of records){if(record.expiresAt<=Date.now())await this.state.storage.delete(id);else next=Math.min(next,record.expiresAt);}
  if(Number.isFinite(next))await this.state.storage.setAlarm(next+1000);
 }
}
