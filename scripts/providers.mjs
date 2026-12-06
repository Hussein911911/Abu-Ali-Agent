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
const { buildImageUrl } = await import('../public/js/pollinations.js');
let count=0;
const check=(label,value)=>{assert.ok(value,label);count++;console.log('  ✓',label);};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let flags={groq:true,gemini:true,openrouter:true}, mode='ok', seenURL, seenOptions;
let resolveStatus;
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
    if(String(url).includes(':streamGenerateContent')) return new Response('data: {"candidates":[{"content":{"parts":[{"text":"Server response"}]},"finishReason":"STOP"}]}\n\n',{headers:{'Content-Type':'text/event-stream'}});
    if(options.body && JSON.parse(options.body).stream) return new Response('data: {"choices":[{"delta":{"content":"Server response"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
    if(String(url).includes(':generateContent')) return Response.json({candidates:[{content:{parts:[{text:'Vision works'}]}}]});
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
check('chat reflects capability loss live',!!root.querySelector('.setup-keys-btn'));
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
await wait(10);check('send waits for in-flight startup discovery',!completed);
resolveStatus(Response.json({groq:true,gemini:false,openrouter:false}));await discovering;
check('send continues after authenticated discovery without local key',(await sending).text==='Server response');
mode='limiter';access.resetProviderStatus();
let blocked;
try { await agent.agentStream({kind:'chat',system:'test',messages:[],onToken(){}}); } catch(e) {blocked=e;}
check('limiter failure remains blocked with accurate error, not local key prompt',blocked?.code==='PROVIDER_UNAVAILABLE' && blocked.message.includes('API_RATE_LIMITER') && !blocked.message.includes('أضف مفتاح Groq'));

mode='limiter';await access.refreshProviderStatus();
check('missing Cloudflare binding is explained without asking for a personal key', access.providerStatusLabel('groq').includes('API_RATE_LIMITER') && access.providerSetupLabel().includes('API_RATE_LIMITER'));
mode='fail';await access.refreshProviderStatus();
check('failed status clears stale flags and reports backend issue',runtime.serverProviders.length===0 && access.providerStatusLabel('groq').includes('انتظر دقيقة'));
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
console.log(`PROVIDERS PASSED: ${count} checks`);
dom.window.close();process.exit(0);
