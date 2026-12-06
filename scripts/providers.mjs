import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<div id="modal-root"></div><div id="toasts"></div><main></main>', { url: 'https://studio.test', pretendToBeVisual: true });
for (const key of ['window','document','localStorage','navigator','location','CustomEvent','HTMLElement','getComputedStyle','requestAnimationFrame','cancelAnimationFrame']) Object.defineProperty(globalThis,key,{ configurable:true,value:dom.window[key] });
globalThis.matchMedia = window.matchMedia = () => ({ matches:false,addEventListener(){},removeEventListener(){} });
const store = await import('../public/js/store.js');
const { runtime } = await import('../public/js/security.js');
const access = await import('../public/js/provider-access.js');
const { sbConfig } = await import('../public/js/supabase.js');
store.setSettings({supabase:{url:'https://example.supabase.co/rest/v1/'}});
assert.equal(sbConfig().url,'https://example.supabase.co');
const ai = await import('../public/js/ai.js');
const agent = await import('../public/js/agent.js');
const { renderSettingsView } = await import('../public/js/settings.js');
const { renderChatPanel } = await import('../public/js/chat.js');
const tools = await import('../public/js/tools.js');
const { buildImageUrl } = await import('../public/js/pollinations.js');
let count=0;
const check=(label,value)=>{assert.ok(value,label);count++;console.log('  ✓',label);};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let flags={groq:true,gemini:true,openrouter:true}, mode='ok', seenURL, seenOptions;
let resolveStatus;
let unavailableProvider = '';
let inferenceRequests = 0;
globalThis.fetch=async (url,options={})=>{
  seenURL=String(url);seenOptions=options;
  if(url==='/api/providers/status') {
    if(mode==='defer') return new Promise(r=>{resolveStatus=r;});
    if(mode==='limiter') return Response.json({error:'RATE_LIMITER_REQUIRED'},{status:503});
    if(mode==='fail') return Response.json({error:'RATE_LIMITED'},{status:429});
    return Response.json(flags);
  }
  if(String(url).includes('/api/migration/authorize')) return Response.json({error:'disabled'},{status:403});
  if(String(url).includes('/api/ai/')) {
    inferenceRequests++;
    if(unavailableProvider && String(url).includes(`/api/ai/${unavailableProvider}/`)) return Response.json({error:'PROVIDER_NOT_CONFIGURED'},{status:503});
    if(String(url).includes(':streamGenerateContent')) return new Response('data: {"candidates":[{"content":{"parts":[{"text":"Server response"}]},"finishReason":"STOP"}]}\n\n',{headers:{'Content-Type':'text/event-stream'}});
    if(options.body && JSON.parse(options.body).stream) return new Response('data: {"choices":[{"delta":{"content":"Server response"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
    if(String(url).includes(':generateContent')) return Response.json({candidates:[{content:{parts:[{text:'Vision works'}]}}]});
    if(options.body && JSON.parse(options.body).messages?.some(m=>Array.isArray(m.content))) return Response.json({choices:[{message:{content:'Vision fallback works'}}]});
    return Response.json({data:[{id:'test-model'}]});
  }
  throw new Error('Unexpected route');
};
runtime.publicMode=true;
store.setSession({user:{id:'provider-owner'},access_token:'test-jwt',expires_at:Date.now()+3600000});
check('local provider keys initially empty',Object.values(store.state.settings.keys).every(k=>!k));
await access.refreshProviderStatus();
check('status fetch authenticated and same-origin',seenURL==='/api/providers/status' && seenOptions.headers.Authorization==='Bearer test-jwt');
check('server-only providers activate engine chains',agent.configuredProviders().length===3 && agent.engineChain('code').length===3);
check('server flags are not persisted as local keys',Object.values(store.state.settings.keys).every(k=>!k) && !JSON.stringify(store.state.settings).includes('server-managed'));
const root=document.querySelector('main');
let disposeSettings=renderSettingsView(root);
check('all provider cards show server badge', [...root.querySelectorAll('.provider-status')].every(el=>el.textContent.includes('Active via Server (Cloudflare)')));
check('server-active cards keep optional override inputs empty', [...root.querySelectorAll('.provider-key')].every(el=>!el.value));
await ai.testProvider('groq');
check('test connection works without local key',seenURL==='/api/ai/groq/models' && !seenOptions.headers.has('X-Provider-Key'));
const response=await ai.streamChat({provider:'groq',model:'test-model',system:'test',messages:[{role:'user',content:'hello'}],onToken(){}});
check('server-only chat streams without NO_KEY',response.text==='Server response');
check('inference has session auth but no synthetic provider key',seenOptions.headers.get('Authorization')==='Bearer test-jwt' && !seenOptions.headers.has('X-Provider-Key'));
const vision=await ai.visionAnalyze({provider:'gemini',model:'test-model',system:'test',prompt:'inspect',imageDataUrl:'data:image/png;base64,AAAA'});
check('server-only vision uses proxy without personal key',vision==='Vision works' && seenURL.startsWith('/api/ai/gemini/') && !seenOptions.headers.has('X-Provider-Key'));
check('existing free Images remains independent of AI keys',buildImageUrl({prompt:'test'}).includes('pollinations.ai') && !buildImageUrl({prompt:'test'}).includes('key='));
const input=root.querySelector('[data-provider="groq"] .provider-key');
input.value='personal-key-test-1234';input.dispatchEvent(new dom.window.Event('change'));
check('saving override shows personal badge and keeps masking',root.querySelector('[data-provider="groq"] .provider-status').textContent.includes('Personal override saved') && input.value==='••••1234');
await ai.testProvider('groq',store.state.settings.keys.groq);
check('personal key sent only to same-origin proxy override header',seenURL==='/api/ai/groq/models' && seenOptions.headers.get('X-Provider-Key')==='personal-key-test-1234');
input.value='';input.dispatchEvent(new dom.window.Event('change'));
check('clearing personal key restores server badge immediately',root.querySelector('[data-provider="groq"] .provider-status').textContent.includes('Active via Server (Cloudflare)'));
disposeSettings();root.replaceChildren();
const panel=renderChatPanel(root,{mode:'chat'});
check('server-only chat does not prompt for local setup',!root.querySelector('.setup-keys-btn'));
access.resetProviderStatus();
check('status reset never locks authenticated chat',!root.querySelector('.setup-keys-btn'));
await access.refreshProviderStatus();
check('chat unlocks live after capabilities arrive',!root.querySelector('.setup-keys-btn'));
panel.cleanup();root.replaceChildren();
const build=renderChatPanel(root,{mode:'build',projectId:store.createProject('Server build').id});
check('server-only Builder has no local-key setup gate',!root.querySelector('.setup-keys-btn'));
build.cleanup();root.replaceChildren();
// Exercise the real dispatcher, not just the badges/chain helper.
for (const provider of ['groq', 'gemini', 'openrouter']) {
  flags = { groq: false, gemini: false, openrouter: false, [provider]: true };
  await access.refreshProviderStatus();
  for (const kind of ['chat', 'code']) {
    const result = await agent.agentStream({kind,system:'test',messages:[{role:'user',content:'hello'}],onToken(){}});
    check(`${kind} dispatcher sends with only ${provider} server key`,result.engine.provider===provider && result.text==='Server response' && !seenOptions.headers.has('X-Provider-Key'));
  }
}
flags={groq:false,gemini:true,openrouter:false};await access.refreshProviderStatus();
const geminiVision = await ai.visionAnalyze({provider:'gemini',model:'test-model',system:'test',prompt:'inspect',imageDataUrl:'data:image/png;base64,AAAA'});
check('Gemini alone enables image analysis without local keys',geminiVision==='Vision works');
access.resetProviderStatus();mode='defer';
const discovering=access.refreshProviderStatus();await wait(10);
let completed=false;
const sending=agent.agentStream({kind:'chat',system:'test',messages:[{role:'user',content:'hello'}],onToken(){}}).then(r=>{completed=true;return r;});
await wait(10);check('send completes without waiting for in-flight discovery',completed);
resolveStatus(Response.json({groq:true,gemini:false,openrouter:false}));await discovering;
check('send continues after authenticated discovery without local key',(await sending).text==='Server response');
unavailableProvider='groq';access.resetProviderStatus();
const fallback=await agent.agentStream({kind:'chat',system:'test',messages:[],onToken(){}});
check('gateway missing-key error falls through to next server engine',fallback.engine.provider==='openrouter');
unavailableProvider='gemini';
const visionFallback=await tools.visionToUiTool({imageDataUrl:'data:image/png;base64,AAAA',request:'inspect'});
check('vision tool retries next server provider with no discovery',visionFallback.ok && visionFallback.engine.provider==='groq');
unavailableProvider='';
mode='limiter';access.resetProviderStatus();
const withoutStatus = await agent.agentStream({kind:'chat',system:'test',messages:[{role:'user',content:'hello'}],onToken(){}});
check('dispatcher sends even when status endpoint would fail',withoutStatus.text==='Server response');

mode='limiter';await access.refreshProviderStatus();
check('missing Cloudflare binding is explained without asking for a personal key', access.providerStatusLabel('groq').includes('API_RATE_LIMITER') && access.providerSetupLabel().includes('API_RATE_LIMITER'));
mode='fail';await access.refreshProviderStatus();
check('failed status clears stale flags and reports backend issue',runtime.serverProviders.length===0 && access.providerStatusLabel('groq').includes('انتظر دقيقة'));
for (const provider of ['groq','gemini','openrouter']) {
  await ai.testProvider(provider);
  check(`${provider} test reaches gateway despite failed status`,seenURL.startsWith(`/api/ai/${provider}/`) && !seenOptions.headers.has('X-Provider-Key'));
  await ai.fetchModels(provider);
  check(`${provider} models reach gateway without local key/status`,seenURL.startsWith(`/api/ai/${provider}/`));
}
flags={groq:false,gemini:false,openrouter:false};mode='ok';await access.refreshProviderStatus();
check('stale all-false flags do not block server inference',(await agent.agentStream({kind:'code',system:'test',messages:[],onToken(){}})).text==='Server response');
store.setSettings({keys:{groq:'fallback-personal'}});
check('status failure preserves usable personal override',access.providerAvailable('groq'));
store.setSettings({keys:{groq:''}});
mode='ok';flags={groq:'not-a-boolean',gemini:false,openrouter:true};await access.refreshProviderStatus();
check('status parser accepts boolean true only',runtime.serverProviders.join(',')==='openrouter');
mode='defer';const pending=access.refreshProviderStatus();await wait(10);
store.setSession(null);access.resetProviderStatus();
resolveStatus(Response.json({groq:true,gemini:true,openrouter:true}));await pending;
check('late status cannot reactivate a signed-out session',runtime.serverProviders.length===0 && !access.providerAvailable('groq'));
check('signed-out UI asks for auth rather than mandatory personal key',access.providerStatusLabel('groq').includes('Sign in'));
await access.refreshProviderStatus();
check('signed-out discovery performs no authenticated request',runtime.providersStatus==='idle');
const requestCount = inferenceRequests;
await assert.rejects(ai.streamChat({provider:'groq',model:'test',messages:[]}),e=>e.code==='SIGN_IN_REQUIRED');
check('signed-out send is rejected before inference',inferenceRequests===requestCount);
runtime.publicMode=false;
await assert.rejects(ai.streamChat({provider:'groq',model:'test',messages:[]}),e=>e.code==='NO_KEY');
check('local development still requires BYOK',!access.providerAvailable('groq'));
// Concurrent status/agent requests must not rotate the same refresh token twice.
const sb = await import('../public/js/supabase.js');
const savedFetch = globalThis.fetch;
let refreshCalls=0, releaseRefresh;
store.setSession({user:{id:'refresh-owner'},access_token:'old-jwt',refresh_token:'test-refresh-token',expires_at:Date.now()-1000});
globalThis.fetch=async () => { refreshCalls++; return new Promise(resolve=>{releaseRefresh=resolve;}); };
const firstRefresh=sb.ensureFreshToken(), secondRefresh=sb.ensureFreshToken();
await wait(5);
check('concurrent token consumers share one refresh request',refreshCalls===1);
releaseRefresh(Response.json({access_token:'new-jwt',refresh_token:'rotated-refresh-token',expires_in:3600,user:{id:'refresh-owner'}}));
check('all token consumers receive the same fresh session',(await firstRefresh).access_token==='new-jwt' && (await secondRefresh).access_token==='new-jwt');
store.state.session.expires_at=Date.now()-1000;
globalThis.fetch=async()=>Response.json({error:'temporarily unavailable'},{status:503});
await assert.rejects(sb.ensureFreshToken(),/temporarily unavailable/);
check('transient auth failure does not erase a signed-in session',store.state.session?.access_token==='new-jwt');
store.state.session.expires_at=Math.floor(Date.now()/1000)+3600;
globalThis.fetch=async()=>{throw new Error('unnecessary refresh');};
check('seconds-based expiry is recognized as unexpired',(await sb.ensureFreshToken()).access_token==='new-jwt');
runtime.publicMode=true;
let aiAttempts=0, tokenRefreshes=0;
const requests=[];
globalThis.fetch=async(url,options)=>{
  if(String(url).includes('/auth/v1/token')) {
    tokenRefreshes++;
    return Response.json({access_token:'refreshed-on-401',refresh_token:'rotated-refresh-token',expires_in:3600,user:{id:'refresh-owner'}});
  }
  aiAttempts++; requests.push({headers:new Headers(options.headers),body:options.body});
  if(aiAttempts===1) return Response.json({error:'SESSION_EXPIRED'},{status:401});
  return Response.json({data:[{id:'model-after-refresh'}]});
};
await ai.fetchModels('groq');
check('gateway 401 triggers one refresh and one retry',aiAttempts===2 && tokenRefreshes===1);
check('retry sends fresh user bearer, never provider secret',requests[1].headers.get('Authorization')==='Bearer refreshed-on-401' && !requests[1].headers.has('X-Provider-Key'));
aiAttempts=0;tokenRefreshes=0;
globalThis.fetch=async()=>{aiAttempts++;return Response.json({error:'AUTH_UNAVAILABLE'},{status:503});};
await assert.rejects(ai.fetchModels('groq'),e=>e.code==='AUTH_UNAVAILABLE');
check('auth outage is not retried as an expired session',aiAttempts===1 && tokenRefreshes===0);
aiAttempts=0;tokenRefreshes=0;
globalThis.fetch=async(url)=>{
  if(String(url).includes('/auth/v1/token')) {tokenRefreshes++;return Response.json({access_token:'still-rejected',refresh_token:'rotated-refresh-token',expires_in:3600,user:{id:'refresh-owner'}});}
  aiAttempts++;return Response.json({error:'SESSION_EXPIRED'},{status:401});
};
await assert.rejects(ai.fetchModels('groq'),e=>e.code==='SESSION_EXPIRED');
check('repeated gateway auth rejection cannot loop',aiAttempts===2 && tokenRefreshes===1);
globalThis.fetch=savedFetch;
console.log(`PROVIDERS PASSED: ${count} checks`);
dom.window.close();process.exit(0);
