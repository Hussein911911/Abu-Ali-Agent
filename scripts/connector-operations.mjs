import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Miniflare} from 'miniflare';
import {ConnectorApprovals} from '../workers/connector-guard/index.js';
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
const mf=new Miniflare({modules:true,script:fs.readFileSync('workers/connector-guard/index.js','utf8'),compatibilityDate:'2026-08-06',durableObjects:{APPROVALS:{className:'ConnectorApprovals',useSQLite:true}}});
try{
 const callGuard=async(action,body)=>mf.dispatchFetch('https://guard/'+action,{method:'POST',body:JSON.stringify(body)});
 const prepared=await (await callGuard('prepare',{uid:'a',record:{op:{action:'test'}}})).json();
 check('durable prepare returns expiring opaque ID',prepared.id&&prepared.expiresAt>Date.now());
 check('unconfirmed consumption rejected',(await callGuard('consume',{uid:'a',id:prepared.id})).status===403);
 check('other owner cannot retrieve approval',(await callGuard('lookup',{uid:'b',id:prepared.id})).status===403);
 await callGuard('confirm',{uid:'a',id:prepared.id});
 const concurrent=await Promise.all([1,2,3].map(()=>callGuard('consume',{uid:'a',id:prepared.id})));
 check('concurrent execution consumes approval exactly once',concurrent.filter(r=>r.ok).length===1);
 const expiredId=crypto.randomUUID();
 const expiredGuard=new ConnectorApprovals({storage:{transaction:fn=>fn({get:async()=>({uid:'expiry-owner',confirmed:true,expiresAt:Date.now()-1})})}});
 const expired=action=>expiredGuard.fetch(new Request('https://guard/'+action,{method:'POST',body:JSON.stringify({uid:'expiry-owner',id:expiredId})}));
 check('expired approval cannot be confirmed or consumed',(await expired('confirm')).status===403&&(await expired('consume')).status===403);
 for(let i=0;i<20;i++)await callGuard('prepare',{uid:'bounded-owner',record:{op:{}}});
 check('pending approvals bounded per owner',(await callGuard('prepare',{uid:'bounded-owner',record:{op:{}}})).status===429);
 const upstreamCalls=[];let matchIds=[{id:5}],health='ACTIVE_HEALTHY',partial=false;
 const upstream=async(url,opts={})=>{
  upstreamCalls.push({url,opts});
  if(url==='https://api.supabase.com/v1/projects')return Response.json([{id:'abcdefgh',organization_id:'org',status:health}]);
  if(url.includes('.supabase.co/rest/v1/'))return Response.json(opts.method==='GET'?matchIds:[{id:5,name:'new'}]);
  if(url.endsWith('/repos/o/r'))return Response.json({default_branch:'main'});
  if(url.includes('/git/ref/heads/'))return Response.json({ref:'refs/heads/abu-ali/test',object:{sha:'abc'}});
  if(url.includes('/contents/')){
   if(opts.method==='PUT')return partial?new Response('',{status:500}):Response.json({});
   return new Response('',{status:404});
  }
  if(url.endsWith('/pulls'))return Response.json({number:7,html_url:'https://github.com/o/r/pull/7'});
  if(url.endsWith('/git/refs'))return Response.json({});
  throw Error('Unexpected upstream '+url);
 };
 const env={CONNECTOR_GUARD:{fetch:(url,opts)=>mf.dispatchFetch(url,opts)}};
 const ghSession={access:'private-gh-token',repositories:['o/r']};
 const sbSession={access:'private-management-token',selected:{selected_project_ref:'abcdefgh',selected_org_id:'org',anon_key:'sb_publishable_public'}};
 const run=async(provider,action,body,session=provider==='github'?ghSession:sbSession,customEnv=env)=>connectorOperation({provider,action,body,session,uid:'owner',env:customEnv,upstream,json:(data,status=200)=>Response.json(data,{status}),publicKey:key=>key.startsWith('sb_publishable_')?key:null});
 const prepare=async(provider,action,params)=>{const response=await run(provider,'prepare',{action,params});assert.equal(response.status,200,await response.clone().text());return response.json();};
 let p=await prepare('github','push',{repo:'o/r',files:{'index.html':'أهلاً'}});
 check('prepare does not write upstream',upstreamCalls.every(c=>!['POST','PUT','PATCH','DELETE'].includes(c.opts.method)));
 check('execute requires server confirmation',(await run('github','execute',{approvalId:p.approvalId})).status===403);
 check('repository target change invalidates confirmation',(await run('github','confirm',{approvalId:p.approvalId},{...ghSession,selected:{repository:'o/other'}})).status===403);
 await run('github','confirm',{approvalId:p.approvalId});
 let result=await run('github','execute',{approvalId:p.approvalId});
 check('confirmed workflow opens PR',(await result.json()).data.number===7);
 const put=upstreamCalls.find(c=>c.opts.method==='PUT');
 check('file commits always specify feature branch',JSON.parse(put.opts.body).branch.startsWith('abu-ali/'));
 check('no merge or default branch write',!upstreamCalls.some(c=>c.url.endsWith('/merge'))&&JSON.parse(put.opts.body).branch!=='main');
 check('replay denied',(await run('github','execute',{approvalId:p.approvalId})).status===403);
 check('unselected repo denied',(await run('github','prepare',{action:'create_branch',params:{repo:'o/other',branch:'abu-ali/test'}})).status===403);
 for(const action of ['create_branch','create_pull_request']){
  p=await prepare('github',action,{repo:'o/r',branch:'abu-ali/test',head:'abu-ali/test',title:'Review'});await run('github','confirm',{approvalId:p.approvalId});check(action+' supported',(await run('github','execute',{approvalId:p.approvalId})).ok);
 }
 partial=true;p=await prepare('github','push',{repo:'o/r',files:{'x.html':'x'}});await run('github','confirm',{approvalId:p.approvalId});result=await run('github','execute',{approvalId:p.approvalId});check('partial workflow reports branch without retry',result.status===502&&(await result.json()).error==='GITHUB_WORKFLOW_PARTIAL');partial=false;
 p=await prepare('supabase','update',{projectRef:'abcdefgh',table:'orders',filter:'id=eq.5',limit:1,values:{name:'new'}});
 await run('supabase','confirm',{approvalId:p.approvalId});result=await run('supabase','execute',{approvalId:p.approvalId});check('confirmed update succeeds',result.ok);
 const patch=upstreamCalls.find(c=>c.opts.method==='PATCH');
 check('update keeps explicit id filter and limit',new URL(patch.url).searchParams.get('id')==='eq.5'&&new URL(patch.url).searchParams.get('limit')==='1');
 check('external project receives only public key, never management or Studio JWT',patch.opts.headers.apikey==='sb_publishable_public'&&!patch.opts.headers.Authorization&& !JSON.stringify(patch).includes('private-management-token'));
 p=await prepare('supabase','delete',{projectRef:'abcdefgh',table:'orders',filter:'status=eq.old',limit:1});await run('supabase','confirm',{approvalId:p.approvalId});matchIds=[{id:6}];check('changed rows invalidate delete',(await run('supabase','execute',{approvalId:p.approvalId})).status===409);matchIds=[{id:5}];
 p=await prepare('supabase','delete',{projectRef:'abcdefgh',table:'orders',filter:'status=eq.old',limit:1});await run('supabase','confirm',{approvalId:p.approvalId});check('bounded delete supported',(await run('supabase','execute',{approvalId:p.approvalId})).ok);
 p=await prepare('supabase','insert',{projectRef:'abcdefgh',table:'orders',rows:[{name:'new'}]});await run('supabase','confirm',{approvalId:p.approvalId});check('public-key insert supported',(await run('supabase','execute',{approvalId:p.approvalId})).ok);
 health='INACTIVE';check('inactive project rejected',(await run('supabase','prepare',{action:'insert',params:{projectRef:'abcdefgh',table:'orders',row:{name:'x'}}})).status===409);health='ACTIVE_HEALTHY';
 check('project mismatch rejected',(await run('supabase','prepare',{action:'insert',params:{projectRef:'wrongref',table:'orders',row:{name:'x'}}})).status===403);
 check('missing guard fails closed',(await run('github','prepare',{action:'create_branch',params:{repo:'o/r',branch:'abu-ali/test'}},ghSession,{})).status===503);
 for(const key of ['sb_secret_forbidden','service_role'])check('non-public credentials rejected: '+key,(await run('supabase','prepare',{action:'update',params:{projectRef:'abcdefgh',table:'orders',filter:'id=eq.5',limit:1,values:{name:'x'}}},{...sbSession,selected:{...sbSession.selected,anon_key:key}})).status===403);
 console.log(`CONNECTOR OPERATIONS PASSED: ${checks} checks`);
}finally{await mf.dispose();}
