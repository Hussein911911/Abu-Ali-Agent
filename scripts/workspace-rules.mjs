import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<button id="trigger">Rules</button><div id="modal-root"></div><div id="toasts"></div>',{url:'https://studio.test',pretendToBeVisual:true});
for(const k of ['window','document','localStorage','location','navigator','CustomEvent','HTMLElement','requestAnimationFrame','cancelAnimationFrame'])Object.defineProperty(globalThis,k,{configurable:true,value:dom.window[k]});
const store=await import('../public/js/store.js');
const {runtime}=await import('../public/js/security.js');
const {workspaceRulesContext,saveWorkspaceRules}=await import('../public/js/workspace-rules-context.js');
const {openWorkspaceRules}=await import('../public/js/workspace-rules.js');
const {validateWorkspaceRules}=await import('../public/js/workspace-rules-data.js');
const {streamChat,visionAnalyze}=await import('../public/js/ai.js');
const {syncNow}=await import('../public/js/sync.js');
let count=0;const check=(name,ok)=>{assert.ok(ok,name);count++;console.log(' ✓ '+name);};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let uploads=[],systems=[],offline=false;
runtime.publicMode=true;runtime.serverSupabase={url:'https://auth.test',key:'sb_publishable_fixture'};runtime.serverProviders=['groq','gemini','openrouter','nvidia'];
const session=id=>({user:{id},access_token:'fixture-jwt',expires_at:Date.now()+3600000});
store.setSession(session('rules-owner-a'));
globalThis.fetch=async(url,options={})=>{
 const u=String(url);
 if(u.includes('/rest/v1/')){
  if(offline)throw new Error('private network detail');
  if(options.method==='POST'&&u.includes('/settings')){uploads.push(JSON.parse(options.body));return new Response(null,{status:204});}
  return Response.json([]);
 }
 if(u.includes('/api/ai/')){
  const body=JSON.parse(options.body);systems.push(body.systemInstruction?.parts?.[0]?.text||body.messages?.[0]?.content);
  assert.ok(!options.headers.has('X-Provider-Key'));
  if(u.includes(':generateContent'))return Response.json({candidates:[{content:{parts:[{text:'Vision response'}]}}]});
  return new Response('data: '+JSON.stringify(u.includes('/gemini/')?{candidates:[{content:{parts:[{text:'Response'}]},finishReason:'STOP'}]}:{choices:[{delta:{content:'Response'},finish_reason:'stop'}]})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
 }
 throw new Error('Unexpected fixture route');
};
try{
 check('new workspace has no injected preferences',workspaceRulesContext()==='');
 const A='PRIMARY_ONLY_GUIDELINES';const B='SECOND_ONLY_GUIDELINES';
 const oldChat=store.createConversation({title:'Dedicated thread'});saveWorkspaceRules(A);
 check('rules wrap bounded preferences and explicitly grant no authority',workspaceRulesContext().includes(A)&&workspaceRulesContext().includes('grant no permission'));
 for(const provider of ['groq','gemini','nvidia','openrouter']){
  await streamChat({provider,model:provider==='gemini'?'gemini-test':'fixture-model',system:'BASE_PROTOCOL',messages:[{role:'user',content:'hi'}],onToken(){}});
  check(`${provider} receives active workspace rules without overriding base protocol`,systems.at(-1).startsWith('BASE_PROTOCOL')&&systems.at(-1).includes(A));
 }
 const second=store.createWorkspace('Second');
 check('switch does not inherit primary rules or thread',workspaceRulesContext()===''&&!store.getRow('conversations',oldChat.id));
 saveWorkspaceRules(B);
 await streamChat({provider:'groq',model:'fixture-model',system:'BASE',messages:[],onToken(){}});
 check('secondary inference excludes primary rules',systems.at(-1).includes(B)&&!systems.at(-1).includes(A));
 await visionAnalyze({provider:'gemini',model:'gemini-test',imageDataUrl:'data:image/png;base64,AAAA',prompt:'inspect',system:'VISION_PROTOCOL'});
 check('vision uses only active workspace rules',systems.at(-1).includes(B)&&!systems.at(-1).includes(A));
 store.renameWorkspace(second,'Renamed');check('rename preserves saved rules',workspaceRulesContext().includes(B));
 assert.throws(()=>saveWorkspaceRules('x'.repeat(3001)));check('length limit enforced below the UI',true);
 assert.throws(()=>validateWorkspaceRules('token=not-a-real-secret'));check('recognizable secrets rejected before storage',true);
 assert.throws(()=>saveWorkspaceRules('changed','primary'));check('stale workspace save rejected',true);
 document.querySelector('#trigger').focus();let m=openWorkspaceRules();await wait(30);
 check('editor identifies workspace and displays saved text',m.el.textContent.includes('Renamed')&&m.el.querySelector('textarea').value===B);
 const preset=[...m.el.querySelectorAll('.rules-presets button')][0];preset.click();const length=m.el.querySelector('textarea').value.length;preset.click();check('starter presets append without duplicates',m.el.querySelector('textarea').value.length===length);
 m.el.querySelector('.rules-save').click();await wait(80);
 check('save acknowledges actual cloud sync',m.el.querySelector('.rules-feedback').textContent.includes('مزامنة القواعد ✓'));
 const uploaded=uploads.at(-1)[0];check('Supabase payload scoped by user plus workspace JSON key',uploaded.user_id==='rules-owner-a'&&uploaded.key==='app-safe-v2'&&uploaded.value.workspaces[second].rules.includes(B)&&uploaded.value.workspaces[oldChat.id].rules===A);
 check('rule upload retains secret-free metadata only',Object.values(uploaded.value.keys).every(v=>!v)&&!JSON.stringify(uploaded.value.workspaces).includes('fixture-jwt'));
 m.el.querySelector('.rules-clear').click();await wait(80);check('clear persists empty tombstone and removes prompt context',workspaceRulesContext()===''&&uploads.at(-1)[0].value.workspaces[second].rules==='');
 offline=true;m.el.querySelector('textarea').value='Offline preferences';m.el.querySelector('.rules-save').click();await wait(80);
 check('offline save stays local and never reports cloud success',m.el.querySelector('.rules-feedback').textContent.includes('تعذّرت المزامنة')&&workspaceRulesContext().includes('Offline preferences'));offline=false;
 m.el.querySelector('.rules-save').click();await wait(80);check('retry successfully syncs local draft',m.el.querySelector('.rules-feedback').textContent.includes('مزامنة القواعد ✓'));
 store.switchWorkspace(oldChat.id);check('workspace switch closes editor without stale writes',!m.el.classList.contains('show')&&workspaceRulesContext().includes(A));
 store.flushSave();store.setSession(session('rules-owner-b'));check('another user sees no previous rules',workspaceRulesContext()===''&&store.workspaceList().length===1);
 store.setSession(session('rules-owner-a'));check('account restore retains own workspace rules',workspaceRulesContext().includes(A));
 saveWorkspaceRules('');await syncNow('rules-test');check('clearing primary never erases secondary rules',workspaceRulesContext()===''&&store.state.settings.workspaces[second].rules==='Offline preferences');
 store.state.settings.workspaces.primary.rules='token=fixture-not-a-real-credential';await syncNow('rules-test');
 check('invalid imported rules neither enter prompts nor cloud payloads',workspaceRulesContext()===''&&uploads.at(-1)[0].value.workspaces.primary.rules==='');
 console.log(`WORKSPACE RULES PASSED: ${count} checks`);
}finally{dom.window.close();}
