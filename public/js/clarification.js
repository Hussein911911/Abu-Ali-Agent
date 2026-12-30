import {taskFollowUp,siteStatusInquiry,githubSaveInquiry} from './chat-continuity.js';
import {greetingReply,simpleInquiry} from './conversation-intent.js';
import {taskHandle,taskStep} from './task-state.js';
import {state,sessionEpoch,activeWorkspaceId,getRow,addMessage,messagesFor,on} from './store.js';
import {activeProfiles,redactSecrets} from './connectors.js';
import {scrub} from './security.js';

const normalize=value=>String(value||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا');
/** Conservative local discovery, not an inference/tool planner or an authorization decision. */
export function clarificationKind(value,{force=false}={}){
 const text=normalize(value).trim();
 if(!text||text.startsWith('/')||/(?:بدون اسئله|بدون اسئلة|لا تسال|بافضل تقدير|best (?:judg?ment|estimate)|no questions)/i.test(text))return null;
 if(greetingReply(text)&&!force)return null;
 const decision=/trade.?offs?|which .*better|compare .*options|ايهما|أيهما|المفاضله|المفاضلة|مقارنة بدائل/i.test(text);
 if(simpleInquiry(text)&&!force&&!decision)return null;
 const taskRequest=/(?:سوي|ابني|انشئ|صمم|طور|اضف|اريد.*(?:موقع|تطبيق|متجر)|build|create|make|design|implement)/i.test(text);
 const majorChoice=/(?:دفع|مدفوعات|تسجيل دخول|صلاحيات|قاعدة بيانات|متعدد المستخدمين|ما اعرف|مو متاكد|اختار انت|payments?|checkout|authentication|multi.tenant|database|not sure|you choose)/i.test(text);
 if(!force&&taskRequest&&majorChoice&&!/```|TypeError|ReferenceError|SyntaxError|\.(?:js|ts|tsx|css|html):\d+/i.test(text))return 'scope';
 if(!force&&!decision&&(text.length>180||text.split(/\s+/).length>24||/```|\b(?:HTTP\s*\d{3}|TypeError|ReferenceError|SyntaxError)\b|\.(?:js|ts|tsx|css|html):\d+/i.test(text)))return null;
 if(/(?:خلل|عطل|ما يشتغل|لا يعمل|خطا|bug|broken|crash|fix.*error)/i.test(text))return 'bug';
 if(/(?:معماري|معماريه|معمارية|بنيه النظام|بنية النظام|architecture|architectural|system design)/i.test(text))return 'architecture';
 if(/(?:ميزه|ميزة|خاصيه|خاصية|feature|improve (?:my|the) (?:app|project)|طور مشروعي)/i.test(text))return 'feature';
 if(/(?:صمم|ابني|سوي|انشئ|اريد|build|design|create|make).*(?:موقع|تطبيق|واجهه|واجهة|صفحه|صفحة|website|web app|landing page|dashboard|app|something)/i.test(text))return 'design';
 return decision?'architecture':force?'feature':null;
}
function questions(kind,answers){
 const first=answers[0]?.choice;
 if(kind==='scope')return [
  {text:'قبل لا نبدي، شنو نطاق النسخة اللي تريدها؟',options:['واجهة تجريبية أولاً','نظام ببيانات حقيقية','خطة ومقارنة قبل التنفيذ']},
  first===1?{text:'شنو وضع خدمات البيانات والدخول عندك؟',options:['عندي خدمات مربوطة','أحتاج مقارنة الخدمات','ما محدد بعد']}: {text:'شنو أهم شي نتحقق منه بأول نسخة؟',options:['تجربة المستخدم','متطلبات البيانات والأمان','الكلفة وحدود الخدمات']},
  {text:'شنو تحب أجهّز قبل أي تنفيذ؟',options:['ملخّص نطاق مقترح','خطة مراحل ومخاطر','مقارنة بديلين']},
 ];
 if(kind==='design')return [
  {text:'شنو نوع الواجهة اللي تحتاجها؟',options:['صفحة تعريفية','متجر بسيط','لوحة تحكم']},
  first===1?{text:'شنو أولوية المتجر بأول نسخة؟',options:['عرض المنتجات','تجربة سلة تجريبية','دليل منتجات وتواصل']}:first===2?{text:'شنو أهم شغل بلوحة التحكم؟',options:['تقارير وبيانات','إدارة مهام','مراقبة الحالة']}: {text:'شنو أهم نتيجة تريدها من الواجهة؟',options:['تعريف بالخدمة','حجوزات وطلبات','عرض أعمال']},
  {text:'شنو اتجاه التصميم المناسب إلك؟',options:['هادئ وعملي','عصري وملوّن','داكن وأنيق']},
 ];
 if(kind==='architecture')return [
  {text:'شنو أهم أولوية معمارية بهالمهمة؟',options:['بساطة التشغيل','قابلية التوسع','تقليل الكلفة']},
  first===1?{text:'وين تتوقع ضغط النمو الأكبر؟',options:['مستخدمين متزامنين','بيانات كثيرة','تكاملات خارجية']}:first===2?{text:'شنو حدود الميزانية بالبداية؟',options:['مجاني قدر الإمكان','اشتراك بسيط','الكلفة بعد الاعتمادية']}: {text:'شنو نقطة البداية الحالية؟',options:['مشروع جديد','تطوير مشروع موجود','مقارنة بدائل أولاً']},
  {text:'شنو المخرج اللي تحتاجه هسه؟',options:['خطة ومخاطر','مخطط مكوّنات','مقترح كود محلي']},
 ];
 if(kind==='bug')return [
  {text:'وين يبان الخلل أكثر شي؟',options:['الدردشة','معاينة المشروع','الربط الخارجي','واجهة الموبايل']},
  first===2?{text:'شنو نوع مشكلة الربط الظاهرة؟',options:['تسجيل الدخول','رفض صلاحية أو حصة','النتيجة مو المتوقعة']}:first===3?{text:'شنو مشكلة الموبايل الأساسية؟',options:['تجاوز أفقي','أزرار أو لمس','ترتيب وعرض المحتوى']}: {text:'شنو شكل العطل اللي تشوفه؟',options:['تظهر رسالة خطأ','نتيجة غلط','يصير بشكل متقطع']},
  {text:'شنو معلومات آمنة نقدر نبدأ بيها؟',options:['خطوات تكرار المشكلة','المتوقع مقابل الحاصل','مقطع كود منقّح']},
 ];
 return [
  {text:'شنو النتيجة الأساسية المطلوبة من الميزة؟',options:['تحسين تجربة المستخدم','اختصار شغل متكرر','مراقبة الحالة']},
  first===1?{text:'شنو حدود الأتمتة بأول نسخة؟',options:['اقتراحات فقط','خطوات محلية','ربط خارجي بتأكيد']}: {text:'شنو نطاق أول نسخة مناسب؟',options:['نموذج واجهة','قراءة بيانات فقط','اقتراح ربط بتأكيد']},
  {text:'شلون تريد نتحقق من نجاح النسخة؟',options:['سيناريو استخدام واضح','فحص موبايل وأمان','خطة اختبارات']},
 ];
}

function recommendedChoice(q,request){
 const exact=q.options.findIndex(option=>normalize(request).includes(normalize(option)));
 if(exact>=0)return exact;
 // A visual preference has no universally correct default. Do not pretend otherwise.
 if(q.options.includes('هادئ وعملي'))return -1;
 const cost=/مجاني|ميزانية|كلفة|budget|cost/i.test(request);
 const index=cost?q.options.findIndex(option=>/كلفة|مجاني|ميزانية/.test(option)):-1;
 return index<0?0:index;
}

function tradeoff(label,index){
 if(/بساطة|هادئ|مجاني|نموذج|تعريف/.test(label))return 'أسرع وأقل كلفة؛ نؤجل التفاصيل المتقدمة.';
 if(/توسع|متزامنين|بيانات كثيرة|تقارير/.test(label))return 'أفضل للنمو؛ يحتاج تصميماً واختبارات أكثر.';
 if(/كلفة|ميزانية|اشتراك/.test(label))return 'نوازن الميزانية مع حدود الخدمة والاعتمادية.';
 if(/تأكيد|ربط|خارجي/.test(label))return 'تكامل أوسع؛ أي كتابة تبقى بتأكيد مستقل.';
 return ['نطاق واضح لنسخة أولى؛ قابل للتعديل لاحقاً.','توازن بين المرونة والوقت؛ نحدد الحدود قبل التنفيذ.','تحقق أوسع قبل التغيير؛ قد يحتاج تفاصيل إضافية.'][index%3];
}

/** Chips only answer a question or draft a next action. No fetch, inference or write API. */
export function mountClarification({messages,conversation,ensureConversation,draft,redraw,canInteract=()=>true,onStart,onReady,onCancel}){
 let flow=null,disposed=false,scopeEpoch=sessionEpoch;const controls=new Map();
 const safe=value=>scrub(redactSecrets(value,activeProfiles(flow?.conversationId||conversation()?.id)),Object.values(state.settings.keys||{}),3000).replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[IP محجوب]').replace(/(?:[a-f0-9]{1,4}:){2,}[a-f0-9:]{0,39}/gi,'[IP محجوب]');
 const valid=()=>!disposed&&flow&&flow.epoch===sessionEpoch&&flow.workspace===activeWorkspaceId()&&conversation()?.id===flow.conversationId&&!!getRow('conversations',flow.conversationId);
 function reset(){if(flow?.jobId&&!flow.resumed)onCancel?.(flow.jobId);for(const entry of controls.values())entry.active=false;flow=null;controls.clear();}
 function add(role,text){return addMessage(flow.conversationId,role,text);}
 function question(){
  const index=flow.answers.length,q=questions(flow.kind,flow.answers)[index];
  const suggested=recommendedChoice(q,flow.request);
  const recommendation=suggested<0?'اختَر الأقرب لذوقك؛ ماكو اختيار محدد مسبقاً.':`اقتراحي: «${q.options[suggested]}» — ${tradeoff(q.options[suggested],suggested)} هذا اقتراح مو قرار عنك.`;
  const message=add('assistant',`${q.text}\n\n${recommendation}`);
  controls.set(message.id,{type:'question',owner:flow,index,q,active:true,selected:null});redraw();
 }
 function context(){return 'المهمة الأصلية: '+flow.request+'\n'+flow.answers.map(a=>a.question+' '+a.text).join('\n')+'\nحدود النطاق: هذه اختيارات تفضيل فقط، وليست موافقة على قاعدة بيانات أو حسابات أو دفع أو توصيل أو لوحة إدارة. اقترح أبسط حل يحقق الهدف، وميّز المقترحات عن المتطلبات. أي قناة للحجز أو الطلب غير محددة تبقى سؤالاً مفتوحاً، وليست نظاماً معتمداً.';}
 function summary(skipped=false){
  flow.custom=false;flow.done=true;taskStep(flow.task,'draft','ready');
  const plan=context()+(skipped?'\nالمتبقي: استخدم افتراضات محافظة واذكرها بوضوح.':'');
  const message=add('assistant','أبو علي: هذا ملخّص النطاق المتفق عليه:\n\n'+plan+'\n\nهذا نطاق أولي، مو إثبات تنفيذ أو تشخيص نهائي. أزرار المتابعة تجهّز مسودة فقط؛ الإرسال بيدك. أي كتابة خارجية أو دمج أو نشر يحتاج تأكيد مستقل.');
  controls.set(message.id,{type:'summary',owner:flow,active:true});redraw();
 }
 function answer(entry,text,choice=null){
  if(!canInteract()||!valid()||entry.owner!==flow||flow.done||!entry.active||entry.index!==flow.answers.length)return;
  const clean=safe(text).trim();if(!clean)return;
  entry.active=false;entry.selected=choice;flow.custom=false;
  flow.answers.push({question:entry.q.text,text:clean,choice});add('user',clean);
  if(flow.answers.length>=3)summary();else question();
 }
 function skip(entry){if(!canInteract()||!valid()||entry.owner!==flow||flow.done||!entry.active)return;entry.active=false;summary(true);draftDirect();}
 function draftDirect(){if(!valid())return;onCancel?.(flow.jobId);draft('جهّز مسودة مقترحة فقط، بأفضل تقدير، واذكر الافتراضات. بدون كتابة خارجية أو دمج أو نشر تلقائي.\n'+context());}
 function render(){
  if(disposed)return;
  for(const node of messages.querySelectorAll('.msg')){
   const host=node.querySelector('.msg-clarify');if(!host)continue;host.replaceChildren();const entry=controls.get(node.dataset.id);if(!entry||!valid())continue;
   const group=document.createElement('div');group.className='clarification-chips clarification-card';group.dir='rtl';group.setAttribute('role','group');group.setAttribute('aria-label',entry.type==='question'?'خيارات حوار التوضيح':'متابعة الخطة المتفق عليها');
   if(entry.type==='question'&&entry.active){
    const head=document.createElement('div');head.className='clarification-head';
    const progress=document.createElement('span');progress.className='clarification-progress';progress.innerHTML=`سؤال <bdi>${entry.index+1} / 3</bdi>`;
    const bar=document.createElement('span');bar.className='clarification-bar';bar.setAttribute('aria-hidden','true');const fill=document.createElement('i');fill.style.width=`${(entry.index+1)/3*100}%`;bar.append(fill);
    head.append(progress,bar);group.append(head);group.dataset.awaitingSkip='true';group.__clarifyHead=head;
   }
   let buttonHost=group;
   const button=(label,run,disabled=false)=>{const b=document.createElement('button');b.type='button';b.className='clarification-chip';b.textContent=label;b.disabled=disabled||!canInteract();b.onclick=()=>{if(canInteract()&&valid()&&entry.owner===flow&&entry.active)run();};buttonHost.append(b);return b;};
   if(entry.type==='question'){
    entry.q.options.forEach((option,index)=>{if(!entry.active&&entry.selected!==index)return;const item=document.createElement('div');item.className='clarification-option-card';const b=button(option,()=>answer(entry,option,index),!entry.active);b.setAttribute('aria-pressed',String(entry.selected===index));const note=document.createElement('small');const suggested=index===recommendedChoice(entry.q,flow.request);if(suggested)item.dataset.recommended='true';note.textContent=(suggested?'مقترح · ':'')+tradeoff(option,index);b.setAttribute('aria-describedby',`clarify-${node.dataset.id}-${index}`);note.id=`clarify-${node.dataset.id}-${index}`;item.append(b,note);group.append(item);});
    if(entry.active)button('جواب مخصص',()=>{flow.custom=true;flow.customEntry=entry;render();host.querySelector('.clarification-custom')?.focus();},!entry.active).classList.add('clarification-custom-btn');
    if(entry.active){const skipBtn=button('تخطي',()=>skip(entry),!entry.active);skipBtn.classList.add('clarification-skip');group.__clarifyHead?.append(skipBtn);}
   }else{
    group.classList.add('clarification-summary-actions');
    button('متابعة بالخطة',()=>{onCancel?.(flow.jobId);draft('/plan '+context());}).classList.add('clarification-primary');
    const more=document.createElement('details');more.className='clarification-more';const title=document.createElement('summary');title.textContent='خيارات إضافية';more.append(title);const extra=document.createElement('div');extra.className='clarification-secondary';more.append(extra);group.append(more);
    buttonHost=extra;
    button('تعديل النطاق',()=>{entry.editing=true;render();host.querySelector('.clarification-custom')?.focus();});
    button('مسودة أمر النشر',()=>{onCancel?.(flow.jobId);draft('/workflow');});
    button('مسودة مباشرة',draftDirect);
    if(onReady&&flow.jobId)button('إرسال كمهمة بالخلفية',()=>{if(onReady(flow.jobId,'جهّز مقترحاً فقط بأفضل تقدير، بدون تنفيذ كتابة أو نشر.\n'+context())){flow.resumed=true;entry.active=false;render();}});
   }
   host.append(group);
   if(entry.active&&((entry.type==='question'&&flow.custom)||entry.editing)){
    const form=document.createElement('form');form.className='clarification-inline';
    const field=document.createElement('textarea');field.className='clarification-custom';field.rows=2;field.dir='auto';field.setAttribute('aria-label',entry.type==='question'?'جواب مخصص أو تعديل الاختيار':'تعديل النطاق');field.placeholder=entry.type==='question'?'اكتب اختيارك أو عدّله…':'عدّل النطاق ثم جهّز مسودة…';field.value=entry.customValue||'';field.oninput=()=>{entry.customValue=field.value;};
    const submit=document.createElement('button');submit.type='submit';submit.className='clarification-submit btn';submit.textContent='إرسال';
    const hint=document.createElement('small');hint.className='clarification-note';hint.textContent=entry.type==='question'?'لا تشارك مفاتيح أو بيانات حساسة.':'التعديل يجهّز مسودة فقط — الإرسال بيدك.';
    form.append(field,submit,hint);form.onsubmit=e=>{e.preventDefault();if(!canInteract()||!valid()||entry.owner!==flow||!entry.active)return;const value=safe(field.value).trim();if(!value)return;if(entry.type==='question')answer(entry,value);else draft('/plan تعديل النطاق: '+value+'\n'+context());};host.append(form);
   }
  }
 }
 function start(text,kind){
  reset();const c=ensureConversation();if(!c)return false;
  flow={conversationId:c.id,epoch:sessionEpoch,workspace:activeWorkspaceId(),kind,request:'',answers:[],custom:false,done:false};flow.task=taskHandle(c.id,'clarify',{fresh:true});taskStep(flow.task,'draft','working');flow.request=safe(text);add('user',flow.request);flow.jobId=onStart?.({text:flow.request,conversationId:c.id});question();return true;
 }
 const changed=()=>{if(scopeEpoch!==sessionEpoch){scopeEpoch=sessionEpoch;reset();render();}};
 const offs=[on('session',changed),on('workspace',changed)];
 return {
  handle(text,{force=false}={}){
   if(disposed)return false;
   if(String(text).trim().startsWith('/')){if(flow)flow.custom=false;return false;}
   if(valid()&&flow.custom&&!flow.done){answer(flow.customEntry,text);return true;}
   const existing=conversation();
   if(!force&&(siteStatusInquiry(text)||githubSaveInquiry(text)||(existing&&messagesFor(existing.id).length&&taskFollowUp(text))))return false;
   const kind=clarificationKind(text,{force});return kind?start(text,kind):false;
  },
  render,
  cleanup(){disposed=true;reset();offs.forEach(off=>off());},
 };
}
