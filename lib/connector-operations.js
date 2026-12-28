import {normalizeDatabasePlan,databaseSQL} from './database-plan.js';
import {CI_WORKFLOW,ciRefOK,validateCIDispatch,ciClient} from './github-ci.js';
import {issueConfirmation, verifyConfirmation, consumeConfirmation} from './connector-confirmations.js';
/** Scoped high-level operations. Raw proxy writes are deliberately forbidden. */
const bad=(code,status=400)=>Object.assign(new Error(code),{status});
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max=200)=>typeof value==='string'&&value.trim()&&value.length<=max?value.trim():null;
const branch=value=>typeof value==='string'&&/^abu-ali\/[a-z0-9][a-z0-9-]{0,70}$/.test(value);
const blockedTable=/^(?:projects|conversations|messages|images|settings|profiles|audit_logs|users|sessions|refresh_tokens|schema_migrations|studio_spent_confirmations|studio_cloudflare_connections|pg_.*|sql_.*)$/i;
export function normalizeOperation(provider,input){
 if(!plain(input))throw bad('INVALID_OPERATION');
 const action=input.action,params=plain(input.params)?input.params:{};
 if(provider==='cloudflare'){if(action!=='trigger_deployment'||! /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(params.project||''))throw bad('INVALID_CLOUDFLARE_OPERATION');if(params.deploymentId&&!/^[a-f0-9-]{36}$/.test(params.deploymentId))throw bad('INVALID_DEPLOYMENT');return {action,project:params.project,...(params.deploymentId?{deploymentId:params.deploymentId}:{})};}
 if(provider==='github'){
  const repo=text(params.repo,150);if(!repo||! /^[\w.-]+\/[\w.-]+$/.test(repo))throw bad('INVALID_REPOSITORY');
  if(!['push','create_branch','create_pull_request','merge_pull_request','dispatch_checks'].includes(action))throw bad('ACTION_NOT_SUPPORTED');
  const op={action,repo};
  if(action==='dispatch_checks'){if(params.workflow!==CI_WORKFLOW||!ciRefOK(params.ref)||params.inputs!==undefined)throw bad('CI_INVALID_DISPATCH');Object.assign(op,{workflow:CI_WORKFLOW,ref:params.ref});}
  if(action==='merge_pull_request'){if(!Number.isSafeInteger(params.number)||params.number<1||! /^[a-f0-9]{40}$/.test(params.sha||''))throw bad('PR_NUMBER_AND_SHA_REQUIRED');Object.assign(op,{number:params.number,sha:params.sha});}
  if(action==='create_branch'){if(!branch(params.branch))throw bad('FEATURE_BRANCH_REQUIRED');op.branch=params.branch;}
  if(action==='create_pull_request'){
   if(!branch(params.head)||!text(params.title,200))throw bad('PR_HEAD_AND_TITLE_REQUIRED');
   Object.assign(op,{head:params.head,title:params.title.trim(),body:text(params.body,4000)||''});
  }
  if(action==='push'){
   if(!plain(params.files))throw bad('PROJECT_FILES_REQUIRED');
   const entries=Object.entries(params.files);
   if(!entries.length||entries.length>30)throw bad('FILE_LIMIT_EXCEEDED');
   for(const [path,content]of entries){
    if(!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path)||path.split('/').some(p=>p==='..'||p==='.'||p==='.git'||p==='.github')||typeof content!=='string'||content.length>180000)throw bad('UNSAFE_FILE_PATH_OR_SIZE');
   }
   if(JSON.stringify(params.files).length>300000)throw bad('OPERATION_TOO_LARGE',413);
   op.files=Object.fromEntries(entries);op.title=text(params.title,200)||'Abu Ali Studio project update';
   op.branch='abu-ali/change-'+crypto.randomUUID().slice(0,8);
  }
  return op;
 }
 if(provider==='supabase'&&action==='create_tables'){if(Object.keys(params).some(key=>!['plan','projectRef'].includes(key)))throw bad('INVALID_DATABASE_PLAN');return {action,plan:normalizeDatabasePlan(params.plan)};}
 if(provider!=='supabase'||!['insert','update','delete'].includes(action))throw bad('ACTION_NOT_SUPPORTED');
 const table=text(params.table,63);
 if(!table||! /^[a-z_][a-z0-9_]*$/.test(table)||blockedTable.test(table))throw bad('TABLE_PROTECTED_OR_INVALID',403);
 const op={action,table};
 const validRow=row=>plain(row)&&Object.keys(row).length>0&&Object.keys(row).length<=50&&Object.keys(row).every(k=>/^[a-z_][a-z0-9_]{0,62}$/.test(k)&&!['user_id','id'].includes(k));
 if(action==='insert'){
  const rows=Array.isArray(params.rows)?params.rows:params.row?[params.row]:[];
  if(!rows.length||rows.length>25||!rows.every(validRow))throw bad('INVALID_ROWS');op.rows=rows;
 }else{
  if(!Number.isInteger(params.limit)||params.limit<1||params.limit>25)throw bad('EXPLICIT_ROW_LIMIT_REQUIRED');
  const match=/^([a-z_][a-z0-9_]{0,62})=eq\.([A-Za-z0-9_-]{1,128})$/.exec(params.filter||'');
  if(!match)throw bad('EXACT_FILTER_REQUIRED');
  op.filter=match[0];op.limit=params.limit;
  if(action==='update'){if(!validRow(params.values))throw bad('INVALID_UPDATE_VALUES');op.values=params.values;}
 }
 if(JSON.stringify(op).length>64000)throw bad('OPERATION_TOO_LARGE',413);
 return op;
}
export async function connectorOperation({provider,action,body,session,uid,env,upstream,json,publicKey,studioJWT,cloudflare}){
 const fail=(code,status=400)=>json({error:code},status);
 const binding=async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([provider,uid,session.workspaceId||'primary',session.access,session.selected,...(provider==='cloudflare'?[session.accountId,session.source||'user_token']:[])]))))).map(b=>b.toString(16).padStart(2,'0')).join('');
 const gh=async(path,method='GET',payload)=>{
  const res=await upstream('https://api.github.com'+path,{method,headers:{Authorization:'Bearer '+session.access,Accept:'application/vnd.github+json','User-Agent':'Abu-Ali-Studio','Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})},20000,'CONNECTOR');
  if(!res.ok){await res.body?.cancel();throw bad('GITHUB_OPERATION_FAILED',502);}return res.status===204?{}:res.json();
 };
 const sb=async(op,method='GET',query='',payload)=>{
  const selected=session.selected,key=publicKey(String(selected?.anon_key||''));
  if(!key||key!==selected.anon_key||key.startsWith('sb_secret_'))throw bad('PUBLIC_PROJECT_KEY_REQUIRED',403);
  const headers={apikey:key,'Content-Type':'application/json',...(!key.startsWith('sb_publishable_')?{Authorization:'Bearer '+key}:{}),Prefer:method==='GET'?'count=exact':`return=representation,handling=strict,max-affected=${op.limit||25}`};
  const res=await upstream(`https://${selected.selected_project_ref}.supabase.co/rest/v1/${op.table}?${query}`,{method,headers,...(payload?{body:JSON.stringify(payload)}:{})},20000,'CONNECTOR');
  if(!res.ok){await res.body?.cancel();throw bad('SUPABASE_OPERATION_DENIED_CHECK_RLS',res.status===400?400:403);}return res.status===204?[]:res.json();
 };
 const scope=async op=>{
  if(provider==='cloudflare')return cloudflare.scope(op);
  if(provider==='github'){
   if(!(session.repositories||[session.selected?.repository]).includes(op.repo))throw bad('REPOSITORY_ACCESS_DENIED',403);
   if(op.action==='dispatch_checks')return validateCIDispatch({session,op,upstream});
   const repo=await gh('/repos/'+op.repo);if(!repo.default_branch)throw bad('REPOSITORY_NOT_READY');
   if((op.branch&&op.branch===repo.default_branch)||(op.head&&op.head===repo.default_branch))throw bad('DEFAULT_BRANCH_WRITE_DENIED',403);
   if(op.action==='merge_pull_request'){
    if(op.base&&op.base!==repo.default_branch)throw bad('PR_TARGET_OR_HEAD_CHANGED',409);
    const pr=await gh('/repos/'+op.repo+'/pulls/'+op.number);
    if(pr.state!=='open'||pr.draft||pr.base?.ref!==repo.default_branch||pr.head?.repo?.full_name!==op.repo||!branch(pr.head?.ref)||pr.head?.sha!==op.sha)throw bad('PR_TARGET_OR_HEAD_CHANGED',409);
   }
   return repo;
  }
  const ref=session.selected?.selected_project_ref;if(!/^[a-z0-9]{8,64}$/.test(ref||''))throw bad('PROJECT_NOT_SELECTED',403);
  const res=await upstream('https://api.supabase.com/v1/projects',{headers:{Authorization:'Bearer '+session.access}},15000,'CONNECTOR');
  if(!res.ok)throw bad('PROJECT_STATUS_UNAVAILABLE',503);
  const project=(await res.json()).find(p=>p.id===ref&&p.organization_id===session.selected.selected_org_id);
  if(!project||project.status!=='ACTIVE_HEALTHY')throw bad('PROJECT_INACTIVE_OR_UNAVAILABLE',409);
 };
 const idsFor=async op=>{
  const rows=await sb(op,'GET',new URLSearchParams({select:'id',[op.filter.split('=')[0]]:op.filter.slice(op.filter.indexOf('=')+1),limit:String(op.limit+1),order:'id.asc'}).toString());
  if(!Array.isArray(rows)||!rows.length||rows.length>op.limit||rows.some(r=>! /^[A-Za-z0-9_-]{1,128}$/.test(String(r.id))))throw bad('ROW_LIMIT_OR_MATCH_CHANGED',409);
  const ids=rows.map(r=>String(r.id));if(new Set(ids).size!==ids.length)throw bad('UNIQUE_ID_REQUIRED');return ids;
 };
 try{
  if(action==='prepare'){
   if(provider==='supabase'&&body.params?.projectRef!==session.selected?.selected_project_ref)throw bad('PROJECT_ACCESS_DENIED',403);
   const op=normalizeOperation(provider,body);const metadata=await scope(op);
   if(provider==='github'&&op.action==='merge_pull_request')op.base=metadata.default_branch;
   if(provider==='github'&&op.action==='dispatch_checks')op.sha=metadata.sha;
   if(provider==='cloudflare'){if(!metadata.production_branch)throw bad('CLOUDFLARE_PROJECT_NOT_READY',409);op.branch=op.deploymentId?metadata.confirmation_branch:metadata.production_branch;if(op.deploymentId)op.commit=metadata.confirmation_commit;}
   const ids=provider==='supabase'&&['update','delete'].includes(op.action)?await idsFor(op):undefined;
   const summary=provider==='github'&&op.action==='dispatch_checks'?{repository:op.repo,workflow:CI_WORKFLOW,ref:op.ref,sha:op.sha,action:'Run existing workflow_dispatch checks; executes branch code on GitHub Actions, may consume Actions minutes. No inputs or secrets passed by Studio.'}:provider==='cloudflare'?{action:op.action,project:op.project,branch:op.branch,commit:op.commit,retry:op.deploymentId||null,workspaceId:session.workspaceId}:provider==='github'?{repository:op.repo,action:op.action,branch:op.branch||op.head,number:op.number,sha:op.sha,base:op.base,workflow:op.action==='push'?'Create feature branch, commit files, open PR (no merge)':op.action==='merge_pull_request'?'Merge approved PR; may trigger automatic Pages production deployment':op.action,files:op.files?Object.keys(op.files):undefined,title:op.title}: op.action==='create_tables'?{project:session.selected.selected_project_ref,action:op.action,tables:op.plan.tables.map(t=>t.name),sql:databaseSQL(op.plan),security:'New app_ tables only. Authenticated owner-only RLS. No anonymous access. Existing table collisions fail atomically. This does not build a public booking/payment backend.'}: {project:session.selected.selected_project_ref,table:op.table,action:op.action,filter:op.filter,limit:op.limit,matchedRows:ids?.length,rows:op.rows,values:op.values};
   const result=await issueConfirmation(env,uid,{provider,op,...(ids?{ids}:{}),binding:await binding(),summary});
   return json({approvalId:result.id,expiresAt:result.expiresAt,summary});
  }
  const claims=await verifyConfirmation(env,uid,body.approvalId);
  const record=claims.record;
  if(record.provider!==provider||record.binding!==await binding())throw bad('CONFIRMATION_TARGET_CHANGED',403);
  await scope(record.op);
  if(action==='confirm'){const approved=await issueConfirmation(env,uid,record,claims);return json({confirmed:true,approvalId:approved.id,expiresAt:approved.expiresAt});}
  if(action!=='execute')throw bad('ACTION_NOT_SUPPORTED');
  // Atomic database consumption occurs BEFORE any upstream write. No retries.
  await consumeConfirmation(env,studioJWT,upstream,claims);const op=record.op;
  if(provider==='cloudflare')return json(await cloudflare.execute(op));
  if(provider==='supabase'){
   if(op.action==='create_tables'){
    const query=databaseSQL(op.plan),ref=session.selected.selected_project_ref;
    let response;try{response=await upstream(`https://api.supabase.com/v1/projects/${ref}/database/query`,{method:'POST',headers:{Authorization:'Bearer '+session.access,'Content-Type':'application/json'},body:JSON.stringify({query,read_only:false})},20000,'CONNECTOR');}catch{throw bad('DATABASE_CREATE_FAILED_OR_UNCERTAIN',502);}
    if(!response.ok){await response.body?.cancel();throw bad('DATABASE_CREATE_FAILED_OR_UNCERTAIN',502);}
    await response.body?.cancel();return json({ok:true,summary:'New owner-protected tables created',data:{projectRef:ref,tables:op.plan.tables.map(t=>t.name),access:'authenticated_owner_only'}});
   }
   if(op.action==='insert'){const rows=await sb(op,'POST','',op.rows);return json({ok:true,summary:'Rows inserted',data:rows});}
   const fresh=await idsFor(op);if(JSON.stringify(fresh)!==JSON.stringify(record.ids))throw bad('ROW_LIMIT_OR_MATCH_CHANGED',409);
   const query=new URLSearchParams({[op.filter.split('=')[0]]:op.filter.slice(op.filter.indexOf('=')+1),id:'in.('+record.ids.join(',')+')',order:'id.asc',limit:String(op.limit)});
   // Do not overwrite the id=eq filter when it is already the requested filter.
   if(op.filter.startsWith('id='))query.set('id','eq.'+op.filter.slice(6));
   const rows=await sb(op,op.action==='update'?'PATCH':'DELETE',query.toString(),op.values);
   return json({ok:true,summary:op.action==='update'?'Rows updated':'Rows deleted',data:rows});
  }
  if(op.action==='dispatch_checks'){
   await ciClient({session,upstream})('/repos/'+op.repo+'/actions/workflows/'+CI_WORKFLOW+'/dispatches','POST',{ref:op.ref});
   return json({ok:true,summary:'أبو علي: قَبِل GitHub طلب الفحص؛ هذا مو تأكيد نجاح أو اكتمال التشغيل. حدّث CI لمتابعة النتائج.',data:{workflow:CI_WORKFLOW,ref:op.ref,requestedSha:op.sha,accepted:true}});
  }
  const repo=await gh('/repos/'+op.repo),base=repo.default_branch,prefix='/repos/'+op.repo;
  const openPR=async(head,title,description)=>{
   // A pre-existing arbitrary feature branch cannot be used as a write target.
   const ref=await gh(prefix+'/git/ref/heads/'+encodeURIComponent(head));
   if(!ref.ref?.startsWith('refs/heads/abu-ali/'))throw bad('FEATURE_BRANCH_REQUIRED',403);
   const pr=await gh(prefix+'/pulls','POST',{head,base,title,body:description||'Created by Abu Ali Studio. Review before merging.'});
   return {number:pr.number,url:pr.html_url,branch:head};
  };
  if(op.action==='create_pull_request')return json({ok:true,summary:'Pull request opened',data:await openPR(op.head,op.title,op.body)});
  if(op.action==='merge_pull_request'){
   // GitHub atomically checks the approved head SHA; no retry on uncertain writes.
   const result=await gh(prefix+'/pulls/'+op.number+'/merge','PUT',{sha:op.sha,merge_method:'merge'});
   if(!result.merged||! /^[a-f0-9]{40}$/.test(result.sha||''))throw bad('PR_NOT_MERGED',409);
   return json({ok:true,summary:'Pull request merged after explicit confirmation',data:{number:op.number,repo:op.repo,commit:result.sha,branch:base}});
  }
  const parent=await gh(prefix+'/git/ref/heads/'+encodeURIComponent(base));
  await gh(prefix+'/git/refs','POST',{ref:'refs/heads/'+op.branch,sha:parent.object.sha});
  if(op.action==='create_branch')return json({ok:true,summary:'Feature branch created',data:{branch:op.branch,repo:op.repo}});
  const completed=[];
  try{
   for(const [path,content]of Object.entries(op.files)){
    const enc=path.split('/').map(encodeURIComponent).join('/');let sha;
    const existing=await upstream('https://api.github.com'+prefix+'/contents/'+enc+'?ref='+encodeURIComponent(op.branch),{headers:{Authorization:'Bearer '+session.access,Accept:'application/vnd.github+json','User-Agent':'Abu-Ali-Studio'}},20000,'CONNECTOR');
    if(existing.ok)sha=(await existing.json()).sha;else if(existing.status!==404)throw bad('GITHUB_FILE_READ_FAILED',502);else await existing.body?.cancel();
    const encoded=btoa(Array.from(new TextEncoder().encode(content),byte=>String.fromCharCode(byte)).join(''));
    await gh(prefix+'/contents/'+enc,'PUT',{message:op.title,branch:op.branch,content:encoded,...(sha?{sha}:{})});completed.push(path);
   }
   return json({ok:true,summary:'Feature branch committed; pull request opened',data:{repo:op.repo,...await openPR(op.branch,op.title),files:completed}});
  }catch(error){return json({error:'GITHUB_WORKFLOW_PARTIAL',branch:op.branch,completedFiles:completed,message:'Review the feature branch; no default-branch write or automatic merge occurred.'},502);}
 }catch(error){return json({error:error.status?error.message:'CONNECTOR_OPERATION_FAILED',...(Number.isInteger(error.upstreamStatus)?{upstreamStatus:error.upstreamStatus}:{})},error.status||502);}
}
