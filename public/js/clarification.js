import {taskHandle,taskStep} from './task-state.js';
import {state,sessionEpoch,activeWorkspaceId,getRow,addMessage,on} from './store.js';
import {activeProfiles,redactSecrets} from './connectors.js';
import {scrub} from './security.js';

const normalize=value=>String(value||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا');
/** Conservative local discovery, not an inference/tool planner or an authorization decision. */
export function clarificationKind(value,{force=false}={}){
 const text=normalize(value).trim();
 if(!text||text.startsWith('/')||/(?:بدون اسئله|بدون اسئلة|لا تسال|بافضل تقدير|best (?:judg?ment|estimate)|no questions)/i.test(text))return null;
 if(!force&&(text.length>180||text.split(/\s+/).length>24||/```|\b(?:HTTP\s*\d{3}|TypeError|ReferenceError|SyntaxError)\b|\.(?:js|ts|tsx|css|html):\d+/i.test(text)))return null;
 if(/(?:خلل|عطل|ما يشتغل|لا يعمل|خطا|bug|broken|crash|fix.*error)/i.test(text))return 'bug';
 if(/(?:معماري|معماريه|معمارية|بنيه النظام|بنية النظام|architecture|architectural|system design)/i.test(text))return 'architecture';
 if(/(?:ميزه|ميزة|خاصيه|خاصية|feature|improve (?:my|the) (?:app|project)|طور مشروعي)/i.test(text))return 'feature';
 if(/(?:صمم|ابني|سوي|انشئ|اريد|build|design|create|make).*(?:موقع|تطبيق|واجهه|واجهة|صفحه|صفحة|website|web app|landing page|dashboard|app|something)/i.test(text))return 'design';
 return force?'feature':null;
}
function questions(kind,answers){
 const first=answers[0]?.choice;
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

/** Chips only answer a question or draft a next action. No fetch, inference or write API. */
export function mountClarification({messages,conversation,ensureConversation,draft,redraw,canInteract=()=>true}){
 let flow=null,disposed=false,scopeEpoch=sessionEpoch;const controls=new Map();
 const safe=value=>scrub(redactSecrets(value,activeProfiles(flow?.conversationId||conversation()?.id)),Object.values(state.settings.keys||{}),3000).replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[IP محجوب]').replace(/(?:[a-f0-9]{1,4}:){2,}[a-f0-9:]{0,39}/gi,'[IP محجوب]');
 const valid=()=>!disposed&&flow&&flow.epoch===sessionEpoch&&flow.workspace===activeWorkspaceId()&&conversation()?.id===flow.conversationId&&!!getRow('conversations',flow.conversationId);
 function reset(){for(const entry of controls.values())entry.active=false;flow=null;controls.clear();}
 function add(role,text){return addMessage(flow.conversationId,role,text);}
 function question(){
  const index=flow.answers.length,q=questions(flow.kind,flow.answers)[index];
  const message=add('assistant',`أبو علي: ${q.text}\n\nسؤال ${index+1} من 3 · اختار جواب، أو اضغط «جواب مخصص». الخيارات ما تنفّذ أي إجراء خارجي.`);
  controls.set(message.id,{type:'question',owner:flow,index,q,active:true,selected:null});redraw();
 }
 function context(){return 'المهمة الأصلية: '+flow.request+'\n'+flow.answers.map(a=>a.question+' '+a.text).join('\n');}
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
 function draftDirect(){if(!valid())return;draft('جهّز مسودة مقترحة فقط، بأفضل تقدير، واذكر الافتراضات. بدون كتابة خارجية أو دمج أو نشر تلقائي.\n'+context());}
 function render(){
  if(disposed)return;
  for(const node of messages.querySelectorAll('.msg')){
   const host=node.querySelector('.msg-clarify');if(!host)continue;host.replaceChildren();const entry=controls.get(node.dataset.id);if(!entry||!valid())continue;
   const group=document.createElement('div');group.className='clarification-chips';group.dir='rtl';group.setAttribute('role','group');group.setAttribute('aria-label',entry.type==='question'?'خيارات حوار التوضيح':'متابعة الخطة المتفق عليها');
   const button=(label,run,disabled=false)=>{const b=document.createElement('button');b.type='button';b.className='clarification-chip';b.textContent=label;b.disabled=disabled||!canInteract();b.onclick=()=>{if(canInteract()&&valid()&&entry.owner===flow&&entry.active)run();};group.append(b);return b;};
   if(entry.type==='question'){
    entry.q.options.forEach((option,index)=>{const b=button(option,()=>answer(entry,option,index),!entry.active);b.setAttribute('aria-pressed',String(entry.selected===index));});
    button('جواب مخصص',()=>{flow.custom=true;flow.customEntry=entry;draft('');render();},!entry.active);
    button('جهّز مسودة بأفضل تقدير',()=>skip(entry),!entry.active).classList.add('clarification-skip');
   }else{
    button('مسودة /plan',()=>draft('/plan '+context()));
    button('مسودة أمر النشر',()=>draft('/workflow'));
    button('مسودة مباشرة',draftDirect);
   }
   host.append(group);
   if(entry.active&&entry.type==='question'){const note=document.createElement('small');note.className='clarification-note';note.textContent=flow.custom?'أبو علي: اكتب جوابك المخصص بالرسالة ثم اضغط إرسال؛ راح نكمل السؤال التالي فقط. لا تكتب مفاتيح أو سجلات خام.':'أبو علي: التخطي يجهّز مسودة بأفضل تقدير، وما يرسلها تلقائياً.';host.append(note);}
  }
 }
 function start(text,kind){
  reset();const c=ensureConversation();if(!c)return false;
  flow={conversationId:c.id,epoch:sessionEpoch,workspace:activeWorkspaceId(),kind,request:'',answers:[],custom:false,done:false};flow.task=taskHandle(c.id,'clarify',{fresh:true});taskStep(flow.task,'draft','working');flow.request=safe(text);add('user',flow.request);question();return true;
 }
 const changed=()=>{if(scopeEpoch!==sessionEpoch){scopeEpoch=sessionEpoch;reset();render();}};
 const offs=[on('session',changed),on('workspace',changed)];
 return {
  handle(text,{force=false}={}){
   if(disposed)return false;
   if(String(text).trim().startsWith('/')){if(flow)flow.custom=false;return false;}
   if(valid()&&flow.custom&&!flow.done){answer(flow.customEntry,text);return true;}
   const kind=clarificationKind(text,{force});return kind?start(text,kind):false;
  },
  render,
  cleanup(){disposed=true;reset();offs.forEach(off=>off());},
 };
}
