import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {issueConfirmation,verifyConfirmation,consumeConfirmation} from '../lib/connector-confirmations.js';
import {normalizeOperation,connectorOperation} from '../lib/connector-operations.js';
let checks=0;
const check=(label,value)=>{assert.ok(value,label);checks++;console.log('  ✓ '+label);};
const invalid=(provider,action,params)=>assert.throws(()=>normalizeOperation(provider,{action,params}));
for(const branch of ['main','other/x','abu-ali/../main','abu-ali/X',''])invalid('github','create_branch',{repo:'o/r',branch});
check('only bounded feature branch names accepted',true);
for(const path of ['../x','.github/workflows/x.yml','.git/config','a/../b','/index.html'])invalid('github','push',{repo:'o/r',files:{[path]:'x'}});
check('unsafe and workflow paths denied',true);
for(const action of ['delete','update']){
 for(const params of [{table:'orders'},{table:'orders',filter:'id=eq.1',limit:26},{table:'orders',filter:'id=gt.1',limit:2},{table:'orders',filter:'id=eq.1&x=eq.2',limit:2}])invalid('supabase',action,params);
}
for(const table of ['projects','users','pg_authid','auth.users'])invalid('supabase','insert',{table,row:{name:'x'}});
check('explicit bounded equality filters and protected-table policy enforced',true);
const db=new PGlite();
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
INSERT INTO auth.users VALUES('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');`);
await db.exec(fs.readFileSync('supabase/migrations/20261205_connector_confirmation_replay.sql','utf8'));
const env={SESSION_SECRET:'test-confirmation-secret-at-least-32-characters',SUPABASE_URL:'https://studio-auth.test',SUPABASE_ANON_KEY:'sb_publishable_studio'};
const rpc=async(payload)=>{
 const result=await db.query('SELECT public.studio_consume_confirmation($1::uuid,$2::timestamptz) AS ok',[payload.p_jti,payload.p_expires_at]);return result.rows[0].ok;
};
try{
 await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'`);
 const prepared=await issueConfirmation(env,'owner',{provider:'github',op:{action:'push'},binding:'target'});
 const claims=await verifyConfirmation(env,'owner',prepared.id);
 check('signed prepare has five-minute expiry and unique JTI',claims.exp-claims.iat===300&&!!claims.jti);
 await assert.rejects(()=>verifyConfirmation(env,'other',prepared.id));check('other owner rejected',true);
 await assert.rejects(()=>verifyConfirmation(env,'owner',prepared.id.slice(0,-5)+'aaaaa'));check('tampered signature rejected',true);
 const realNow=Date.now;try{Date.now=()=>realNow()+301000;await assert.rejects(()=>verifyConfirmation(env,'owner',prepared.id));}finally{Date.now=realNow;}
 check('expired signed token rejected',true);
 const decoded=JSON.parse(Buffer.from(prepared.id.split('.')[0],'base64url').toString());decoded.record.op.action='delete';
 const edited=Buffer.from(JSON.stringify(decoded)).toString('base64url')+'.'+prepared.id.split('.')[1];
 await assert.rejects(()=>verifyConfirmation(env,'owner',edited));check('changed action/payload invalidates signature',true);
 await assert.rejects(()=>verifyConfirmation({...env,SESSION_SECRET:'other-secret-at-least-32-characters-long'},'owner',prepared.id));check('wrong deployment secret rejected',true);

 await assert.rejects(()=>consumeConfirmation(env,'Bearer studio-jwt',()=>{throw Error('must not reach DB');},claims));check('prepared token cannot execute',true);
 const nonce=crypto.randomUUID(),expiry=new Date(Date.now()+240000).toISOString();
 const concurrent=await Promise.all([1,2,3].map(()=>rpc({p_jti:nonce,p_expires_at:expiry})));
 check('PostgreSQL consumption succeeds once under concurrent calls',concurrent.filter(Boolean).length===1);
 await assert.rejects(()=>db.query('DELETE FROM public.studio_spent_confirmations'));check('authenticated client cannot delete live tombstones',true);
 await assert.rejects(()=>db.query('SELECT * FROM public.studio_spent_confirmations'));check('raw replay ledger not readable',true);
 check('expired and overlong ledger insert rejected',!await rpc({p_jti:crypto.randomUUID(),p_expires_at:new Date(Date.now()-1000).toISOString()})&&!await rpc({p_jti:crypto.randomUUID(),p_expires_at:new Date(Date.now()+600000).toISOString()}));
 await db.exec('SET ROLE anon');await assert.rejects(()=>rpc({p_jti:nonce,p_expires_at:expiry}));check('anonymous RPC denied',true);await db.exec('SET ROLE authenticated');
 await db.exec("SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'");check('spent ledger isolated by authenticated owner',await rpc({p_jti:nonce,p_expires_at:expiry}));await db.exec("SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'");
 const upstreamCalls=[];let matchIds=[{id:5}],health='ACTIVE_HEALTHY',partial=false,storeDown=false,head='a'.repeat(40),prBase='main',prRepo='o/r',ciHead='d'.repeat(40),ciActive=true,ciStatus=204,schemaFail=false;
 const upstream=async(url,opts={})=>{
  upstreamCalls.push({url,opts});
  if(url.startsWith('https://studio-auth.test/rest/v1/rpc/')){assert.equal(opts.headers.Authorization,'Bearer studio-jwt');assert.equal(opts.headers.apikey,'sb_publishable_studio');return storeDown?new Response('',{status:404}):Response.json(await rpc(JSON.parse(opts.body)));}
  if(url==='https://api.supabase.com/v1/projects')return Response.json([{id:'abcdefgh',organization_id:'org',status:health}]);
  if(url==='https://api.supabase.com/v1/projects/abcdefgh/database/query')return schemaFail?new Response('',{status:503}):Response.json([]);
  if(url.includes('.supabase.co/rest/v1/'))return Response.json(opts.method==='GET'?matchIds:[{id:5,name:'new'}]);
  if(url.endsWith('/repos/o/r'))return Response.json({default_branch:'main'});
  if(url.endsWith('/actions/workflows/studio-check.yml/dispatches'))return new Response(null,{status:ciStatus});
  if(url.endsWith('/actions/workflows/studio-check.yml'))return Response.json({path:'.github/workflows/studio-check.yml',state:ciActive?'active':'disabled_manually'});
  if(url.endsWith('/git/ref/heads/main'))return Response.json({ref:'refs/heads/main',object:{sha:ciHead}});
  if(url.includes('/git/ref/heads/'))return Response.json({ref:'refs/heads/abu-ali/test',object:{sha:'abc'}});
  if(url.includes('/contents/')){
   if(opts.method==='PUT')return partial?new Response('',{status:500}):Response.json({});
   return new Response('',{status:404});
  }
  if(url.endsWith('/pulls/7/merge')){assert.equal(JSON.parse(opts.body).sha,head);return Response.json({merged:true,sha:'b'.repeat(40)});}
  if(url.endsWith('/pulls/7'))return Response.json({state:'open',base:{ref:prBase},head:{ref:'abu-ali/test',sha:head,repo:{full_name:prRepo}}});
  if(url.endsWith('/pulls'))return Response.json({number:7,html_url:'https://github.com/o/r/pull/7'});
  if(url.endsWith('/git/refs'))return Response.json({});
  throw Error('Unexpected upstream '+url);
 };
 const ghSession={access:'private-gh-token',repositories:['o/r']};
 const sbSession={access:'private-management-token',selected:{selected_project_ref:'abcdefgh',selected_org_id:'org',anon_key:'sb_publishable_public'}};
 const run=async(provider,action,body,session=provider==='github'?ghSession:sbSession,customEnv=env)=>connectorOperation({provider,action,body,session,uid:'owner',env:customEnv,studioJWT:'Bearer studio-jwt',upstream,json:(data,status=200)=>Response.json(data,{status}),publicKey:key=>key.startsWith('sb_publishable_')?key:null});
 const prepare=async(provider,action,params)=>{const response=await run(provider,'prepare',{action,params});assert.equal(response.status,200,await response.clone().text());return response.json();};
 const confirm=async(p,provider='github')=>{const result=await run(provider,'confirm',{approvalId:p.approvalId});Object.assign(p,await result.json());};
 let p=await prepare('github','push',{repo:'o/r',files:{'index.html':'أهلاً'}});
 check('prepare does not write providers',upstreamCalls.every(c=>!['POST','PUT','PATCH','DELETE'].includes(c.opts.method)));
 check('execute requires server confirmation',(await run('github','execute',{approvalId:p.approvalId})).status===403);
 check('repository target change invalidates confirmation',(await run('github','confirm',{approvalId:p.approvalId},{...ghSession,selected:{repository:'o/other'}})).status===403);
 await confirm(p);
 let result=await run('github','execute',{approvalId:p.approvalId});
 check('confirmed workflow opens PR',(await result.json()).data.number===7);
 const put=upstreamCalls.find(c=>c.opts.method==='PUT');
 check('file commits always specify feature branch',JSON.parse(put.opts.body).branch.startsWith('abu-ali/'));
 check('no merge or default branch write',!upstreamCalls.some(c=>c.url.endsWith('/merge'))&&JSON.parse(put.opts.body).branch!=='main');
 check('replay denied',(await run('github','execute',{approvalId:p.approvalId})).status===403);
 check('unselected repo denied',(await run('github','prepare',{action:'create_branch',params:{repo:'o/other',branch:'abu-ali/test'}})).status===403);
 for(const action of ['create_branch','create_pull_request']){
  p=await prepare('github',action,{repo:'o/r',branch:'abu-ali/test',head:'abu-ali/test',title:'Review'});await confirm(p);check(action+' supported',(await run('github','execute',{approvalId:p.approvalId})).ok);
 }
 for(const params of [{number:0,sha:head},{number:7,sha:'bad'},{number:7,sha:head,repo:'not a repo'}])invalid('github','merge_pull_request',{repo:'o/r',...params});
 p=await prepare('github','merge_pull_request',{repo:'o/r',number:7,sha:head});
 check('merge cannot execute a prepared token',(await run('github','execute',{approvalId:p.approvalId})).status===403);
 await confirm(p);head='c'.repeat(40);check('changed PR head rejects confirmed merge',(await run('github','execute',{approvalId:p.approvalId})).status===409);head='a'.repeat(40);
 prBase='other';check('changed PR base rejects merge',(await run('github','execute',{approvalId:p.approvalId})).status===409);prBase='main';
 prRepo='other/repo';check('fork head cannot be merged through workflow',(await run('github','execute',{approvalId:p.approvalId})).status===409);prRepo='o/r';
 result=await run('github','execute',{approvalId:p.approvalId});check('confirmed SHA-pinned merge returns deployment correlation commit',(await result.json()).data.commit==='b'.repeat(40));
 const mergeCount=upstreamCalls.filter(c=>c.url.endsWith('/merge')).length;
 check('merge replay rejected before provider write',(await run('github','execute',{approvalId:p.approvalId})).status===403&&upstreamCalls.filter(c=>c.url.endsWith('/merge')).length===mergeCount);
 const ciSession={...ghSession,workspaceId:'primary',selected:{repository:'o/r'}},ciParams={repo:'o/r',workflow:'studio-check.yml',ref:'main'};
 for(const params of [{...ciParams,workflow:'deploy.yml'},{...ciParams,ref:'../main'},{...ciParams,ref:'refs/tags/v1'},{...ciParams,inputs:{command:'rm -rf /'}}])invalid('github','dispatch_checks',params);
 check('CI dispatch only accepts named check workflow and bounded branch, never arbitrary inputs',true);
 const ciPrepare=async()=>{const response=await run('github','prepare',{action:'dispatch_checks',params:ciParams},ciSession);assert.equal(response.status,200,await response.clone().text());return response.json();};
 const dispatchCount=()=>upstreamCalls.filter(c=>c.url.endsWith('/dispatches')).length;
 const beforeCI=dispatchCount();let ci=await ciPrepare();check('CI prepare has no dispatch side effect',dispatchCount()===beforeCI&&ci.summary.sha===ciHead);
 check('CI prepared token cannot execute',(await run('github','execute',{approvalId:ci.approvalId},ciSession)).status===403);
 let approved=await run('github','confirm',{approvalId:ci.approvalId},ciSession);ci=await approved.json();
 check('CI workspace change invalidates signed dispatch',(await run('github','execute',{approvalId:ci.approvalId},{...ciSession,workspaceId:'other'})).status===403);
 ciHead='e'.repeat(40);check('branch movement requires fresh CI approval',(await run('github','execute',{approvalId:ci.approvalId},ciSession)).status===409&&dispatchCount()===beforeCI);ciHead='d'.repeat(40);
 storeDown=true;check('CI replay ledger outage prevents external dispatch',(await run('github','execute',{approvalId:ci.approvalId},ciSession)).status===503&&dispatchCount()===beforeCI);storeDown=false;
 result=await run('github','execute',{approvalId:ci.approvalId},ciSession);check('confirmed CI dispatch accepted once with no claim of successful checks',result.ok&&(await result.json()).data.accepted&&dispatchCount()===beforeCI+1);
 check('CI replay never dispatches again',(await run('github','execute',{approvalId:ci.approvalId},ciSession)).status===403&&dispatchCount()===beforeCI+1);
 ci=await ciPrepare();approved=await run('github','confirm',{approvalId:ci.approvalId},ciSession);ci=await approved.json();ciStatus=422;result=await run('github','execute',{approvalId:ci.approvalId},ciSession);const ciFailure=await result.json();check('unsupported manual workflow has safe upstream status',result.status===422&&ciFailure.error==='CI_DISPATCH_NOT_SUPPORTED'&&ciFailure.upstreamStatus===422);ciStatus=204;
 check('failed or uncertain dispatch still consumes JTI',(await run('github','execute',{approvalId:ci.approvalId},ciSession)).status===403);
 ciActive=false;check('disabled workflow cannot be prepared',(await run('github','prepare',{action:'dispatch_checks',params:ciParams},ciSession)).status===409);ciActive=true;
 partial=true;p=await prepare('github','push',{repo:'o/r',files:{'x.html':'x'}});await confirm(p);result=await run('github','execute',{approvalId:p.approvalId});check('partial workflow reports branch without retry',result.status===502&&(await result.json()).error==='GITHUB_WORKFLOW_PARTIAL');partial=false;
 p=await prepare('supabase','update',{projectRef:'abcdefgh',table:'orders',filter:'id=eq.5',limit:1,values:{name:'new'}});
 await confirm(p,'supabase');result=await run('supabase','execute',{approvalId:p.approvalId});check('confirmed update succeeds',result.ok);
 const patch=upstreamCalls.find(c=>c.opts.method==='PATCH');
 check('update keeps explicit id filter and limit',new URL(patch.url).searchParams.get('id')==='eq.5'&&new URL(patch.url).searchParams.get('limit')==='1');
 check('external project receives only public key, never management or Studio JWT',patch.opts.headers.apikey==='sb_publishable_public'&&!patch.opts.headers.Authorization&& !JSON.stringify(patch).includes('private-management-token'));
 p=await prepare('supabase','delete',{projectRef:'abcdefgh',table:'orders',filter:'status=eq.old',limit:1});await confirm(p,'supabase');matchIds=[{id:6}];check('changed rows invalidate delete',(await run('supabase','execute',{approvalId:p.approvalId})).status===409);matchIds=[{id:5}];
 p=await prepare('supabase','delete',{projectRef:'abcdefgh',table:'orders',filter:'status=eq.old',limit:1});await confirm(p,'supabase');check('bounded delete supported',(await run('supabase','execute',{approvalId:p.approvalId})).ok);
 p=await prepare('supabase','insert',{projectRef:'abcdefgh',table:'orders',rows:[{name:'new'}]});await confirm(p,'supabase');check('public-key insert supported',(await run('supabase','execute',{approvalId:p.approvalId})).ok);
 const schemaParams={projectRef:'abcdefgh',plan:{tables:[{name:'app_orders',columns:[{name:'label',type:'text'}]}]}};
 invalid('supabase','create_tables',{...schemaParams,sql:'DROP TABLE users'});check('schema operation rejects caller SQL instead of executing it',true);
 const schemaCalls=()=>upstreamCalls.filter(c=>c.url.endsWith('/database/query'));
 p=await prepare('supabase','create_tables',schemaParams);check('schema prepare shows complete generated SQL without executing it',schemaCalls().length===0&&p.summary.sql.includes('FORCE ROW LEVEL SECURITY')&&p.summary.tables[0]==='app_orders');
 check('prepared schema cannot execute without confirmation',(await run('supabase','execute',{approvalId:p.approvalId})).status===403&&schemaCalls().length===0);
 await confirm(p,'supabase');storeDown=true;check('schema creation fails closed if genuine Studio ledger unavailable',(await run('supabase','execute',{approvalId:p.approvalId})).status===503&&schemaCalls().length===0);storeDown=false;
 result=await run('supabase','execute',{approvalId:p.approvalId});check('confirmed schema creation is pinned to selected Management API project',result.ok&&schemaCalls().length===1);
 const schemaRequest=schemaCalls()[0];check('schema uses only management OAuth server-side, never Studio JWT or service role',schemaRequest.opts.headers.Authorization==='Bearer private-management-token'&&!schemaRequest.opts.body.includes('private-management-token')&&!schemaRequest.opts.body.includes('studio-jwt')&&JSON.parse(schemaRequest.opts.body).read_only===false);
 check('schema approval is single use',(await run('supabase','execute',{approvalId:p.approvalId})).status===403&&schemaCalls().length===1);
 p=await prepare('supabase','create_tables',schemaParams);await confirm(p,'supabase');schemaFail=true;check('uncertain DDL failure never returns success',(await run('supabase','execute',{approvalId:p.approvalId})).status===502);const afterSchemaFailure=schemaCalls().length;
 check('uncertain DDL is not automatically replayed',(await run('supabase','execute',{approvalId:p.approvalId})).status===403&&schemaCalls().length===afterSchemaFailure);schemaFail=false;
 health='INACTIVE';check('inactive project rejected',(await run('supabase','prepare',{action:'insert',params:{projectRef:'abcdefgh',table:'orders',row:{name:'x'}}})).status===409);health='ACTIVE_HEALTHY';
 check('project mismatch rejected',(await run('supabase','prepare',{action:'insert',params:{projectRef:'wrongref',table:'orders',row:{name:'x'}}})).status===403);
 check('missing signing secret fails closed',(await run('github','prepare',{action:'create_branch',params:{repo:'o/r',branch:'abu-ali/test'}},ghSession,{})).status===503);
 p=await prepare('github','create_branch',{repo:'o/r',branch:'abu-ali/store-test'});await confirm(p);storeDown=true;const beforeDown=upstreamCalls.length;
 check('missing migration or store outage fails closed',(await run('github','execute',{approvalId:p.approvalId})).status===503);
 check('no provider write on replay store failure',upstreamCalls.slice(beforeDown).every(c=>c.url.startsWith('https://studio-auth.test/')||!['POST','PUT','PATCH','DELETE'].includes(c.opts.method)));storeDown=false;
 for(const key of ['sb_secret_forbidden','service_role'])check('non-public credentials rejected: '+key,(await run('supabase','prepare',{action:'update',params:{projectRef:'abcdefgh',table:'orders',filter:'id=eq.5',limit:1,values:{name:'x'}}},{...sbSession,selected:{...sbSession.selected,anon_key:key}})).status===403);
 console.log(`CONNECTOR OPERATIONS PASSED: ${checks} checks`);
}finally{await db.close();}
