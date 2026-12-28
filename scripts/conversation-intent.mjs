import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://studio.test',pretendToBeVisual:true});for(const key of ['window','document','localStorage','location','navigator','CustomEvent','Event','HTMLElement','requestAnimationFrame','cancelAnimationFrame','getComputedStyle'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
const {greetingReply,simpleInquiry}=await import('../public/js/conversation-intent.js');const {isQuickTurn,routeRequest}=await import('../public/js/agent.js');const {clarificationKind}=await import('../public/js/clarification.js');const s=await import('../public/js/store.js');const {runtime}=await import('../public/js/security.js');const {renderChatPanel}=await import('../public/js/chat.js');
let count=0;const check=(name,ok)=>{assert.ok(ok,name);console.log(' ✓ '+name);count++;};
for(const text of ['هاباشا','ها باشا','هَا بَاشَا','السلام عليكم','السَّلامُ عَلَيْكُمْ ورحمة الله وبركاته','هلا ابو علي','Hello!'])check('exact courtesy recognized without tools: '+text,!!greetingReply(text)&&isQuickTurn(text)&&!clarificationKind(text));
for(const text of ['هاباشا سويلي موقع','السلام عليكم اصلح الكود','hi deploy my repo','hello what is SQL?'])check('mixed request is never a canned greeting: '+text,!greetingReply(text));
for(const text of ['شنو يعني API؟','شنو قاعدة البيانات؟','شلون اسوي موقع؟','كيف ارسم صورة؟','What is a database?'])check('information is not an implementation request: '+text,simpleInquiry(text)&&isQuickTurn(text)&&routeRequest(text)==='chat'&&!clarificationKind(text));
check('account/backend inspections retain tool-aware routing',!simpleInquiry('what does my backend look like?')&&!simpleInquiry('شنو بياناتي؟'));
check('consequential task asks scope first',clarificationKind('سويلي متجر بيه دفع وتسجيل دخول وقاعدة بيانات')==='scope');
check('long consequential task does not bypass clarification',clarificationKind('سويلي تطبيق '+('تفاصيل عامة '.repeat(25))+'ويحتاج صلاحيات وقاعدة بيانات وما اعرف شنو اختار')==='scope');
check('explicit best estimate remains draft-only opt out',!clarificationKind('سوي متجر بدفع وقاعدة بيانات بأفضل تقدير'));
runtime.publicMode=true;runtime.serverSupabase={url:'https://auth.test',key:'sb_publishable_fixture'};runtime.serverProviders=['groq'];s.setSession({user:{id:'intent-owner'},access_token:'fixture-jwt',expires_at:Date.now()+3600000});
let calls=[];globalThis.fetch=async(url,opts={})=>{calls.push({url:String(url),body:JSON.parse(opts.body||'{}')});if(String(url).includes('/api/ai/'))return new Response('data: {"choices":[{"delta":{"content":"شرح بسيط من النموذج."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});throw new Error('Unexpected network request');};
let panel=renderChatPanel(document.querySelector('main'),{backgroundFirst:false});
try{
 for(const button of document.querySelectorAll('.suggestion')){button.click();check('quick prompt is editable draft only: '+button.dataset.prompt,document.querySelector('.composer-input').value===button.dataset.prompt&&document.activeElement===document.querySelector('.composer-input')&&calls.length===0&&!panel.getConversation());}
 document.querySelector('.composer-input').value='';
 for(const text of ['هاباشا','السلام عليكم']){await panel.send(text);const rows=s.messagesFor(panel.getConversation().id);check('Auto courtesy is immediate local text without inference: '+text,calls.length===0&&rows.at(-1).content===greetingReply(text)&&!document.querySelector('.send-btn.stopping')&&!document.querySelector('.clarification-chip'));}
 await panel.send('شنو يعني API؟');check('simple question calls inference once with quick budget',calls.length===1&&calls[0].body.max_tokens===768&&s.messagesFor(panel.getConversation().id).at(-1).content.includes('شرح بسيط'));
 const prior=calls.length;await panel.send('سويلي متجر بيه دفع وتسجيل دخول وقاعدة بيانات');
 const rows=s.messagesFor(panel.getConversation().id),active=[...document.querySelectorAll('.clarification-chip:not(:disabled)')];
 check('complex task produces scope question + recommendation before any inference',calls.length===prior&&rows.at(-1).content.includes('شنو نطاق النسخة')&&rows.at(-1).content.includes('اقتراحي')&&rows.at(-1).content.includes('مو قرار عنك'));
 check('recommended option is not preselected or executed',document.querySelectorAll('.clarification-option-card[data-recommended=true]').length===1&&document.querySelectorAll('.clarification-chip[aria-pressed=true]').length===0);
 active.find(b=>b.textContent==='نظام ببيانات حقيقية').click();check('real-data choice asks about existing services without fetching',s.messagesFor(panel.getConversation().id).at(-1).content.includes('وضع خدمات البيانات')&&calls.length===prior);
 // Preserve manual selection and custom rules rather than replacing them with local prose.
 panel.cleanup();s.freshChatWorkspace({notify:false});const conv=s.createConversation({title:'manual'});s.patchRow('conversations',conv.id,{provider:'groq',model:'llama-3.3-70b-versatile'});s.setUI({conversationId:conv.id});panel=renderChatPanel(document.querySelector('main'),{conversationId:conv.id,backgroundFirst:false});
 await panel.send('السلام عليكم');check('explicit manual model is not bypassed',calls.length>prior);
 panel.cleanup();s.freshChatWorkspace({notify:false});const {saveWorkspaceRules}=await import('../public/js/workspace-rules-context.js');saveWorkspaceRules('Reply in English.');panel=renderChatPanel(document.querySelector('main'),{backgroundFirst:false});
 const beforeRules=calls.length;await panel.send('السلام عليكم');check('workspace rules keep model-controlled replies and are still included',calls.length===beforeRules+1&&calls.at(-1).body.messages[0].content.includes('Reply in English.'));
 panel.cleanup();s.setSession(null);panel=renderChatPanel(document.querySelector('main'),{backgroundFirst:false});const beforeGuest=calls.length;await panel.send('هاباشا');check('guest greeting cannot bypass the sign-in gate',!!document.querySelector('.guest-auth-sheet')&&calls.length===beforeGuest);(await import('../public/js/guest-auth.js')).closeGuestAuth();
 console.log(`CONVERSATION INTENT PASSED: ${count} checks`);
}finally{panel.cleanup();dom.window.close();}
