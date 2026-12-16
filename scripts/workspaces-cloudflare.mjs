import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {PGlite} from '@electric-sql/pglite';
import {onRequest} from '../functions/api/[[path]].js';
const dom=new JSDOM('<div></div>',{url:'https://studio.test'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage});
const store=await import('../public/js/store.js');
const connectors=await import('../public/js/connectors.js');
let checks=0;const check=(label,ok)=>{assert.ok(ok,label);checks++;console.log('  ✓ '+label);};
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
store.setSession({user:{id:A},access_token:'fixture-a',expires_at:Date.now()+3600000});
const old=store.createConversation({title:'Primary chat'}),project=store.createProject('Primary project');
const profile=connectors.saveProfile({type:'github',name:'Primary repo',config:{oauth:true,authMode:'oauth',repo:'owner/primary'}}).profile;
check('primary workspace retains existing history/projects',store.sortedRows('conversations')[0].id===old.id&&store.getRow('projects',project.id));
check('workspace native target inherited by new chat',connectors.activeProfiles(store.createConversation().id).some(p=>p.id===profile.id));
const child=store.createConversation();store.setSettings({handoffs:{[child.id]:{linkedChatId:old.id}}});
check('linked chats inherit no authorization',connectors.activeProfiles(child.id).length===0);
const second=store.createWorkspace('Second workspace');
check('switch starts clean New Chat without active project',store.state.ui.conversationId===null&&store.state.ui.projectId===null);
check('history, projects, targets isolated',store.sortedRows('conversations').length===0&&store.sortedRows('projects').length===0&&connectors.getProfiles().length===0&&!store.getRow('conversations',old.id));
store.renameWorkspace(second,'Renamed workspace');const secondChat=store.createConversation({title:'Second chat'});
check('rows stamped with workspace ID',secondChat.workspace_id===second);
store.switchWorkspace('primary');check('returning primary restores only its rows',store.getRow('conversations',old.id)&&!store.getRow('conversations',secondChat.id));
store.flushSave();store.setSession({user:{id:B},access_token:'fixture-b',expires_at:Date.now()+3600000});check('other account cannot see workspace names or targets',store.workspaceList().length===1&&connectors.getProfiles().length===0);
store.setSession({user:{id:A},access_token:'fixture-a',expires_at:Date.now()+3600000});check('account reload restores workspace metadata',store.workspaceList().some(w=>w.id===second&&w.name==='Renamed workspace'));
check('legacy client-side Cloudflare token storage rejected',!connectors.saveProfile({type:'cloudflare',name:'Unsafe',config:{accountId:'a'.repeat(32)},secrets:{apiToken:'must-not-be-stored'}}).ok);
const db=new PGlite();
await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);INSERT INTO auth.users VALUES('${A}'),('${B}');CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;GRANT USAGE ON SCHEMA auth TO anon,authenticated;GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;CREATE TABLE public.projects(id uuid PRIMARY KEY,user_id uuid,name text);CREATE TABLE public.conversations(id uuid PRIMARY KEY,user_id uuid,title text);INSERT INTO public.projects VALUES(gen_random_uuid(),'${A}','Keep');`);
await db.exec(fs.readFileSync('supabase/migrations/20261205_connector_confirmation_replay.sql','utf8'));
await db.exec(fs.readFileSync('supabase/migrations/20261206_workspaces_cloudflare.sql','utf8'));
check('migration defaults existing data to primary',(await db.query('SELECT name,workspace_id FROM projects')).rows[0].workspace_id==='primary');
await db.exec(fs.readFileSync('supabase/migrations/20261206_workspaces_cloudflare.sql','utf8'));
await db.exec('GRANT TRUNCATE,TRIGGER,REFERENCES ON studio_cloudflare_connections TO authenticated');
await db.exec(fs.readFileSync('supabase/migrations/20261207_cloudflare_vault_privileges.sql','utf8'));
check('migration reruns without losing existing rows',(await db.query('SELECT count(*)::int AS n FROM projects')).rows[0].n===1);
const env={SUPABASE_URL:'https://auth.test',SUPABASE_ANON_KEY:'sb_publishable_studio',SESSION_SECRET:'fixture-session-secret-with-more-than-32-characters',ALLOW_MISSING_API_RATE_LIMITER:'true'};
const serverToken='CF_server_environment_fixture_12345678901234567890',rotatedToken='CF_rotated_environment_fixture_12345678901234567890';
const token='CF_fixture_very_scoped_token_12345678901234567890';
const accountId='a'.repeat(32),deploymentId='33333333-3333-4333-8333-333333333333';
let uid=A,calls=[],cfFail=false;const originalFetch=globalThis.fetch;
const response=result=>Response.json({success:true,result});
globalThis.fetch=async(input,options={})=>{
 const url=new URL(input);calls.push({url:url.href,method:options.method||'GET',auth:options.headers?.Authorization,body:options.body});
 if(url.href==='https://auth.test/auth/v1/user')return Response.json({id:uid});
 if(url.origin==='https://auth.test'){
  assert.equal(options.headers.Authorization,'Bearer studio-jwt');await db.exec(`SET ROLE authenticated;SET request.jwt.claim.sub='${uid}'`);
  try{
   if(url.pathname.includes('/rpc/studio_confirmation_ready'))return Response.json((await db.query('SELECT studio_confirmation_ready() AS ok')).rows[0].ok);
   if(url.pathname.includes('/rpc/studio_consume_confirmation')){const body=JSON.parse(options.body);return Response.json((await db.query('SELECT studio_consume_confirmation($1::uuid,$2::timestamptz) AS ok',[body.p_jti,body.p_expires_at])).rows[0].ok);}
   if(url.pathname==='/rest/v1/studio_cloudflare_connections'){
    const ws=url.searchParams.get('workspace_id').slice(3);
    if(options.method==='GET')return Response.json((await db.query('SELECT encrypted_session FROM studio_cloudflare_connections WHERE workspace_id=$1',[ws])).rows);
    if(options.method==='DELETE'){await db.query('DELETE FROM studio_cloudflare_connections WHERE workspace_id=$1',[ws]);return new Response(null,{status:204});}
    const body=JSON.parse(options.body);assert.ok(!body.encrypted_session.includes(token));await db.query('INSERT INTO studio_cloudflare_connections(user_id,workspace_id,encrypted_session) VALUES($1,$2,$3) ON CONFLICT(user_id,workspace_id) DO UPDATE SET encrypted_session=excluded.encrypted_session',[body.user_id,body.workspace_id,body.encrypted_session]);return new Response(null,{status:204});
   }
  }finally{await db.exec('RESET ROLE');}
 }
 if(url.origin==='https://api.cloudflare.com'){
  assert.ok([token,serverToken,rotatedToken].some(value=>options.headers.Authorization==='Bearer '+value));
  if(cfFail)return Response.json({success:false,errors:[{message:token}]},{status:403});
  if(url.pathname.endsWith('/accounts'))return response([{id:accountId,name:'Fixture account'}]);
  if(url.pathname.endsWith('/tokens/verify'))return response({status:'active'});
  if(url.pathname.endsWith('/pages/projects'))return response([{name:'studio-pages',production_branch:'main',deployment_configs:{production:{env_vars:{SECRET:{value:'must-not-leak',type:'secret_text'}}}}}]);
  if(url.pathname.endsWith('/workers/scripts'))return response([{id:'studio-worker'}]);
  if(url.pathname.endsWith('/pages/projects/studio-pages'))return response({production_branch:'main',deployment_configs:{production:{env_vars:{SECRET:{value:'must-not-leak',type:'secret_text'},PUBLIC:{value:'also-mask'}}}}});
  if(url.pathname.endsWith('/settings'))return response({bindings:[{name:'WORKER_SECRET',type:'secret_text',text:'must-not-leak'}]});
  if(url.pathname.endsWith('/retry')||(url.pathname.endsWith('/deployments')&&options.method==='POST'))return response({id:deploymentId,latest_stage:{status:'active'},created_on:'2026-12-03T00:00:00Z'});
  if(url.pathname.endsWith('/deployments/'+deploymentId))return response({id:deploymentId,latest_stage:{status:'failure'}});
  if(url.pathname.endsWith('/deployments'))return response([{id:deploymentId,latest_stage:{status:'failure'},deployment_trigger:{metadata:{branch:'main',commit_hash:'abc123'}},created_on:'2026-12-03T00:00:00Z'}]);
 }
 throw new Error('Unexpected mocked URL');
};
const request=(action,body,ws='primary',origin='https://studio.test',authenticated=true)=>onRequest({request:new Request(`https://studio.test/api/connectors/cloudflare/${action}${action.includes('?')?'&':'?'}workspaceId=${ws}`,{method:body===undefined?'GET':'POST',headers:{...(authenticated?{Authorization:'Bearer studio-jwt'}:{}),...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env});
try{
 check('anonymous Cloudflare routes rejected',(await request('status',undefined,'primary','https://studio.test',false)).status===401);
 check('cross-origin credential submission rejected',(await request('connect',{accountId,token},'primary','https://evil.test')).status===403);
 check('global API key rejected',(await request('connect',{accountId,token:'a'.repeat(37)})).status===400);
 let res=await request('connect',{accountId,token});check('scoped API token verified and saved encrypted',res.ok&&!JSON.stringify(await res.json()).includes(token));
 const ciphertext=(await db.query('SELECT encrypted_session FROM studio_cloudflare_connections')).rows[0].encrypted_session;check('ciphertext does not contain credential',!ciphertext.includes(token)&&!ciphertext.includes('access'));
 await db.exec(`SET ROLE authenticated;SET request.jwt.claim.sub='${B}'`);
 check('another user cannot update or delete ciphertext',(await db.query("UPDATE studio_cloudflare_connections SET encrypted_session='forged' RETURNING user_id")).rows.length===0&&(await db.query('DELETE FROM studio_cloudflare_connections RETURNING user_id')).rows.length===0);
 await assert.rejects(()=>db.exec('TRUNCATE studio_cloudflare_connections'));check('authenticated TRUNCATE denied despite provider default grants',true);
 await db.exec('RESET ROLE');
 check('server status exposes no credential',!JSON.stringify(await (await request('status')).json()).includes(token));
 uid=B;check('second user cannot read first user connection',!(await (await request('status')).json()).connected);uid=A;
 check('second workspace cannot use first workspace connection',!(await (await request('status',undefined,second)).json()).connected);
 check('resource list contains Pages and Workers',(await (await request('resources')).json()).resources.length===2);
 check('target selection verified live',(await request('select',{kind:'pages',name:'studio-pages'})).ok);
 const names=await (await request('read?action=env_names')).json();check('environment values never returned',names.data.length===2&&!JSON.stringify(names).includes('must-not-leak')&&!JSON.stringify(names).includes('also-mask'));
 const deployments=await (await request('read?action=deployments')).json();check('deployment metadata contains status branch commit timestamp',deployments.data[0].status==='failure'&&deployments.data[0].branch==='main'&&deployments.data[0].commit==='abc123'&&deployments.data[0].created_at);
 let prepared=await (await request('prepare',{action:'trigger_deployment',params:{project:'studio-pages'}})).json();
 const writes=()=>calls.filter(c=>c.url.startsWith('https://api.cloudflare.com/')&&c.method==='POST').length;
 const before=writes();check('prepare does not trigger deployment',before===0);
 check('prepared token cannot execute',(await request('execute',{approvalId:prepared.approvalId})).status===403&&writes()===before);
 let approved=await (await request('confirm',{approvalId:prepared.approvalId})).json();
 check('confirmed deployment triggers once',(await request('execute',{approvalId:approved.approvalId})).ok&&writes()===before+1);
 check('replay cannot trigger another deployment',(await request('execute',{approvalId:approved.approvalId})).status===403&&writes()===before+1);
 prepared=await (await request('prepare',{action:'trigger_deployment',params:{project:'studio-pages',deploymentId}})).json();approved=await (await request('confirm',{approvalId:prepared.approvalId})).json();check('failed deployment retry uses confirmed route',(await request('execute',{approvalId:approved.approvalId})).ok&&calls.some(c=>c.url.endsWith('/retry')&&c.method==='POST'));
 prepared=await (await request('prepare',{action:'trigger_deployment',params:{project:'studio-pages'}})).json();
 await request('select',{kind:'worker',name:'studio-worker'});
 check('target change invalidates pending confirmation',(await request('confirm',{approvalId:prepared.approvalId})).status===403);
 check('Worker cannot be deployed by Pages action',(await request('prepare',{action:'trigger_deployment',params:{project:'studio-worker'}})).status===403);
 check('Worker environment bindings expose names only',!JSON.stringify(await (await request('read?action=env_names')).json()).includes('must-not-leak'));
 cfFail=true;const error=await request('resources');check('upstream token errors are redacted',error.status===403&&!(await error.text()).includes(token));cfFail=false;
 check('Studio JWT never forwarded to Cloudflare',calls.filter(c=>c.url.startsWith('https://api.cloudflare.com/')).every(c=>c.auth==='Bearer '+token));
 await request('disconnect',{});check('disconnect removes connection only',(await db.query('SELECT count(*)::int AS n FROM studio_cloudflare_connections')).rows[0].n===0&&(await db.query('SELECT count(*)::int AS n FROM projects')).rows[0].n===1);
 // Environment fallback: credentials never leave env, selections remain owner/workspace scoped.
 env.CLOUDFLARE_API_TOKEN=serverToken;env.CLOUDFLARE_ACCOUNT_ID=accountId;
 const auto=await (await request('status')).json();
 check('environment token automatically connects without manual submission',auto.connected&&auto.source==='server_env'&&!auto.accountRequired&&!JSON.stringify(auto).includes(serverToken));
 const beforeResources=calls.length;await request('resources');
 check('environment token is used only for Cloudflare Authorization',calls.slice(beforeResources).some(c=>c.url.includes('api.cloudflare.com')&&c.auth==='Bearer '+serverToken));
 await request('select',{kind:'pages',name:'studio-pages'});
 const blob=(await db.query('SELECT encrypted_session FROM studio_cloudflare_connections WHERE user_id=$1 AND workspace_id=$2',[A,'primary'])).rows[0].encrypted_session;
 const aes=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.SESSION_SECRET)),'AES-GCM',false,['decrypt']);
 const bytes=Buffer.from(blob,'base64');const marker=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12)},aes,bytes.subarray(12))));
 check('environment token is not persisted even inside encrypted vault payload',marker.source==='server_env'&&!('access' in marker)&&!JSON.stringify(marker).includes(serverToken));
 check('environment target restored only for same owner/workspace',(await (await request('status')).json()).selected.name==='studio-pages'&&(await (await request('status',undefined,second)).json()).selected===null);
 uid=B;const otherUser=await (await request('status')).json();check('shared environment does not share another user selection',otherUser.connected&&otherUser.source==='server_env'&&otherUser.selected===null);uid=A;
 prepared=await (await request('prepare',{action:'trigger_deployment',params:{project:'studio-pages'}})).json();
 check('signed approvals never contain environment credential',!Buffer.from(prepared.approvalId.split('.')[0],'base64url').toString().includes(serverToken));
 const envBefore=writes();check('environment deployment still requires confirmation',(await request('execute',{approvalId:prepared.approvalId})).status===403&&writes()===envBefore);
 approved=await (await request('confirm',{approvalId:prepared.approvalId})).json();
 check('environment deployment executes once through JTI guard',(await request('execute',{approvalId:approved.approvalId})).ok&&(await request('execute',{approvalId:approved.approvalId})).status===403&&writes()===envBefore+1);
 prepared=await (await request('prepare',{action:'trigger_deployment',params:{project:'studio-pages'}})).json();env.CLOUDFLARE_API_TOKEN=rotatedToken;
 check('environment token rotation invalidates pending approval',(await request('confirm',{approvalId:prepared.approvalId})).status===403);env.CLOUDFLARE_API_TOKEN=serverToken;
 env.CLOUDFLARE_ACCOUNT_ID='b'.repeat(32);check('account configuration change clears old selected target',(await (await request('status')).json()).selected===null);env.CLOUDFLARE_ACCOUNT_ID=accountId;
 check('fixed environment account cannot be overridden without personal token',(await request('connect',{accountId:'b'.repeat(32)})).status===403);
 await request('connect',{accountId,token});const personalStatus=await (await request('status')).json();const personalBefore=calls.length;await request('resources');
 check('saved personal credential takes precedence over environment',personalStatus.source==='user_token'&&calls.slice(personalBefore).filter(c=>c.url.includes('api.cloudflare.com')).every(c=>c.auth==='Bearer '+token));
 const detached=await (await request('disconnect',{})).json();check('personal disconnect returns to environment default',detached.connected&&detached.source==='server_env'&&detached.selected===null);
 delete env.CLOUDFLARE_ACCOUNT_ID;
 check('optional account setting reports discovery needed without token prompt',(await (await request('status')).json()).accountRequired===true);
 const accounts=await (await request('accounts')).json();check('account discovery returns only safe metadata',accounts.accounts[0].id===accountId&&!JSON.stringify(accounts).includes(serverToken));
 check('account can be selected with environment token and no client token',(await request('connect',{accountId})).ok);
 await request('select',{kind:'worker',name:'studio-worker'});
 check('environment Worker selection stays read-only',(await request('prepare',{action:'trigger_deployment',params:{project:'studio-worker'}})).status===403);
 delete env.CLOUDFLARE_API_TOKEN;
 check('removing environment token disconnects environment marker instead of reusing saved secret',!(await (await request('status')).json()).connected);
 env.CLOUDFLARE_API_TOKEN='a'.repeat(37);check('global API key cannot be used through environment fallback',(await request('status')).status===503);
 console.log(`WORKSPACES/CLOUDFLARE PASSED: ${checks} checks`);
}finally{globalThis.fetch=originalFetch;await db.close();dom.window.close();}
