import {ciDraft} from './ci-ref.js';
import {taskHandle,taskStep} from './task-state.js';
import {ensureFreshToken} from './supabase.js';
import {activeWorkspaceId,sessionEpoch} from './store.js';
import {activeProfiles} from './connectors.js';
import {confirmedConnectorWrite} from './connector-writes.js';

const stages=['فحص السياق — قراءة فقط','تجهيز ملخص فرع/PR أو نشر','تأكيد مستقل لكل كتابة','متابعة النشر — قراءة فقط'];
const abort=()=>new DOMException('Workflow stopped','AbortError');
/** Ephemeral UI only: no tokens, approval IDs, logs or workflow payloads persisted. */
export function mountClosedLoop(host,{conversationId,project,confirm,draft,cancelConfirm=()=>{},onProgress=()=>{},onDismiss=()=>{},api:customAPI,write=confirmedConnectorWrite,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 let task=taskHandle(conversationId(),'workflow');let pendingStage='pr';
 let controller,disposed=false,busy=false,current=0,profile,repo='',pr,commit='',base='',deploymentId='',selected=null,epoch,workspace;
 const card=document.createElement('section');card.className='closed-loop-card';card.dir='rtl';
 const title=document.createElement('strong');title.textContent='أبو علي: نشر المشروع';
 const list=document.createElement('ol');const rows=stages.map(label=>{const li=document.createElement('li');li.textContent=label;list.append(li);return li;});
 const info=document.createElement('p');info.className='workflow-info';info.setAttribute('role','status');info.setAttribute('aria-live','polite');
 const actions=document.createElement('div');actions.className='workflow-actions';card.append(title,list,info,actions);host.replaceChildren(card);
 function collapse(){host.hidden=true;onDismiss();}
 function step(n,message){current=n;rows.forEach((r,i)=>{r.dataset.state=i<n?'done':i===n?'active':'pending';r.setAttribute('aria-current',i===n?'step':'false');});info.textContent=message;}
 function button(label,run){const b=document.createElement('button');b.type='button';b.className='btn btn-ghost btn-sm';b.textContent=label;b.onclick=()=>{if(!busy&&!disposed)void guarded(run);};actions.append(b);return b;}
 function valid(){if(disposed||controller?.signal.aborted||epoch!==sessionEpoch||workspace!==activeWorkspaceId())throw abort();if(profile&&!activeProfiles(conversationId()).some(p=>p.id===profile.id&&(profile.type==='github'?p.config.repo===repo:p.config.project===profile.config.project)))throw abort();}
 async function api(provider,action,body,query={}){
  valid();if(customAPI){const result=await customAPI(provider,action,body,query);valid();return result;}
  const session=await ensureFreshToken();valid();const q=new URLSearchParams({workspaceId:workspace,...query});
  const response=await fetch(`/api/connectors/${provider}/${action}?${q}`,{method:body?'POST':'GET',signal:controller.signal,credentials:'same-origin',headers:{Authorization:'Bearer '+session.access_token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json().catch(()=>({}));valid();if(!response.ok){const e=new Error('Workflow request failed');e.code=data.error;e.status=response.status;throw e;}return data;
 }
 async function guarded(run){busy=true;actions.replaceChildren();try{await run();}catch(e){if(disposed)return;taskStep(task,pendingStage,e.name==='AbortError'?'cancelled':'failed');onProgress(e.name==='AbortError'?'cancelled':'failed');step(current,e.name==='AbortError'?'أبو علي: توقفت المتابعة؛ لا توجد إعادة تنفيذ تلقائية.':e.code==='GITHUB_REQUIRED'?'أبو علي: اختَر مستودع GitHub مفعّل لهالمحادثة أولاً؛ ما فحصت PRs بعد.':e.code==='PAGES_REQUIRED'?'أبو علي: مسار الدمج ومتابعة النشر الحالي يحتاج هدف Cloudflare Pages مطابق ومفعّل؛ هذا مو دليل على عدم وجود PR أو تغييرات.':e.code==='NO_PROJECT_FILES'?'أبو علي: ماكو ملفات محلية بهالمحادثة لإنشاء PR جديد. تقدر تفحص PR موجود بدلاً من ذلك.':e.code==='WORKFLOW_SOURCE_MISMATCH'?'أبو علي: ربط Pages لا يطابق المستودع أو فرع الإنتاج؛ صحّح الربط أولاً.':e.status===429?'أبو علي: طلبات كثيرة؛ انتظر قليلاً ثم أعد المتابعة.':'أبو علي: تعذّر إكمال المرحلة. راجع الربط والصلاحيات وحالة العملية قبل أي محاولة جديدة.');if(e.name!=='AbortError'&&(commit||deploymentId))button('متابعة الحالة — قراءة فقط',monitor);collapse();}finally{busy=false;}}
 async function gated(action,params){valid();pendingStage=action==='trigger_deployment'?'deploy':'pr';taskStep(task,pendingStage,'waiting');onProgress('confirmation');step(2,'أبو علي: راجع ملخص الإجراء وأكّد؛ الإلغاء لا ينفذ كتابة.');const result=await write({profile,action,params,project:project(),signal:controller.signal,guard:valid,confirm:async details=>{valid();const approved=await confirm(details);valid();return approved;}});valid();if(!result.ok)throw abort();return result;}
 async function inspect(expectedId,{pages=true}={}){
  onProgress('analysis');
  epoch=sessionEpoch;workspace=activeWorkspaceId();controller=new AbortController();profile=activeProfiles(conversationId()).find(p=>p.type==='github'&&p.config?.oauth&&(!expectedId||p.id===expectedId));repo=profile?.config.repo||'';
  if(!profile||! /^[\w.-]+\/[\w.-]+$/.test(repo))throw Object.assign(new Error('GitHub required'),{code:'GITHUB_REQUIRED'});
  step(0,'أبو علي: أفحص ربط المستودع ومساحة العمل؛ لا كتابة بهذه المرحلة.');
  const metadata=await api('github','request',{path:'/repos/'+repo,method:'GET'});base=metadata.default_branch;
  await api('github','request',{path:'/repos/'+repo+'/git/trees/HEAD',method:'GET'});
  if(!pages)return;
  const cf=await api('cloudflare','status');selected=cf.selected;
  if(!cf.connected||selected?.kind!=='pages')throw Object.assign(new Error('Pages required'),{code:'PAGES_REQUIRED'});
  // Source/production-branch validation happens server-side before offering merge.
  await api('cloudflare','read',null,{action:'workflow',repo,commit:'0'.repeat(40),branch:base});
 }
 async function monitor(){
  pendingStage='deploy';taskStep(task,'deploy','monitoring');onProgress('pages');
  step(3,'أبو علي: الإجراء المؤكد اكتمل. أتابع النشر المطابق فقط؛ المتابعة قراءة فقط.');
  for(let i=0;i<30;i++){
   const status=await api('cloudflare','status');if(status.selected?.name!==selected.name||status.selected?.revision!==selected.revision)throw abort();
   const result=await api('cloudflare','read',null,deploymentId?{action:'deployments'}:{action:'workflow',repo,commit,branch:base});const deployment=deploymentId?result.data?.find(d=>d.id===deploymentId):result.data?.[0];
   if(deployment?.status==='success'){taskStep(task,'deploy','success');onProgress('done');step(4,'أبو علي: النشر جاهز ✓ — '+(commit?'commit '+commit.slice(0,8):'Pages'));collapse();return;}
   if(['failure','canceled','cancelled'].includes(deployment?.status)){
    taskStep(task,'deploy','failed');onProgress('failed');const stage={initialize:'التهيئة',clone_repo:'قراءة المستودع',build:'بناء المشروع',deploy:'رفع النشر'}[deployment.stage]||'معالجة النشر';
    step(3,'أبو علي: فشل أو أُلغي نشر Pages — مرحلة '+stage+'. راجع إعدادات البناء والاعتماديات؛ لا أعرض السجل الخام ولا أعيد النشر تلقائياً.');
    button('مسودة طلب تشخيص وإصلاح',()=>{draft(`شخّص فشل بناء Cloudflare Pages للمستودع ${repo||selected.name}، ${pr?'PR #'+pr.number:'نشر Pages مؤكد'}، ${commit?'commit '+commit:'deployment '+deploymentId}. افحص السياق المتاح قراءةً فقط، واطلب تأكيداً مستقلاً لأي كتابة أو دمج أو نشر. لا تعرض أسراراً أو سجلات خاماً.`);});collapse();return;
   }
   await pause(10000);valid();
  }
  taskStep(task,'deploy','unknown');step(3,'أبو علي: انتهت مهلة المتابعة؛ هذا لا يعني فشل النشر. تقدر تكمّل الفحص بدون إعادة دمج أو نشر.');button('متابعة الحالة — قراءة فقط',monitor);collapse();
 }
 async function merge(){
  valid();const detail=await api('github','request',{path:`/repos/${repo}/pulls/${pr.number}`,method:'GET'});
  const result=await gated('merge_pull_request',{number:pr.number,sha:detail.head?.sha});commit=result.data?.commit;
  if(! /^[a-f0-9]{40}$/.test(commit||''))throw new Error('Invalid merge response');taskStep(task,'pr','merged');
  step(3,'تم دمج PR بتأكيدك. حالة النشر غير متحققة؛ نجاح الدمج مو إثبات نجاح الموقع.');
  button('متابعة النشر — قراءة فقط',async()=>{await inspect();await monitor();});

 }
 async function deploy(){
  task=taskHandle(conversationId(),'workflow');pendingStage='deploy';epoch=sessionEpoch;workspace=activeWorkspaceId();controller=new AbortController();
  profile=activeProfiles(conversationId()).find(p=>p.type==='cloudflare'&&p.config?.serverSide&&p.config?.kind==='pages');
  if(!profile)throw new Error('Select scoped Pages connector');
  step(0,'أبو علي: أفحص هدف Pages الحالي — قراءة فقط.');const status=await api('cloudflare','status');selected=status.selected;
  if(!status.connected||selected?.kind!=='pages'||selected.name!==profile.config.project)throw new Error('Target changed');
  step(1,'أبو علي: نشر الهدف الحالي فقط؛ لا إنشاء فرع أو PR بهذه العملية.');
  const result=await gated('trigger_deployment',{});deploymentId=result.data?.id;
  if(!/^[a-f0-9-]{36}$/.test(deploymentId||''))throw new Error('Missing deployment ID');await monitor();
 }
 function offerChecks(){
  const check=document.createElement('button');check.type='button';check.className='btn btn-ghost btn-sm workflow-ci-draft';check.textContent='مسودة فحص فرع PR عبر /ci';
  check.onclick=()=>{try{valid();draft(ciDraft(pr?.branch));}catch{/* Scope changes invalidate this draft action. */}};actions.append(check);
 }
 async function findExisting(){
  task=taskHandle(conversationId(),'workflow');await inspect(undefined,{pages:false});
  const results=await api('github','request',{path:`/repos/${repo}/pulls?state=open&per_page=10`,method:'GET'});
  const candidates=Array.isArray(results)?results.filter(item=>Number.isSafeInteger(item.number)&&item.number>0&&item.state==='open'&&!item.draft&&item.base?.ref===base&&item.head?.repo?.full_name===repo):[];
  if(!candidates.length){step(1,'ما لقيت PR مفتوح مؤهل ضمن أول 10 نتائج بالمستودع والفرع المحددين. هذا مو حكم على الملفات المحلية أو بقية النتائج. إذا المشروع محلي، جهّز PR أولاً.');button('فحص ثم طلب تأكيد إنشاء PR',start);return;}
  step(1,'هذه PRs مفتوحة بالمستودع المختار، مو دليل أنها تخص الملفات المحلية. اختَر رقماً تعرفه للمراجعة؛ لا دمج تلقائي.');
  for(const item of candidates)button(`مراجعة PR #${item.number}`,async()=>{
   valid();await inspect(profile.id,{pages:false});const detail=await api('github','request',{path:`/repos/${repo}/pulls/${item.number}`,method:'GET'});
   if(detail.state!=='open'||detail.draft||detail.base?.ref!==base||detail.head?.repo?.full_name!==repo)throw new Error('PR changed');
   pr={number:item.number,branch:detail.head?.ref};step(2,`PR #${pr.number} مختار للمراجعة. تأكد أنه المطلوب؛ الدمج قد يبدأ نشر Pages.`);offerChecks();button('مراجعة وتأكيد دمج PR',merge);
  });
 }
 async function start(){
  task=taskHandle(conversationId(),'workflow');await inspect(undefined,{pages:false});const p=project();if(!p?.html&&!Object.keys(p?.files||{}).length)throw Object.assign(new Error('No project files'),{code:'NO_PROJECT_FILES'});
  step(1,'أبو علي: أجهّز ملفات المشروع الحالي لفرع جديد وPR؛ لا تعديل على الفرع الافتراضي.');
  onProgress('context');const result=await gated('push',{});pr=result.data;onProgress('pr');if(!Number.isSafeInteger(pr?.number))throw new Error('Invalid PR response');taskStep(task,'pr','opened');
  step(2,`أبو علي: تم إنشاء PR #${pr.number}. راجع التغييرات في GitHub؛ الدمج والنشر يحتاجان تأكيداً جديداً.`);
  if(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9][0-9]*$/.test(pr.url||'')){const a=document.createElement('a');a.href=pr.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='مراجعة PR';actions.append(a);}
  offerChecks();button('مراجعة وتأكيد دمج PR',merge);collapse();
 }
 step(0,'أبو علي: انشر تغييرات المشروع الحالي عبر فرع وPR، ثم تأكيد مستقل للدمج. دمج PR قد يشغّل نشر Pages تلقائياً.');button('فحص PR موجود — قراءة فقط',findExisting);button('فحص ثم طلب تأكيد إنشاء PR',start);button('مراجعة وتأكيد نشر Pages الحالي',deploy);
 const cancel=document.createElement('button');cancel.type='button';cancel.className='workflow-stop btn btn-ghost btn-sm';cancel.textContent='إيقاف المتابعة';cancel.onclick=()=>{controller?.abort();cancelConfirm();taskStep(task,pendingStage,'cancelled');onProgress('cancelled');actions.replaceChildren();button('بدء فحص جديد — قراءة أولاً',start);step(current,'أبو علي: أوقفت المتابعة؛ لا يمكن إلغاء كتابة سبق إرسالها.');collapse();};card.append(cancel);
 const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='workflow-dismiss icon-btn';dismiss.setAttribute('aria-label','إخفاء بطاقة النشر');dismiss.textContent='×';dismiss.onclick=collapse;card.prepend(dismiss);
 return {
  reopen(){if(!disposed)host.hidden=false;},
  declined(){busy=false;taskStep(task,pendingStage,'cancelled');step(2,'أبو علي: أُلغي التأكيد؛ لم أرسل كتابة جديدة. افتح الخط مجدداً إذا تريد البدء.');collapse();},
  waiting(){busy=true;actions.replaceChildren();step(2,'أبو علي: بانتظار تأكيدك للإجراء الخارجي؛ لا إعادة تنفيذ تلقائية.');},
  async adopt(result){
   if(!result?.ok)return;
   busy=false;task=taskHandle(conversationId(),'workflow');
   if(result.type==='github'&&result.action==='push'&&result.data?.number)await guarded(async()=>{
    await inspect(result.profileId,{pages:false});pr=result.data;taskStep(task,'pr','opened');onProgress('pr');step(2,`أبو علي: PR #${pr.number} جاهز للمراجعة؛ الدمج يحتاج تأكيداً مستقلاً.`);offerChecks();button('مراجعة وتأكيد دمج PR',merge);
   });
   else if(result.type==='github'&&result.action==='merge_pull_request'&&result.data?.commit)await guarded(async()=>{await inspect(result.profileId,{pages:false});commit=result.data.commit;taskStep(task,'pr','merged');pr={number:result.data.number};step(3,'تم دمج PR بتأكيد؛ النشر غير متحقق.');button('متابعة النشر — قراءة فقط',async()=>{await inspect();await monitor();});});
   else if(result.type==='cloudflare'&&result.data?.id)await guarded(async()=>{
    epoch=sessionEpoch;workspace=activeWorkspaceId();controller=new AbortController();profile=activeProfiles(conversationId()).find(p=>p.id===result.profileId);if(!profile)throw abort();const status=await api('cloudflare','status');selected=status.selected;if(selected?.name!==profile.config.project)throw abort();deploymentId=result.data.id;await monitor();
   });
  },
  cleanup(){disposed=true;controller?.abort();cancelConfirm();host.replaceChildren();host.hidden=true;}};
}
