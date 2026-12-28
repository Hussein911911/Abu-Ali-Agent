import {safeCIRef} from './ci-ref.js';
import {taskHandle,taskStep,taskSnapshot} from './task-state.js';
import {ensureFreshToken} from './supabase.js';
import {activeWorkspaceId,sessionEpoch} from './store.js';
import {activeProfiles} from './connectors.js';
import {confirmedConnectorWrite} from './connector-writes.js';
const statusText=value=>({queued:'Queued · بالدور',in_progress:'Running · قيد العمل',completed:'Completed · اكتمل',waiting:'Waiting · انتظار',pending:'Pending',requested:'Requested',success:'Passed · نجح',failure:'Failed · فشل',cancelled:'Cancelled · أُلغي',skipped:'Skipped',timed_out:'Timed out',action_required:'Action required',neutral:'Neutral'}[value]||'Unknown · غير معروف');
const duration=value=>Number.isFinite(value)?Math.floor(value/60)+'m '+value%60+'s':'—';
/** Ephemeral safe metadata only; no raw Actions logs, artifacts or provider tokens. */
export function mountGitHubCI(host,{conversationId,confirm,draft=()=>{},initialRef,cancelConfirm=()=>{}}){
 const task=taskHandle(conversationId,'ci');
 const epoch=sessionEpoch,workspace=activeWorkspaceId(),profile=activeProfiles(conversationId).find(p=>p.type==='github'&&p.config.oauth),repo=profile?.config.repo;
 const controller=new AbortController();let disposed=false,busy=false,latestData=null;
 const card=document.createElement('section');card.className='ci-card';card.dir='rtl';
 const heading=document.createElement('strong');heading.textContent='أبو علي: GitHub Actions · فحوصات CLI خارجية';
 const note=document.createElement('p');note.textContent='القراءة ما تشغّل فحصاً. التنفيذ الحقيقي على GitHub Actions، مو داخل Pages. ما أجلب سجلات خام أو أسرار.';
 const feedback=document.createElement('p');feedback.className='ci-feedback';feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
 const label=document.createElement('label');label.textContent='الفرع المراد فحصه';
 const ref=document.createElement('input');ref.className='ci-ref';ref.value=safeCIRef(initialRef)?initialRef:profile?.config.branch||'main';ref.maxLength=160;ref.dir='ltr';label.append(ref);
 const actions=document.createElement('div');actions.className='workflow-actions';
 const refresh=document.createElement('button');refresh.type='button';refresh.className='btn btn-ghost btn-sm';refresh.textContent='تحديث CI — قراءة فقط';
 const dispatch=document.createElement('button');dispatch.type='button';dispatch.className='btn btn-ghost btn-sm ci-dispatch';dispatch.textContent='مراجعة وتأكيد تشغيل studio-check.yml';
 const runs=document.createElement('div');runs.className='ci-runs';actions.append(refresh,dispatch);const setup=document.createElement('details');setup.className='ci-setup';
 const setupTitle=document.createElement('summary');setupTitle.textContent='إعداد فحص موقع مطعم أو كوفيه';
 const setupNote=document.createElement('p');setupNote.textContent='للمواقع الثابتة وnpm التي تنتج HTML. نزّل القالب وراجعه، ثم أضفه يدوياً إلى .github/workflows/studio-check.yml بالفرع الافتراضي عبر PR. لا تستبدل workflow موجود بدون مراجعة. تنزيله ما يثبته ولا يشغّله. ثم راجع الفرع واضغط تأكيد التشغيل.';
 const template=document.createElement('a');template.className='btn btn-ghost btn-sm ci-template';template.href='/templates/studio-check.yml';template.download='studio-check.yml';template.textContent='تنزيل قالب فحص المواقع';
 const limits=document.createElement('p');limits.textContent='الفحص لا ينشر الموقع ولا ينشئ قاعدة بيانات. تنفيذ npm يشغّل كود الفرع واعتمادياته وقد يستهلك حصة Actions؛ راجع الكود والصلاحيات قبل الموافقة. للمشاريع التي لها اختبارات، عرّف test:ci غير تفاعلي. المعاينة وفحص الموبايل يبقيان مطلوبين.';
 setup.append(setupTitle,setupNote,template,limits);card.append(heading,note,setup,label,actions,feedback,runs);host.replaceChildren(card);
 function valid(){if(disposed||controller.signal.aborted||epoch!==sessionEpoch||workspace!==activeWorkspaceId()||!activeProfiles(conversationId).some(p=>p.id===profile?.id&&p.config.repo===repo))throw new DOMException('Scope changed','AbortError');}
 function errorMessage(error){return error?.name==='AbortError'?'أبو علي: توقفت المتابعة أو تغيّر الربط؛ لا إعادة تشغيل تلقائية.':error?.code==='CI_WORKFLOW_OR_RUN_NOT_FOUND'?'أبو علي: workflow غير موجود أو غير متاح. أضف studio-check.yml بحدث workflow_dispatch إلى المستودع أولاً.':error?.code==='CI_ACTIONS_PERMISSION_REQUIRED'?'أبو علي: GitHub رفض صلاحية Actions لهذا المستودع؛ راجع نطاق الربط وسياسة المؤسسة.':error?.code==='CI_BRANCH_CHANGED_RECONFIRM'?'أبو علي: تغيّر commit الفرع؛ راجع النسخة الحالية واطلب تأكيداً جديداً.':error?.code==='CI_DISPATCH_NOT_SUPPORTED'?'أبو علي: هذا workflow أو الفرع لا يدعم workflow_dispatch؛ راجع ملف الفحص.':error?.code==='CI_WORKFLOW_NOT_ACTIVE'?'أبو علي: workflow غير نشط في GitHub؛ فعّله وراجع الفرع قبل طلب جديد.':error?.status===429?'أبو علي: حد طلبات CI؛ انتظر ثم حدّث.':'أبو علي: تعذّرت قراءة أو متابعة CI. راجع الربط والفرع وملف workflow ثم حدّث؛ لا تفترض تشغيل الفحص.';}
 async function read(runId){valid();const session=await ensureFreshToken();valid();const q=new URLSearchParams({workspaceId:workspace,repo,...(runId?{runId:String(runId)}:{})});const res=await fetch('/api/connectors/github/ci?'+q,{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Authorization:'Bearer '+session.access_token}});const data=await res.json().catch(()=>({}));valid();if(!res.ok)throw Object.assign(new Error('CI unavailable'),{code:data.error,status:res.status});return data;}
 function text(parent,tag,value){const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;}
 function render(data){
  latestData=data;runs.replaceChildren();
  const branchRuns=(data.runs||[]).filter(run=>run.branch===ref.value.trim());
  if(!branchRuns.length){text(runs,'p','أبو علي: ماكو تشغيلات ظاهرة لهذا الفرع ضمن آخر النتائج. حدّث أو راجع GitHub؛ هذا مو دليل فشل أو نجاح.');return;}
  for(const run of branchRuns){
   const detail=document.createElement('details');detail.className='activity-step ci-run';
   text(detail,'summary',`Run #${run.id} · ${statusText(run.conclusion||run.status)}`);
   text(detail,'p',`Branch: ${run.branch} · Commit: ${run.commit?.slice(0,8)||'—'} · Duration: ${duration(run.durationSeconds)}`);
   text(detail,'p',`Created: ${run.createdAt||'—'}`);
   const link=text(detail,'a','عرض التشغيل في GitHub');link.href=`https://github.com/${repo}/actions/runs/${Number(run.id)}`;link.target='_blank';link.rel='noopener noreferrer';
   const scopeNote=text(detail,'p','هذه نتيجة تشغيل سابق للـcommit المعروض؛ مو إثبات أن آخر تعديلاتك انفحصت أو أن الموقع منشور.');scopeNote.className='ci-evidence-note';
   if(['failure','timed_out','action_required'].includes(run.conclusion)){
    const fix=document.createElement('button');fix.type='button';fix.className='btn btn-ghost btn-sm ci-draft-fix';fix.textContent='مسودة طلب تشخيص وإصلاح';
    fix.onclick=()=>{try{valid();if(!Number.isSafeInteger(run.id)||run.id<1||! /^[a-f0-9]{40}$/.test(run.commit||''))return;draft(`شخّص فشل فحص الموقع في المستودع ${repo}، تشغيل GitHub Actions #${run.id}، commit ${run.commit}. افحص الملفات والنتائج المتاحة قراءةً فقط. لا تخمّن سبب الفشل من الحالة وحدها؛ اطلب مقتطف خطأ منزوع الأسرار إذا احتجته. جهّز إصلاحاً للمراجعة، ولا تكتب أو تعِد تشغيل الفحص أو تدمج أو تنشر بدون تأكيد مستقل.`);}catch{/* Stale cards cannot draft into another workspace. */}};
    detail.append(fix);
   }
   const steps=document.createElement('div');steps.className='ci-steps';detail.append(steps);let loaded=false;
   detail.ontoggle=async()=>{if(!detail.open||loaded)return;loaded=true;try{const result=await read(run.id);valid();for(const job of result.jobs||[]){text(steps,'p',`Job ${job.number} · ${statusText(job.conclusion||job.status)} · ${duration(job.durationSeconds)}`);for(const step of job.steps||[]){const row=document.createElement('details');row.className='activity-step';text(row,'summary',`${step.label} · ${statusText(step.conclusion||step.status)}`);text(row,'p',`Duration: ${duration(step.durationSeconds)} · خطوة على GitHub Actions؛ السجل الخام محجوب.`);steps.append(row);}}}catch(error){if(!disposed)steps.textContent=errorMessage(error);}};
   runs.append(detail);
  }
 }
 async function run(operation){if(busy||disposed)return;busy=true;ref.disabled=true;refresh.disabled=dispatch.disabled=true;try{await operation();}catch(error){if(!disposed){taskStep(task,'checks',error.name==='AbortError'?'cancelled':'unknown');feedback.textContent=errorMessage(error);}}finally{busy=false;if(!disposed)ref.disabled=!profile;refresh.disabled=dispatch.disabled=!profile;}}
 const load=async()=>{feedback.textContent='أبو علي: أقرأ حالات workflow — ما أرسلت طلب تشغيل.';const data=await read();render(data);if(taskSnapshot(conversationId)?.steps.checks==='pending')taskStep(task,'checks','metadata');feedback.textContent='أبو علي: هاي حالات حقيقية من GitHub Actions. حدّث حتى تتابع التغيّر.';};
 ref.oninput=()=>{if(latestData&&!disposed)render(latestData);};
 refresh.onclick=()=>void run(load);
 dispatch.onclick=()=>void run(async()=>{
  valid();taskStep(task,'checks','waiting');feedback.textContent='أبو علي: أجهّز ملخص التأكيد؛ ما شغّلت workflow بعد.';
  const result=await confirmedConnectorWrite({profile,action:'dispatch_checks',params:{workflow:'studio-check.yml',ref:ref.value.trim()},signal:controller.signal,guard:valid,confirm:async details=>{valid();const approved=await confirm({...details,description:details.description+' — راجع ملف workflow وكود الفرع. التنفيذ قد يستهلك دقائق Actions ويستخدم إعدادات صلاحيات المستودع في GitHub.'});valid();return approved;}});
  valid();taskStep(task,'checks',result.cancelled?'cancelled':result.ok?'requested':'unknown');feedback.textContent=result.cancelled?'أبو علي: أُلغي الطلب؛ ما شغّلت CI.':!result.ok?'أبو علي: تعذّر تأكيد قبول طلب CI؛ راجع الحالة، ولا تعِد التشغيل تلقائياً.':'أبو علي: GitHub قَبِل طلب التشغيل، مو تأكيد نجاح. حدّث القائمة وتحقق من الفرع والـcommit ووقت التشغيل؛ ما أربط الطلب تلقائياً بأي تشغيل آخر.';
 });
 if(!profile){ref.disabled=true;refresh.disabled=dispatch.disabled=true;feedback.textContent='أبو علي: اربط مستودع GitHub OAuth لهذه المحادثة من «الربط» أولاً.';}
 else void run(load);
 return {cleanup(){disposed=true;controller.abort();cancelConfirm();host.replaceChildren();}};
}
