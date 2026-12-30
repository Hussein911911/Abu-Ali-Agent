// Arena-calm chat surface: one story per surface, no internal jargon in chrome.
// Presentation only — every safety state (draft vs applied vs merged) is still
// worded honestly inside the expanded details and card notes.
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main id="panel"></main><section id="strip"></section><section id="loop"></section>',{url:'https://studio.test',pretendToBeVisual:true});
for(const key of ['window','document','localStorage','location','navigator','CustomEvent','Event','HTMLElement','requestAnimationFrame','cancelAnimationFrame','getComputedStyle'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
const s=await import('../public/js/store.js');
const {runtime}=await import('../public/js/security.js');
const {mountTaskState,taskHandle,taskStep}=await import('../public/js/task-state.js');
const {mountClosedLoop}=await import('../public/js/closed-loop.js');
const {activityHTML,beginActivity,activityStep}=await import('../public/js/activity.js');
const {backgroundTasks,submitBackground}=await import('../public/js/background-tasks.js');
const {renderChatPanel}=await import('../public/js/chat.js');
let count=0;const check=(label,ok)=>{assert.ok(ok,label);count++;console.log(' ✓ '+label);};
const tick=()=>new Promise(r=>setTimeout(r,15));
async function waitFor(label,fn,ms=3000){const start=Date.now();while(Date.now()-start<ms){if(fn())return true;await tick();}assert.ok(fn(),label);}
runtime.publicMode=true;runtime.serverSupabase={url:'https://auth.test',key:'sb_publishable_fixture'};runtime.serverProviders=['groq','gemini','nvidia'];
s.setSession({user:{id:'arena-chat-owner'},access_token:'fixture-jwt',expires_at:Date.now()+3600000});
s.setSettings({provider:'groq',model:'llama-3.3-70b-versatile'},{legacyConsent:true});
let failAi=false;
globalThis.fetch=async(url)=>{
 const u=String(url);
 if(u.includes('/api/providers/status'))return Response.json({groq:true,nvidia:true,gemini:true});
 if(u.includes('/api/ai/')){
  if(failAi)throw new Error('fixture provider unavailable');
  return new Response('data: '+JSON.stringify({choices:[{delta:{content:'نتيجة مقترحة فقط.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
 }
 throw new Error('Unexpected fixture request: '+u);
};
const root=document.getElementById('panel');
let panel=renderChatPanel(root,{backgroundFirst:false});
try{
 // --- Clarification: exactly one card, progress + skip in its head ---------
 await panel.send('صمم لي موقع');
 const conv=panel.getConversation();
 check('clarification creates a conversation',!!conv);
 const cards=root.querySelectorAll('.messages .clarification-card');
 check('exactly one clarification card in the stream',cards.length===1);
 const card=cards[0];
 const head=card.querySelector('.clarification-head');
 check('progress lives in the card head as سؤال 1 / 3',!!head&&head.querySelector('.clarification-progress')?.textContent.includes('1 / 3'));
 check('progress bar shows first third',Math.abs(parseFloat(head.querySelector('.clarification-bar i').style.width)-33.33)<1);
 check('skip is a quiet button inside the head',head.querySelector('.clarification-skip')?.textContent==='تخطي');
 check('three full-width option rows with hints',card.querySelectorAll('.clarification-option-card').length===3&&[...card.querySelectorAll('.clarification-option-card small')].every(n=>n.textContent.trim()));
 check('no explanatory note under the options while idle',!card.querySelector('.clarification-note'));

 // --- Task strip: silent during clarification, one short line when waiting -
 const stripHost=document.getElementById('strip');
 const offStrip=mountTaskState(stripHost,()=>panel.getConversation()?.id);
 check('strip stays hidden while the question card is the surface',stripHost.hidden===true);
 const wf=taskHandle(conv.id,'workflow');
 taskStep(wf,'draft','ready');taskStep(wf,'deploy','waiting');
 check('strip surfaces for workflow waiting',stripHost.hidden===false);
 const summary=stripHost.querySelector('details > summary')?.textContent||'';
 check('strip summary is one short line',summary==='النشر: بانتظار تأكيد'&&summary.length<=30);
 check('full honest stage detail remains available when expanded',stripHost.textContent.includes('المعاينة المحلية')&&stripHost.textContent.includes('مسودة جاهزة'));
 offStrip();

 // --- Activity: one collapsed line, Arabic labels --------------------------
 const lastAssistant=[...s.messagesFor(conv.id)].reverse().find(m=>m.role==='assistant');
 beginActivity(lastAssistant.id);activityStep(lastAssistant.id,'generation');
 const html=activityHTML(lastAssistant.id);
 check('activity is a single collapsed details line',/<details class="activity-steps" data-step="activity"/.test(html)&&html.includes('جارٍ تجهيز النتيجة'));
 check('activity labels carry no bilingual engineering jargon',!/Generating|Queued|Analyzing|Cancelled/.test(html));

 // --- Publish card: short stages, pill, plain button names -----------------
 const loopHost=document.getElementById('loop');
 const ui=mountClosedLoop(loopHost,{conversationId:()=>conv.id,project:()=>({html:'<h1>change</h1>'}),confirm:async()=>true,draft:()=>{},api:async()=>({connected:true,selected:{kind:'pages',name:'pages'}}),write:async()=>({ok:false})});
 const loopCard=loopHost.querySelector('.closed-loop-card');
 check('publish card title is plain',loopCard.querySelector('.workflow-head strong')?.textContent==='نشر المشروع');
 check('publish status pill starts at first stage',loopCard.querySelector('.workflow-status')?.textContent==='فحص الربط');
 check('publish stages are short and human',[...loopCard.querySelectorAll('ol li')].map(li=>li.textContent).join('|')==='فحص الربط|تجهيز التغييرات|تأكيدك قبل التنفيذ|متابعة النشر');
 check('publish card shows no internal jargon on open',!/قراءة فقط|مسودة فحص|إيقاف المتابعة/.test(loopCard.textContent));
 check('publish actions use plain names',[...loopCard.querySelectorAll('button')].some(b=>b.textContent==='فحص PR موجود')&&[...loopCard.querySelectorAll('button')].some(b=>b.textContent==='إنشاء PR جديد')&&[...loopCard.querySelectorAll('button')].some(b=>b.textContent==='نشر Pages الحالي'));
 check('stop is a quiet workflow-stop button',loopCard.querySelector('.workflow-stop')?.textContent==='إيقاف');
 ui.cleanup();

 // --- Background task cards: status once, human note, honest draft wording -
 submitBackground({text:'/plan architecture',conversationId:conv.id,provider:'groq',model:'llama-3.3-70b-versatile'});
 await waitFor('completed background card renders',()=>[...root.querySelectorAll('.msg-task')].some(n=>n.dataset.status==='completed'));
 const doneCard=[...root.querySelectorAll('.msg-task')].find(n=>n.dataset.status==='completed');
 check('completed card says ready-for-review once',doneCard.querySelector('strong').textContent.startsWith('جاهزة للمراجعة'));
 check('completed card keeps draft honesty in human words',doneCard.querySelector('small')?.textContent.includes('ما انطبّق أو اننشر شي بعد')&&!doneCard.textContent.includes('مهمة مؤقتة بهذا التبويب'));
 failAi=true;
 submitBackground({text:'/plan second architecture',conversationId:conv.id,provider:'groq',model:'llama-3.3-70b-versatile'});
 await waitFor('failed background card renders',()=>[...root.querySelectorAll('.msg-task')].some(n=>n.dataset.status==='failed'));
 const failedCard=[...root.querySelectorAll('.msg-task')].find(n=>n.dataset.status==='failed');
 check('failed card offers plain retry draft',failedCard.querySelector('strong')?.textContent.startsWith('تعذّرت المهمة')&&[...failedCard.querySelectorAll('button')].some(b=>b.textContent==='تجهيز إعادة المحاولة'));
 check('no card repeats the brand prefix or tab jargon',!/أبو علي · تعذّرت|مهمة مؤقتة/.test(failedCard.textContent));
 console.log(`ARENA CHAT PASSED: ${count} checks`);
}finally{panel.cleanup();dom.window.close();}
