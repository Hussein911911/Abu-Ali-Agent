import assert from 'node:assert/strict';
import fs from 'node:fs';
import { onRequest } from '../functions/api/[[path]].js';
let count=0;
const check=(name,ok)=>{assert.ok(ok,name);console.log(`  ✓ ${name}`);count++;};
const env={SUPABASE_URL:'https://auth.test',SUPABASE_ANON_KEY:'sb_publishable_test',SUPABASE_OAUTH_CLIENT_ID:'sb-client',SUPABASE_OAUTH_CLIENT_SECRET:'test-sb-oauth-secret',GITHUB_CLIENT_ID:'gh-client',GITHUB_CLIENT_SECRET:'test-gh-oauth-secret',SESSION_SECRET:'test-encryption-key-at-least-32-characters',ALLOW_MISSING_API_RATE_LIMITER:'true'};
let uid='owner-a',calls=[],tokenCalls=0,replayReady=true;
const original=globalThis.fetch;
globalThis.fetch=async(url,options={})=>{
  calls.push({url:String(url),options});
  if(String(url)==='https://auth.test/rest/v1/rpc/studio_confirmation_ready'){assert.equal(options.headers.Authorization,'Bearer user-jwt');return replayReady?Response.json(true):new Response('',{status:404});}
  if(String(url)==='https://auth.test/auth/v1/user') return Response.json({id:uid});
  if(String(url).includes('/oauth/token') || String(url).endsWith('/login/oauth/access_token')) {tokenCalls++;return Response.json({access_token:'test-management-access-token',refresh_token:'test-management-refresh-token',expires_in:3600});}
  if(String(url).endsWith('/v1/organizations')) return Response.json([{id:'org-a',name:'My Org',slug:'my-org'}]);
  if(String(url).endsWith('/v1/projects')) return Response.json([{id:'abcdefghijklmno',name:'My Project',organization_id:'org-a'}]);
  if(String(url).endsWith('/api-keys')) return Response.json([{api_key:'sb_secret_never-expose'},{api_key:'sb_publishable_selected'}]);
  if(String(url).includes('/user/repos?')) return Response.json([{id:1,full_name:'owner/repo',private:true,default_branch:'main'}]);
  if(String(url).includes('api.github.com/repos/owner/repo')) return Response.json({full_name:'owner/repo',default_branch:'main',content:'test-file'});
  throw new Error('unexpected network');
};
const req=(path,method='GET',body,jar='',settings=env,authenticated=true)=>onRequest({request:new Request(`https://studio.test/api/connectors/${path}`,{method,headers:{...(authenticated?{Authorization:'Bearer user-jwt'}:{}),...(method==='POST'?{'Content-Type':'application/json',Origin:'https://studio.test'}:{}),...(jar?{Cookie:jar}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env:settings});
const cookies=res=>res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
try{
  check('authorize rejects anonymous', (await req('supabase/authorize','POST',{},'',env,false)).status===401);
  check('missing env gracefully reports structured setup error',(await (await req('supabase/authorize','POST',{},'',{...env,SUPABASE_OAUTH_CLIENT_ID:''})).json()).error==='CONNECTOR_OAUTH_NOT_CONFIGURED');
  check('missing encryption secret fails closed',(await req('supabase/authorize','POST',{},'',{...env,SESSION_SECRET:''})).status===503);
  // Exercise actual gateway handlers at the production origin (network mocked).
  const productionOrigin='https://abu-ali-agent.pages.dev';
  const expectedCallback=productionOrigin+'/api/connectors/github/callback';
  for (const endpoint of ['/api/connectors/github/authorize','/api/github/start']) {
    const start=await onRequest({request:new Request(productionOrigin+endpoint,{method:'POST',headers:{Authorization:'Bearer test',Origin:productionOrigin}}),env});
    const ticket=await start.json(),jar=cookies(start);
    const launch=await onRequest({request:new Request(ticket.url,{headers:{Cookie:jar}}),env});
    const target=new URL(launch.headers.get('Location'));
    check(endpoint+' generates exact production callback without trailing slash',target.searchParams.get('redirect_uri')===expectedCallback&&target.searchParams.get('client_id')===env.GITHUB_CLIENT_ID);
    const callback=await onRequest({request:new Request(expectedCallback+'?state='+target.searchParams.get('state')+'&code=test',{headers:{Cookie:jar}}),env});
    const exchange=calls.findLast(c=>c.url.endsWith('/login/oauth/access_token'));
    check(endpoint+' token exchange uses identical production callback',callback.status===200&&new URLSearchParams(exchange.options.body).get('redirect_uri')===expectedCallback);
  }
  const settings=fs.readFileSync('public/js/settings.js','utf8');
  check('Settings GitHub button opens native popup rather than legacy redirect',settings.includes("new CustomEvent('studio:oauth', { detail: { provider: 'github' }")&&!settings.includes("fetch('/api/github/start'"));
  let sbJar='',ghJar='';
  for(const provider of ['supabase','github']){
    const start=await req(`${provider}/authorize`,'POST',{});
    const ticket=await start.json();const stateJar=cookies(start);
    check(`${provider} launch ticket contains no OAuth secrets`,start.status===200 && !JSON.stringify(ticket).includes('secret') && ticket.url.startsWith('https://studio.test/api/connectors/'));
    check(`${provider} state cookie is HttpOnly Secure Lax`,/HttpOnly; Secure; SameSite=Lax/.test(start.headers.get('Set-Cookie')));
    const launch=new URL(ticket.url);const state=launch.searchParams.get('state');
    const redirect=await req(`${provider}/authorize?state=${state}`,'GET',undefined,stateJar,env,false);
    const target=new URL(redirect.headers.get('Location'));
    check(`${provider} redirects to pinned OAuth host`,redirect.status===302 && target.hostname===(provider==='supabase'?'api.supabase.com':'github.com'));
    check(`${provider} uses exact callback and S256 PKCE`,target.searchParams.get('redirect_uri')===`https://studio.test/api/connectors/${provider}/callback` && target.searchParams.get('code_challenge_method')==='S256');
    check(`${provider} forged state is rejected`,(await req(`${provider}/callback?state=wrong&code=test`,'GET',undefined,stateJar,env,false)).status===403);
    const callback=await req(`${provider}/callback?state=${state}&code=test`,'GET',undefined,stateJar,env,false);
    const html=await callback.text();const jar=cookies(callback);
    const exchange=calls.findLast(c=>c.url.includes('/oauth/token')||c.url.endsWith('/login/oauth/access_token'));
    const params=new URLSearchParams(exchange.options.body);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(params.get('code_verifier')));
    const expected=Buffer.from(digest).toString('base64url');
    check(`${provider} exchanges same PKCE verifier as challenge`,expected===target.searchParams.get('code_challenge'));
    check(`${provider} popup success uses same-origin postMessage and no tokens`,html.includes('CONNECTOR_OAUTH_SUCCESS') && html.includes('window.location.origin') && !html.includes('test-management-') && !jar.includes('test-management-'));
    check(`${provider} callback clears state and rejects missing cookie replay`,callback.headers.get('Set-Cookie').includes('Max-Age=0') && (await req(`${provider}/callback?state=${state}&code=test`,'GET',undefined,'',env,false)).status===403);
    check(`${provider} status is bound to authenticated owner`,(await (await req(`${provider}/status`,'GET',undefined,jar)).json()).connected===true);
    uid='owner-b';
    check(`${provider} another account cannot access OAuth session`,(await req(`${provider}/${provider==='supabase'?'projects':'repositories'}`,'GET',undefined,jar)).status===401);
    uid='owner-a';
    if(provider==='supabase')sbJar=jar;else ghJar=jar;
  }
  check('Pages readiness probes Studio RPC without Worker binding',(await (await req('github/status','GET',undefined,ghJar)).json()).guardReady===true);
  replayReady=false;
  const unavailable=await (await req('github/status','GET',undefined,ghJar)).json();
  check('missing migration leaves OAuth connected and reports store not ready',unavailable.connected===true&&unavailable.guardReady===false&&unavailable.guardMode==='pages-hmac-studio-replay');
  replayReady=true;
  const list=await (await req('supabase/projects','GET',undefined,sbJar)).json();
  check('projects/orgs return only public selector metadata',list.organizations[0].name==='My Org' && !JSON.stringify(list).includes('token'));
  check('arbitrary project selection denied',(await req('supabase/select','POST',{org_id:'org-b',project_ref:'abcdefghijklmno'},sbJar)).status===403);
  const selected=await req('supabase/select','POST',{org_id:'org-a',project_ref:'abcdefghijklmno'},sbJar);
  const project=await selected.json();
  check('select returns publishable key and refuses secret/service credentials',project.selected.anon_key==='sb_publishable_selected' && project.selected.project_url==='https://abcdefghijklmno.supabase.co' && !JSON.stringify(project).includes('sb_secret_'));
  const repos=await (await req('github/repositories','GET',undefined,ghJar)).json();
  check('repository picker returns accessible repo metadata',repos.repositories[0].name==='owner/repo');
  const repoSelect=await req('github/select','POST',{repository:'owner/repo'},ghJar);ghJar=cookies(repoSelect);
  check('repository selection saved in server session',(await repoSelect.json()).selected.repository==='owner/repo');
  check('repo-scoped proxy rejects arbitrary repo',(await req('github/request','POST',{path:'/repos/other/private/contents/file',method:'GET'},ghJar)).status===403);
  check('repo-scoped proxy reads selected repo',(await req('github/request','POST',{path:'/repos/owner/repo/contents/file',method:'GET'},ghJar)).status===200);
  for (const path of ['/repos/owner/repo/contents/../outside','/repos/owner/repo/contents/%2e%2e/outside','/repos/owner/repo/contents/%2foutside','//evil.test/repos/owner/repo/contents/file']) {
    const before=calls.length;
    const denied=await req('github/request','POST',{path,method:'GET'},ghJar);
    check('proxy blocks traversal/foreign path: '+path,denied.status>=400 && calls.slice(before).every(c=>!c.url.includes('api.github.com')));
  }
  check('proxy refuses writes outside file contents',(await req('github/request','POST',{path:'/repos/owner/repo/pulls',method:'PUT',body:{}},ghJar)).status===403);
  for(const method of ['PUT','POST','PATCH','DELETE']) {
    const before=calls.length;
    check('selected repo raw '+method+' denied', (await req('github/request','POST',{path:'/repos/owner/repo/contents/index.html',method,body:{content:'x'}},ghJar)).status===403);
    check('raw '+method+' never reaches GitHub',calls.slice(before).every(c=>!c.url.includes('api.github.com')));
  }
  check('Pages signs prepare without a Worker binding',(await req('github/prepare','POST',{action:'create_branch',params:{repo:'owner/repo',branch:'abu-ali/test'}},ghJar)).status===200);
  const crossOriginWrite=await onRequest({request:new Request('https://studio.test/api/connectors/github/prepare',{method:'POST',headers:{Authorization:'Bearer user-jwt',Cookie:ghJar,Origin:'https://evil.test','Content-Type':'application/json'},body:JSON.stringify({action:'create_branch',params:{repo:'owner/repo',branch:'abu-ali/test'}})}),env});
  check('high-level write denies foreign origin',crossOriginWrite.status===403);
  check('write operations require POST',(await req('github/execute','GET',undefined,ghJar)).status>=400);
  const workspaceId='11111111-1111-4111-8111-111111111111';
  const wsStart=await req('github/authorize?workspaceId='+workspaceId,'POST',{});
  const wsTicket=await wsStart.json(),wsStateJar=cookies(wsStart),wsState=new URL(wsTicket.url).searchParams.get('state');
  const wsCallback=await req('github/callback?state='+wsState+'&code=test','GET',undefined,wsStateJar,env,false);
  let wsJar=cookies(wsCallback);
  check('secondary workspace gets independent encrypted OAuth cookie',wsJar.includes('session_'+workspaceId)&&!wsJar.includes('test-management-'));
  check('primary OAuth cookie cannot authorize secondary workspace',(await req('github/repositories?workspaceId='+workspaceId,'GET',undefined,ghJar)).status===401);
  const wsSelect=await req('github/select?workspaceId='+workspaceId,'POST',{repository:'owner/repo'},wsJar);wsJar=cookies(wsSelect);
  check('secondary repository selection works independently',wsSelect.ok);
  const primaryPrepared=await (await req('github/prepare','POST',{action:'create_branch',params:{repo:'owner/repo',branch:'abu-ali/workspace-test'}},ghJar)).json();
  check('signed approval cannot move across workspaces even with same provider token and target',(await req('github/confirm?workspaceId='+workspaceId,'POST',{approvalId:primaryPrepared.approvalId},wsJar)).status===403);
  const malformed = await onRequest({request:new Request('https://studio.test/api/connectors/github/request',{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json',Cookie:ghJar},body:'{broken'}),env});
  check('malformed connector body returns specific 400 instead of outage',malformed.status===400&&(await malformed.json()).error==='INVALID_JSON');
  check('non-object connector payload fails safely',(await req('github/request','POST',[],ghJar)).status===400);
  const realNow=Date.now;
  try {
    Date.now=()=>realNow()+3700000;
    const before=tokenCalls;
    const refreshed=await req('github/repositories','GET',undefined,ghJar);
    check('expired access token refreshes server-side',refreshed.status===200&&tokenCalls===before+1&&refreshed.headers.get('Set-Cookie')?.includes('studio_connector_github_session='));
    check('refresh preserves legacy server integration session',refreshed.headers.get('Set-Cookie')?.includes('studio_github='));
    const serialized=JSON.stringify(await refreshed.json());
    check('refresh never returns management credentials',!serialized.includes('test-management-'));
    Date.now=()=>realNow()+8*86400000;
    check('expired encrypted sessions require a new login',(await req('github/repositories','GET',undefined,ghJar)).status===401);
  } finally {Date.now=realNow;}
  const cancelStart=await req('supabase/authorize','POST',{});
  const cancelState=new URL((await cancelStart.json()).url).searchParams.get('state');
  const cancelled=await req(`supabase/callback?state=${cancelState}&error=access_denied`,'GET',undefined,cookies(cancelStart),env,false);
  check('cancelled consent provides safe popup error and clears state',cancelled.status===400&&cancelled.headers.get('Set-Cookie').includes('Max-Age=0')&&(await cancelled.text()).includes('CONNECTOR_OAUTH_ERROR'));
  const disconnected=await req('github/disconnect','POST',{},ghJar);
  check('disconnect expires encrypted session cookies',disconnected.status===200 && disconnected.headers.get('Set-Cookie').includes('Max-Age=0'));
  const before=tokenCalls;
  const badOrigin=new Request('https://studio.test/api/connectors/supabase/authorize',{method:'POST',headers:{Origin:'https://evil.test',Authorization:'Bearer test','Content-Type':'application/json'},body:'{}'});
  check('cross-origin OAuth initialization denied',(await onRequest({request:badOrigin,env})).status===403 && tokenCalls===before);
  console.log(`OAUTH PASSED: ${count} checks`);
}finally{globalThis.fetch=original;}
