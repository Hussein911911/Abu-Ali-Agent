import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<div id="modal-root"></div><div id="toasts"></div><main></main>', { url: 'https://studio.test', pretendToBeVisual: true });
for (const key of ['window','document','localStorage','navigator','location','CustomEvent','HTMLElement','getComputedStyle','requestAnimationFrame','cancelAnimationFrame']) Object.defineProperty(globalThis,key,{ configurable:true,value:dom.window[key] });
globalThis.matchMedia = window.matchMedia = () => ({ matches:false,addEventListener(){},removeEventListener(){} });
const store = await import('../public/js/store.js');
const { runtime } = await import('../public/js/security.js');
const access = await import('../public/js/provider-access.js');
const { sbConfig } = await import('../public/js/supabase.js');
store.setSettings({supabase:{url:'https://example.supabase.co/rest/v1/'}},{legacyConsent:true});
runtime.publicMode=false;
assert.equal(sbConfig().url,'https://example.supabase.co');
runtime.serverSupabase={url:'https://example.supabase.co',key:'sb_publishable_test-public'};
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
const vision=await ai.visionAnalyze({provider:'gemini',model:'gemini-2.5-flash',system:'test',prompt:'inspect',imageDataUrl:'data:image/png;base64,AAAA'});
check('server-only vision uses proxy without personal key',vision==='Vision works' && seenURL.startsWith('/api/ai/gemini/') && !seenOptions.headers.has('X-Provider-Key'));
check('image URL helper remains independent of text-provider keys',buildImageUrl({prompt:'test'}).includes('pollinations.ai') && !buildImageUrl({prompt:'test'}).includes('key='));
const input=root.querySelector('[data-provider="groq"] .provider-key');
input.value='personal-key-test-1234';input.dispatchEvent(new dom.window.Event('change'));[...document.querySelectorAll('.modal-actions button')].at(-1).click();await new Promise(r=>setTimeout(r,0));
check('saving override shows personal badge and keeps masking',root.querySelector('[data-provider="groq"] .provider-status').textContent.includes('Personal override saved') && input.value==='••••1234');
await ai.testProvider('groq',store.state.settings.keys.groq);
check('personal key sent only to same-origin proxy override header',seenURL==='/api/ai/groq/models' && seenOptions.headers.get('X-Provider-Key')==='personal-key-test-1234');
input.value='';input.dispatchEvent(new dom.window.Event('change'));[...document.querySelectorAll('.modal-actions button')].at(-1).click();await new Promise(r=>setTimeout(r,0));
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
const geminiVision = await ai.visionAnalyze({provider:'gemini',model:'gemini-2.5-flash',system:'test',prompt:'inspect',imageDataUrl:'data:image/png;base64,AAAA'});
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
check('gateway missing-key error falls through to next server engine',fallback.engine.provider==='gemini');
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
store.setSettings({keys:{groq:'fallback-personal'}},{legacyConsent:true});
check('status failure preserves usable personal override',access.providerAvailable('groq'));
store.setSettings({keys:{groq:''}},{legacyConsent:true});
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
const {setServerConfig,loadServerConfig}=await import('../public/js/runtime-config.js');
runtime.publicMode=true;
setServerConfig({supabaseUrl:' https://deployed.supabase.co/// ',supabaseKey:' sb_publishable_deployed ',githubOAuth:true});
store.setSettings({supabase:{url:'https://stale.supabase.co',anonKey:'sb_publishable_stale'}},{legacyConsent:true});
check('deployed runtime overrides stale account/device Supabase settings',sbConfig().url==='https://deployed.supabase.co' && sbConfig().key==='sb_publishable_deployed');
store.setSession(null);
check('account logout cannot replace deployment configuration',sbConfig().key==='sb_publishable_deployed');
store.setSettings({supabase:{url:'https://synced.supabase.co',anonKey:'old-synced-key'}},{legacyConsent:true});
check('synced settings cannot replace deployment configuration',sbConfig().url==='https://deployed.supabase.co');
const settingsCleanup=renderSettingsView(root);
check('Settings does not render deployment credentials or sync controls',!root.querySelector('.sb-url,.sb-key,.sb-sync,.tg-keys,.tg-sync'));
settingsCleanup();root.replaceChildren();
setServerConfig({supabaseUrl:'https://deployed.supabase.co',supabaseKey:'sb_secret_never-public'});
check('runtime rejects secret Supabase keys without falling back to device key',sbConfig().key==='');
globalThis.fetch=async()=>Response.json({publicMode:true,supabaseUrl:'https://new-deployment.supabase.co',supabaseKey:'sb_publishable_new'});
await loadServerConfig();
check('runtime refresh loads server config independently of account settings',sbConfig().key==='sb_publishable_new');
let missingConfigRequests=0;
globalThis.fetch=async()=>{missingConfigRequests++;return Response.json({publicMode:true,supabaseUrl:'',supabaseKey:''});};
await assert.rejects(sb.signIn('fixture@example.test','fixture-password'),e=>e.message.includes('Preview')&&e.message.includes('Production'));
check('missing deployment config stops sign-in before sending credentials',missingConfigRequests===1 && sbConfig().key==='');
globalThis.fetch=savedFetch;
store.setSession({user:{id:'diagnostic-owner'},access_token:'diagnostic-jwt',expires_at:Date.now()+3600000});
let rejectedRequests=0;
globalThis.fetch=async()=>{rejectedRequests++;return Response.json({error:'AUTH_UNAVAILABLE',service:'supabase',upstreamStatus:500},{status:503});};
await assert.rejects(agent.agentStream({kind:'chat',system:'test',messages:[],onToken(){}}),e=>e.code==='AUTH_UNAVAILABLE' && e.message.includes('HTTP 500'));
check('shared auth failure stops AI engine fallback instead of multiplying auth requests',rejectedRequests===1);
rejectedRequests=0;
globalThis.fetch=async()=>{rejectedRequests++;return Response.json({error:'AUTH_RATE_LIMITED',service:'supabase',upstreamStatus:429},{status:429});};
await assert.rejects(agent.agentStream({kind:'chat',system:'test',messages:[],onToken(){}}),e=>e.code==='AUTH_RATE_LIMITED' && e.message.includes('HTTP 429'));
check('auth throttling is not retried across all providers',rejectedRequests===1);
globalThis.fetch=savedFetch;
mode='ok';flags={groq:true,gemini:true,openrouter:true,nvidia:true};
await access.refreshProviderStatus();
check('NIM configured solely via ephemeral authenticated server metadata',access.serverProviderAvailable('nvidia')&&!store.state.settings.keys.nvidia);
check('NIM coder leads code with Gemini then OpenRouter fallback',agent.engineChain('code').map(e=>e.provider).join(',')==='nvidia,gemini,openrouter,groq'&&agent.engineChain('code')[0].model==='qwen/qwen2.5-coder-32b-instruct');
check('NIM planning uses R1 and general uses Nemotron',agent.engineChain('plan')[0].model==='deepseek-ai/deepseek-r1'&&agent.engineChain('chat').find(e=>e.provider==='nvidia').model==='nvidia/llama-3.1-nemotron-70b-instruct');
await ai.streamChat({provider:'nvidia',model:ai.taskModelFor('nvidia','code'),system:'test',messages:[{role:'user',content:'code'}],onToken(){}});
check('NIM uses same-origin authenticated OpenAI stream without browser provider key',seenURL==='/api/ai/nvidia/chat/completions'&&!seenOptions.headers.has('X-Provider-Key')&&JSON.parse(seenOptions.body).stream===true);
const reasoning=await agent.agentStream({kind:'chat',system:'test',messages:[{role:'user',content:'reason carefully step by step'}],onToken(){}});
check('explicit complex reasoning routes automatically to NIM R1',reasoning.engine.provider==='nvidia'&&reasoning.engine.model==='deepseek-ai/deepseek-r1');
unavailableProvider='nvidia';const codeFallback=await agent.agentStream({kind:'code',system:'test',messages:[],onToken(){}});unavailableProvider='';
check('NIM outage falls back to Gemini coder',codeFallback.engine.provider==='gemini');
unavailableProvider='nvidia';const reasonFallback=await agent.agentStream({kind:'reason',system:'test',messages:[],onToken(){}});unavailableProvider='';
check('NIM outage falls back to existing providers',reasonFallback.engine.provider==='gemini');
check('task-aware chains honor requested ordering',agent.engineChain('chat').map(e=>e.provider).join(',')==='groq,gemini,openrouter,nvidia'&&agent.engineChain('reason').map(e=>e.provider).join(',')==='nvidia,gemini,openrouter,groq'&&agent.engineChain('context')[0].provider==='gemini');
check('task classifier covers repo work architecture files and long context',agent.classifyTask({messages:[{role:'user',content:'Review this repo diff'}]})==='code'&&agent.classifyTask({messages:[{role:'user',content:'Plan the architecture'}]})==='reason'&&agent.classifyTask({messages:[{role:'user',content:'Analyze this file'}]})==='context'&&agent.classifyTask({messages:[{role:'user',content:'Summarize\nFile: notes.txt\nShort notes'}]})==='context'&&agent.classifyTask({messages:[{role:'user',content:'x'.repeat(25000)}]})==='context');
const matrixFetch=globalThis.fetch;
for(const kind of ['chat','code','reason','context'])for(const failure of [429,500,502,503,504,'TIMEOUT','NETWORK']){
 const primary=agent.engineChain(kind)[0].provider;let attempts=[];
 globalThis.fetch=async(url,options)=>{
  if(!String(url).includes('/api/ai/'))return matrixFetch(url,options);
  attempts.push(String(url));
  if(String(url).includes('/api/ai/'+primary+'/')){
   if(typeof failure==='string')throw Object.assign(new Error('private error must not surface'),{code:failure});
   return Response.json({error:'PROVIDER_REQUEST_FAILED',upstreamStatus:failure},{status:failure===429?429:502});
  }
  return matrixFetch(url,options);
 };
 const response=await agent.agentStream({kind,system:'test',messages:[{role:'user',content:'hello'}],onToken(){}});
 check(`${kind} ${failure} retries next eligible provider without duplicate answer`,response.text==='Server response'&&response.engine.fallback&&response.engine.provider===agent.engineChain(kind)[1].provider&&attempts.length===(kind==='chat'?2:3));
}
globalThis.fetch=matrixFetch;
check('daily chat uses requested fast Groq preset',agent.engineChain('chat')[0].model==='llama-3.3-70b-versatile');
let manualAttempts=0;globalThis.fetch=async(url,options)=>{if(!String(url).includes('/api/ai/'))return matrixFetch(url,options);manualAttempts++;return Response.json({error:'PROVIDER_REQUEST_FAILED',upstreamStatus:429},{status:429});};
await assert.rejects(ai.streamChat({provider:'groq',model:'llama-3.3-70b-versatile',system:'test',messages:[],onToken(){}}),e=>e.status===429);
check('explicit manual provider is not silently rerouted',manualAttempts===1);globalThis.fetch=matrixFetch;
check('non-transient payload errors and shared auth gates are not retryable',!agent.retryableAutoError({status:400})&&!agent.retryableAutoError({status:429,code:'AUTH_RATE_LIMITED'})&&!agent.retryableAutoError({status:503,code:'LIMITER_UNAVAILABLE'}));
const quotaFetch=globalThis.fetch;let quotaAttempts=0;globalThis.fetch=async()=>{quotaAttempts++;return Response.json({error:'RATE_LIMITED'},{status:429,headers:{'Retry-After':'37'}});};
await assert.rejects(agent.agentStream({kind:'chat',system:'test',messages:[],onToken(){}}),e=>e.code==='RATE_LIMITED'&&e.message.includes('37')&&!e.message.includes('stack'));
check('Studio quota shows polite retry seconds without provider fallback',quotaAttempts===1);globalThis.fetch=quotaFetch;
const nimSettingsCleanup=renderSettingsView(root);
check('no NVIDIA browser key entry field',!root.querySelector('[data-provider="nvidia"] .provider-key'));
nimSettingsCleanup();root.replaceChildren();
const nimFetch=globalThis.fetch;let nimAttempts=0;
globalThis.fetch=async(url,options)=>{
 if(!String(url).includes('/api/ai/'))return nimFetch(url,options);
 nimAttempts++;
 return new Response('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'private reasoning'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
await assert.rejects(ai.streamChat({provider:'nvidia',model:'deepseek-ai/deepseek-r1',system:'test',messages:[],onToken(){throw new Error('reasoning must not be displayed');}}),e=>e.code==='EMPTY_RESPONSE');
check('NIM reasoning-only stream is not mistaken for a completed answer',nimAttempts===1);
nimAttempts=0;
globalThis.fetch=async(url,options)=>{if(!String(url).includes('/api/ai/'))return nimFetch(url,options);nimAttempts++;return new Response('data: {"choices":[{"delta":{"content":"partial answer"}}]}\n\ndata: {"error":{"message":"failure"}}\n\n',{headers:{'Content-Type':'text/event-stream'}});};
await assert.rejects(agent.agentStream({kind:'reason',system:'test',messages:[],onToken(){}}),/stream failed/);
check('NIM partial answer never retries another engine',nimAttempts===1);
// Regression: a valid last event without a newline must not become an empty reply.
for(const provider of ['groq','gemini']){
 globalThis.fetch=async()=>new Response(provider==='gemini'?'data: {"candidates":[{"content":{"parts":[{"text":"آخر حدث"}]},"finishReason":"STOP"}]}':'data: {"choices":[{"delta":{"content":"آخر حدث"},"finish_reason":"stop"}]}',{headers:{'Content-Type':'text/event-stream'}});
 const result=await ai.streamChat({provider,model:provider==='gemini'?'gemini-2.5-flash':'llama-3.3-70b-versatile',system:'test',messages:[]});
 check(provider+' keeps final unterminated SSE event',result.text==='آخر حدث');
}
for(const [payload,status]of [[{error:{code:429,message:'ghp_private 192.0.2.1'}},429],[{error:{status:'UNAUTHENTICATED',message:'ghp_private'}},401],[{error:{message:'ghp_private'}},undefined]]){
 globalThis.fetch=async()=>new Response('data: '+JSON.stringify(payload)+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
 await assert.rejects(ai.streamChat({provider:'groq',model:'llama-3.3-70b-versatile',system:'test',messages:[]}),e=>e.code==='PROVIDER_STREAM_ERROR'&&e.upstreamStatus===status&&!e.message.includes('ghp_private'));
 check('stream failure retains only safe status: '+status,true);
}
globalThis.fetch=async()=>new Response('data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
await assert.rejects(ai.streamChat({provider:'groq',model:'llama-3.3-70b-versatile',system:'test',messages:[]}),e=>e.code==='EMPTY_RESPONSE');check('empty Groq stream never reports success',true);
globalThis.fetch=async()=>Response.json({error:{message:'private fixture'}});
await assert.rejects(ai.streamChat({provider:'groq',model:'llama-3.3-70b-versatile',system:'test',messages:[]}),e=>e.code==='PROVIDER_INVALID_RESPONSE');check('JSON response instead of SSE is diagnosed without raw body',true);
globalThis.fetch=nimFetch;
flags.nvidia=false;await access.refreshProviderStatus();
check('missing NVIDIA secret leaves original routing intact',!agent.engineChain('code').some(e=>e.provider==='nvidia')&&agent.engineChain('code')[0].provider==='gemini');
store.setSession(null);check('logout clears NVIDIA availability',!access.providerAvailable('nvidia'));
console.log(`PROVIDERS PASSED: ${count} checks`);
dom.window.close();process.exit(0);
