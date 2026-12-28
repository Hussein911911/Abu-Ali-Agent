import {normalizeDatabasePlan,databaseSQL} from './database-plan.js';
import {confirmedConnectorWrite} from './connector-writes.js';
import {activeProfiles} from './connectors.js';
import {activeWorkspaceId,sessionEpoch,on} from './store.js';
export const DATABASE_PLAN_FILE='supabase/schema.json';
/** A reviewed, additive schema action. Never executes generated SQL from chat. */
export function mountDatabaseSetup(host,{conversation,project,save,confirm,write=confirmedConnectorWrite,cancelConfirm=()=>{}}){
 const epoch=sessionEpoch,workspace=activeWorkspaceId(),conversationId=conversation(),projectId=project()?.id;
 let disposed=false,busy=false;const controller=new AbortController();
 const initial=project()?.files?.[DATABASE_PLAN_FILE]||'';
 host.className='database-setup';
 const note=document.createElement('p');note.textContent='إنشاء جداول جديدة فقط داخل مشروع Supabase المختار. الوصول لحسابات مسجّلة وبيانات صاحب الصف فقط؛ مو نظام حجوزات عام جاهز. ما نعدّل أو نحذف جداول موجودة. إنشاء الجداول يحتاج OAuth وصلاحية إدارة القاعدة وتأكيدك المستقل.';
 const editor=document.createElement('textarea');editor.className='inp database-plan-input';editor.rows=12;editor.dir='ltr';editor.setAttribute('aria-label','مخطط الجداول بصيغة JSON');editor.value=initial;
 const details=document.createElement('details'),summary=document.createElement('summary'),sql=document.createElement('pre');summary.textContent='SQL المولّد للمراجعة فقط';details.append(summary,sql);
 const status=document.createElement('p');status.setAttribute('role','status');
 const actions=document.createElement('div');actions.className='database-actions';host.append(note,editor,details,status,actions);
 function valid(){return !disposed&&epoch===sessionEpoch&&workspace===activeWorkspaceId()&&conversation()===conversationId&&project()?.id===projectId;}
 function guard(){if(!valid()||controller.signal.aborted)throw new DOMException('Scope changed','AbortError');}
 function parse(){if(editor.value.length>16000)throw Error();return normalizeDatabasePlan(JSON.parse(editor.value));}
 function preview(){try{sql.textContent=databaseSQL(parse());}catch{sql.textContent='مخطط غير مكتمل أو غير صالح؛ ماكو تنفيذ.';}}
 editor.oninput=preview;
 const button=(label,run)=>{const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=label;b.onclick=()=>{if(valid()&&!busy)void run();};actions.append(b);return b;};
 button('مثال توضيحي محلي',()=>{editor.value=JSON.stringify({tables:[{name:'app_notes',columns:[{name:'title',type:'text'}]}]},null,2);status.textContent='هذا مثال فقط، مو مخطط مستنتج من موقعك. عدّله قبل الحفظ والمراجعة.';preview();});
 button('حفظ مخطط المشروع محلياً',()=>{try{guard();const plan=parse();save(JSON.stringify(plan,null,2));status.textContent='انحفظ supabase/schema.json محلياً، مو على GitHub ولا بالقاعدة بعد.';}catch{status.textContent='راجع المخطط: حتى 5 جداول app_، لكل جدول حتى 12 عموداً، أنواع محددة فقط؛ لا SQL حر أو مفاتيح.';}});
 const apply=button('مراجعة وتأكيد إنشاء الجداول',async()=>{
  let profile;
  try{
   guard();const plan=parse();const saved=project()?.files?.[DATABASE_PLAN_FILE];
   if(!saved||JSON.stringify(normalizeDatabasePlan(JSON.parse(saved)))!==JSON.stringify(plan)){status.textContent='احفظ مخطط المشروع محلياً أولاً حتى تكون النسخة المراجعة موجودة ضمن الملفات.';return;}
   profile=activeProfiles(conversationId).find(p=>p.type==='supabase'&&p.config?.oauth);
   if(!profile){status.textContent='اربط Supabase عبر OAuth وفعّله لهالمحادثة واختَر المشروع أولاً.';return;}
   const ref=profile.config.projectRef,id=profile.id,savedSource=saved;
   const scoped=()=>{guard();if(project()?.files?.[DATABASE_PLAN_FILE]!==savedSource||!activeProfiles(conversationId).some(p=>p.id===id&&p.config?.projectRef===ref))throw new DOMException('Target changed','AbortError');};
   busy=true;apply.disabled=true;status.textContent='تحضير مراجعة الجداول؛ ماكو تنفيذ قبل تأكيدك.';
   const result=await write({profile,action:'create_tables',params:{plan},confirm,signal:controller.signal,guard:scoped});scoped();
   status.textContent=result.ok?'الخدمة أكدت إنشاء الجداول بسياسات ملكية الصف. هذا مو إثبات ربط الواجهة أو اختبار الحجز والطلبات.':'أُلغي التأكيد؛ ما أرسلت إنشاء الجداول.';
  }catch(error){if(valid())status.textContent=error.name==='AbortError'?'توقفت العملية لتغيّر النطاق؛ لا إعادة إرسال تلقائية.':'تعذّر إنشاء الجداول أو النتيجة غير محسومة. افحص حالة المشروع والجداول والصلاحيات قبل محاولة جديدة؛ لا أعيد التنفيذ تلقائياً.';}
  finally{busy=false;if(!disposed)apply.disabled=false;}
 });
 function cleanup(){if(disposed)return;disposed=true;controller.abort();cancelConfirm();stops.forEach(stop=>stop());editor.value='';sql.textContent='';host.replaceChildren();}
 const stops=['workspace','session','conversations','ui','settings'].map(event=>on(event,()=>{if(!valid())cleanup();}));preview();return cleanup;
}
