import {connectorOperation} from './connector-operations.js';
import {confirmationRPC} from './connector-confirmations.js';
const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const tokenOK=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{40,256}$/.test(value)&&!/^[a-f0-9]+$/i.test(value);
const resourceCodes=new Set(['CLOUDFLARE_TOKEN_PERMISSIONS_REQUIRED','CLOUDFLARE_RATE_LIMITED','CLOUDFLARE_RESOURCE_NOT_FOUND','CLOUDFLARE_API_FAILED','CLOUDFLARE_INVALID_RESPONSE','CLOUDFLARE_UNAVAILABLE','CLOUDFLARE_TIMEOUT','CLOUDFLARE_REDIRECT_DENIED']);
const resourceError=(resource,error)=>({resource,code:resourceCodes.has(error?.message)?error.message:'CLOUDFLARE_API_FAILED',httpStatus:Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:502,...(Number.isInteger(error?.upstreamStatus)&&error.upstreamStatus>=100&&error.upstreamStatus<=599?{upstreamStatus:error.upstreamStatus}:{})});
const accountOK=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const nameOK=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(v);
const safeDeployment=d=>({id:d.id,status:d.latest_stage?.status||'unknown',stage:['queued','initialize','clone_repo','build','deploy'].includes(d.latest_stage?.name)?d.latest_stage.name:'unknown',branch:d.deployment_trigger?.metadata?.branch||'',commit:d.deployment_trigger?.metadata?.commit_hash||'',created_at:d.created_on||null});

/** Credential vault is encrypted with SESSION_SECRET and owner/workspace scoped.
 * Never return upstream objects: project/env responses may contain secret values.
 */
export async function cloudflareConnector({request,env,uid,helpers}){
 const url=new URL(request.url),match=url.pathname.match(/^\/api\/connectors\/cloudflare\/(connect|status|accounts|resources|select|read|disconnect|prepare|confirm|execute)$/);
 if(!match)return null;
 const {json,seal,upstream,bodyJSON,publicKey}=helpers,action=match[1],workspaceId=url.searchParams.get('workspaceId')||'primary';
 const studioJWT=request.headers.get('Authorization');
 const reply=(data,status=200)=>json(data,status);
 try{
  if(!uid)throw bad('AUTH_REQUIRED',401);
  if(!/^(?:primary|[a-f0-9-]{36})$/.test(workspaceId))throw bad('INVALID_WORKSPACE');
  if(!['GET','POST'].includes(request.method))throw bad('METHOD_NOT_ALLOWED',405);
  if(request.method==='POST'&&request.headers.get('Origin')!==url.origin)throw bad('ORIGIN_DENIED',403);
  const get=['status','accounts','resources','read'].includes(action);
  if(request.method!==(get?'GET':'POST'))throw bad('METHOD_NOT_ALLOWED',405);
  const studio=async(method,body)=>{
   const origin=new URL(String(env.SUPABASE_URL||'').replace(/\/+$/,'').replace(/\/(?:rest|auth|storage)\/v1$/,''));
   if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash||!publicKey(env.SUPABASE_ANON_KEY||''))throw bad('CLOUDFLARE_VAULT_UNAVAILABLE',503);
   const query=new URLSearchParams({user_id:'eq.'+uid,workspace_id:'eq.'+workspaceId,...(method==='GET'?{select:'encrypted_session',limit:'1'}:{})});
   const res=await upstream(origin.origin+'/rest/v1/studio_cloudflare_connections?'+query,{method,headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:studioJWT,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},...(body?{body:JSON.stringify(body)}:{})},15000,'CONNECTOR_VAULT');
   if(!res.ok){await res.body?.cancel();throw bad('CLOUDFLARE_VAULT_UNAVAILABLE',503);}
   return method==='GET'?res.json():null;
  };
  let session;
  const environmentSession = stored => {
   const access=typeof env.CLOUDFLARE_API_TOKEN==='string'?env.CLOUDFLARE_API_TOKEN.trim():'';
   if(!access)return null;
   if(!tokenOK(access))throw bad('CLOUDFLARE_SERVER_TOKEN_INVALID',503);
   const configuredAccount=typeof env.CLOUDFLARE_ACCOUNT_ID==='string'?env.CLOUDFLARE_ACCOUNT_ID.trim():'';
   if(configuredAccount&&!accountOK(configuredAccount))throw bad('CLOUDFLARE_SERVER_ACCOUNT_INVALID',503);
   const accountId=configuredAccount||stored?.accountId||null;
   return {provider:'cloudflare',uid,workspaceId,source:'server_env',access,accountId,
    selected:stored?.accountId===accountId?stored.selected:null,exp:Date.now()+90*86400000};
  };
  const load=async()=>{
   const rows=await studio('GET');
   if(!rows?.[0])return environmentSession();
   let stored;try{stored=await seal(env,rows[0].encrypted_session,true);}catch{throw bad('CLOUDFLARE_RECONNECT_REQUIRED',401);}
   if(stored.provider!=='cloudflare'||stored.uid!==uid||stored.workspaceId!==workspaceId||!accountOK(stored.accountId))throw bad('CLOUDFLARE_RECONNECT_REQUIRED',403);
   if(stored.source==='server_env')return environmentSession(stored);
   // A saved personal token wins. Never silently switch credentials on error.
   if(!tokenOK(stored.access))throw bad('CLOUDFLARE_RECONNECT_REQUIRED',403);
   return {...stored,source:'user_token'};
  };
  const save=async s=>{
   // Environment credentials NEVER enter the vault, even encrypted. Only the
   // owner/workspace/account/selection marker is durable in this mode.
   const value=s.source==='server_env'?{provider:s.provider,uid,workspaceId,source:'server_env',accountId:s.accountId,selected:s.selected,exp:s.exp}:s;
   return studio('POST',{user_id:uid,workspace_id:workspaceId,encrypted_session:await seal(env,value),updated_at:new Date().toISOString()});
  };
  const cf=async(path,method='GET',body)=>{
   const res=await upstream('https://api.cloudflare.com/client/v4'+path,{method,headers:{Authorization:'Bearer '+session.access,...(body?{}:{'Content-Type':'application/json'})},...(body?{body}:{})},25000,'CLOUDFLARE');
   if(!res.ok){await res.body?.cancel();const code=res.status===401||res.status===403?'CLOUDFLARE_TOKEN_PERMISSIONS_REQUIRED':res.status===429?'CLOUDFLARE_RATE_LIMITED':res.status===404?'CLOUDFLARE_RESOURCE_NOT_FOUND':'CLOUDFLARE_API_FAILED';throw Object.assign(bad(code,res.status===401||res.status===403?403:res.status===429?429:502),{upstreamStatus:res.status});}
   let result;try{result=await res.json();}catch{throw Object.assign(bad('CLOUDFLARE_INVALID_RESPONSE',502),{upstreamStatus:res.status});}
   if(result.success!==true)throw Object.assign(bad('CLOUDFLARE_API_FAILED',502),{upstreamStatus:res.status});return result.result;
  };
  if(action==='disconnect'){await studio('DELETE');session=environmentSession();return reply({connected:!!session,source:session?.source||null,selected:null});}
  if(action==='connect'){
   const body=await bodyJSON(request);
   const personal=typeof body.token==='string'&&body.token.trim().length>0;
   if(personal){
    if(!accountOK(body.accountId)||!tokenOK(body.token))throw bad('SCOPED_API_TOKEN_AND_ACCOUNT_REQUIRED');
    session={provider:'cloudflare',uid,workspaceId,source:'user_token',accountId:body.accountId,access:body.token,selected:null,exp:Date.now()+90*86400000};
    const verified=await cf('/user/tokens/verify');if(verified?.status!=='active')throw bad('CLOUDFLARE_TOKEN_INACTIVE',403);
   }else{
    session=environmentSession();if(!session)throw bad('SCOPED_API_TOKEN_AND_ACCOUNT_REQUIRED');
    if(session.accountId&&body.accountId&&body.accountId!==session.accountId)throw bad('CLOUDFLARE_SERVER_ACCOUNT_FIXED',403);
    session.accountId=session.accountId||body.accountId;
    if(!accountOK(session.accountId))throw bad('CLOUDFLARE_ACCOUNT_REQUIRED',409);
   }
   // Verify actual account-scoped access before persisting credentials.
   const access=await Promise.allSettled([cf('/accounts/'+session.accountId+'/pages/projects?per_page=1'),cf('/accounts/'+session.accountId+'/workers/scripts?per_page=1')]);
   if(access.every(r=>r.status==='rejected'))throw bad('CLOUDFLARE_TOKEN_PERMISSIONS_REQUIRED',403);
   await save(session);return reply({connected:true,source:session.source,selected:null});
  }
  session=await load();
  if(action==='status'){
   let guardReady=false;if(session)try{guardReady=await confirmationRPC(env,studioJWT,upstream,'studio_confirmation_ready');}catch{/* Reads don't require replay storage. */}
   return reply({configured:env.SESSION_SECRET?.length>=32,connected:!!session,source:session?.source||null,accountRequired:!!session&&!session.accountId,selected:session?.selected||null,guardReady,workspaceId});
  }
  if(!session)throw bad('CLOUDFLARE_CONNECT_REQUIRED',401);
  if(action==='accounts'){const page=Math.max(1,Math.min(100,Math.floor(Number(url.searchParams.get('page'))||1)));const accounts=await cf('/accounts?per_page=50&page='+page);return reply({accounts:(accounts||[]).filter(a=>accountOK(a.id)).map(a=>({id:a.id,name:typeof a.name==='string'?a.name:a.id})),page});}
  if(!accountOK(session.accountId))throw bad('CLOUDFLARE_ACCOUNT_REQUIRED',409);
  const prefix='/accounts/'+session.accountId;
  if(action==='resources'){
   const page=Math.max(1,Math.min(100,Math.floor(Number(url.searchParams.get('page'))||1)));
   const list=async path=>{const rows=await cf(path);if(!Array.isArray(rows))throw bad('CLOUDFLARE_INVALID_RESPONSE',502);return rows;};
   // Pages accepts at most 10 projects/page; Workers has its own 50-item page.
   const [pages,workers]=await Promise.allSettled([list(prefix+'/pages/projects?per_page=10&page='+page),list(prefix+'/workers/scripts?per_page=50&page='+page)]);
   const resourceErrors=[...(pages.status==='rejected'?[resourceError('pages',pages.reason)]:[]),...(workers.status==='rejected'?[resourceError('workers',workers.reason)]:[])];
   if(resourceErrors.length===2){const status=resourceErrors.some(e=>e.httpStatus>=500)?502:resourceErrors.some(e=>e.httpStatus===429)?429:403;throw Object.assign(bad('CLOUDFLARE_RESOURCES_FAILED',status),{resourceErrors});}
   return reply({resources:[...(pages.status==='fulfilled'?pages.value:[]).filter(p=>nameOK(p.name)).map(p=>({kind:'pages',name:p.name})),...(workers.status==='fulfilled'?workers.value:[]).filter(w=>nameOK(w.id)).map(w=>({kind:'worker',name:w.id}))],page,resourceErrors,warnings:resourceErrors.map(e=>`${e.resource}: ${e.code} · HTTP ${e.httpStatus}${e.upstreamStatus?' · Cloudflare HTTP '+e.upstreamStatus:''}`)});
  }
  const checkTarget=async selected=>{
   if(!selected||!['pages','worker'].includes(selected.kind)||!nameOK(selected.name))throw bad('CLOUDFLARE_SELECT_TARGET',409);
   return cf(prefix+(selected.kind==='pages'?'/pages/projects/':'/workers/scripts/')+encodeURIComponent(selected.name)+(selected.kind==='worker'?'/settings':''));
  };
  if(action==='select'){
   const body=await bodyJSON(request),selected={kind:body.kind,name:body.name,workspaceId,revision:crypto.randomUUID()};
   await checkTarget(selected);session.selected=selected;await save(session);return reply({connected:true,source:session.source,selected});
  }
  if(action==='read'){
   const readAction=url.searchParams.get('action')||'deployments';
   const target=await checkTarget(session.selected),selected=session.selected;
   if(readAction==='env_names'){
    const names=selected.kind==='pages'?[...Object.entries(target.deployment_configs||{}).flatMap(([environment,config])=>Object.keys(config?.env_vars||{}).map(name=>({name,environment,value:'••••'})))]: (target.bindings||[]).filter(b=>b.name).map(b=>({name:b.name,type:b.type,value:'••••'}));
    return reply({data:names,summary:'أبو علي عرض أسماء المتغيرات فقط؛ كل القيم محجوبة.'});
   }
   if(readAction==='kv'){const rows=await cf(prefix+'/storage/kv/namespaces?per_page=50');return reply({data:(rows||[]).map(r=>({name:r.title})),summary:'أبو علي راجع أسماء KV namespaces.'});}
   if(readAction==='r2'){const rows=await cf(prefix+'/r2/buckets');return reply({data:(rows.buckets||[]).map(r=>({name:r.name})),summary:'أبو علي راجع أسماء R2 buckets.'});}
   if(!['deployments','workflow'].includes(readAction))throw bad('ACTION_NOT_SUPPORTED');
   if(readAction==='workflow'&&selected.kind!=='pages')throw bad('WORKFLOW_SOURCE_MISMATCH',409);
   if(selected.kind==='worker'){
    const result=await cf(prefix+'/workers/scripts/'+encodeURIComponent(selected.name)+'/deployments');
    return reply({data:(result.deployments||[]).slice(0,10).map(d=>({id:d.id,status:'deployed',branch:null,commit:null,created_at:d.created_on||null})),summary:'أبو علي راجع نشرات Worker.'});
   }
   if(readAction==='workflow'){
    const repo=url.searchParams.get('repo'),commit=url.searchParams.get('commit'),config=target.source?.config;
    if(selected.kind!=='pages'||! /^[\w.-]+\/[\w.-]+$/.test(repo||'')||! /^[a-f0-9]{40}$/.test(commit||'')||!config||repo!==config.owner+'/'+config.repo_name||url.searchParams.get('branch')!==target.production_branch)throw bad('WORKFLOW_SOURCE_MISMATCH',409);
    const rows=await cf(prefix+'/pages/projects/'+encodeURIComponent(selected.name)+'/deployments?per_page=10');
    const deployment=(rows||[]).find(d=>d.environment==='production'&&d.deployment_trigger?.metadata?.commit_hash===commit&&d.deployment_trigger?.metadata?.branch===target.production_branch);
    return reply({data:deployment?[safeDeployment(deployment)]:[],summary:deployment?.latest_stage?.status==='failure'?'أبو علي: فشل بناء Pages. راجع إعدادات البناء واعتماديات المشروع؛ السجل الخام محجوب.':'أبو علي: متابعة نشر commit المؤكد فقط.'});
   }
   const result=await cf(prefix+'/pages/projects/'+encodeURIComponent(selected.name)+'/deployments?per_page=10');
   return reply({data:(result||[]).map(safeDeployment),summary:'أبو علي راجع نشرات Pages.'});
  }
  const body=await bodyJSON(request);
  const cloudflare={
   scope:async op=>{
    if(session.selected?.kind!=='pages'||op.project!==session.selected.name)throw bad('CLOUDFLARE_TARGET_CHANGED',403);
    const project=await checkTarget(session.selected);
    if(project.source?.config?.production_deployments_enabled===false)throw bad('CLOUDFLARE_DEPLOYMENTS_DISABLED',409);
    if(!op.deploymentId&&op.branch&&op.branch!==project.production_branch)throw bad('CLOUDFLARE_TARGET_CHANGED',409);
    if(op.deploymentId){const deployment=await cf(prefix+'/pages/projects/'+op.project+'/deployments/'+op.deploymentId);if(!['failure','canceled','cancelled'].includes(deployment.latest_stage?.status))throw bad('DEPLOYMENT_NOT_RETRYABLE',409);const branch=deployment.deployment_trigger?.metadata?.branch||'unknown',commit=deployment.deployment_trigger?.metadata?.commit_hash||'unknown';if((op.branch&&op.branch!==branch)||(op.commit&&op.commit!==commit))throw bad('CLOUDFLARE_TARGET_CHANGED',409);return {...project,confirmation_branch:branch,confirmation_commit:commit};}
    return project;
   },
   execute:async op=>{
    const path=prefix+'/pages/projects/'+op.project+'/deployments';
    let result;if(op.deploymentId)result=await cf(path+'/'+op.deploymentId+'/retry','POST');
    else {const form=new FormData();form.set('branch',op.branch);result=await cf(path,'POST',form);}
    return {ok:true,data:safeDeployment(result),summary:'أبو علي أرسل طلب النشر إلى Cloudflare؛ تابع الحالة من النشرات، هذا ليس تأكيد اكتمال النشر.'};
   }
  };
  return connectorOperation({provider:'cloudflare',action,body,session,uid,env,upstream,json,publicKey,studioJWT,cloudflare});
 }catch(error){return reply({error:error.status?error.message:'CLOUDFLARE_CONNECTOR_FAILED',...(error.resourceErrors?{resourceErrors:error.resourceErrors}:{}),...(Number.isInteger(error.upstreamStatus)?{upstreamStatus:error.upstreamStatus}:{})},error.status||502);}
}
