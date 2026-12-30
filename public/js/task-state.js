import {anchorProjectTask} from './project-snapshot.js';
import {activeProfiles} from './connectors.js';
import {on,getRow,activeWorkspaceId,sessionEpoch} from './store.js';

// Tab-local presentation only. Never an authorization source or durable execution log.
// Store enums + opaque scope handles, never prompts, source, URLs, tokens or approvals.
const records=new Map(),background=new Map(),listeners=new Set();let serial=0;
const stages={draft:'المسودة',local:'المعاينة المحلية',checks:'CI',pr:'PR',deploy:'النشر'};
const labels={pending:'غير مثبت',metadata:'بيانات المستودع فقط',working:'جارٍ التحضير',ready:'مسودة جاهزة',local:'محلي فقط',waiting:'بانتظار تأكيد',requested:'قُبل الطلب فقط',opened:'مفتوح للمراجعة',merged:'دُمج بتأكيد',monitoring:'قراءة الحالة',success:'نجاح مطابق',failed:'تعذّر',cancelled:'توقّف',unknown:'غير محسوم'};
const allowed={draft:['pending','working','ready','failed','cancelled'],local:['pending','local'],checks:['pending','metadata','waiting','requested','unknown','failed','cancelled'],pr:['pending','waiting','opened','merged','unknown','failed','cancelled'],deploy:['pending','waiting','requested','monitoring','success','unknown','failed','cancelled']};
const flows={chat:'الدردشة',clarify:'توضيح النطاق',workflow:'نشر المشروع',ci:'فحوصات CI'};
const scope=()=>`${sessionEpoch}:${activeWorkspaceId()}`;
const key=id=>`${sessionEpoch}:${activeWorkspaceId()}:${id}`;
function notify(){for(const fn of listeners)fn();}
// A private content fingerprint detects edits, including silent streaming edits.
function fingerprint(id){const c=getRow('conversations',id),p=getRow('projects',c?.project_id);let h=2166136261;const text=JSON.stringify([c?.project_id||null,p?.html||'',Object.entries(p?.files||{}).sort(([a],[b])=>a.localeCompare(b))]);for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);return h;}
function bindings(id){return JSON.stringify(activeProfiles(id).map(p=>[p.id,p.type,p.config?.repo,p.config?.branch,p.config?.project,p.config?.kind,p.config?.projectRef]).sort(([a],[b])=>a.localeCompare(b)));}
function localState(id){const p=getRow('projects',getRow('conversations',id)?.project_id);return p&&(p.html||Object.keys(p.files||{}).length)?'local':'pending';}
function row(id){if(!id||!getRow('conversations',id))return null;const r=records.get(key(id));if(r&&(r.fingerprint!==fingerprint(id)||r.bindings!==bindings(id))){const edited=r.fingerprint!==fingerprint(id);r.fingerprint=fingerprint(id);r.bindings=bindings(id);r.revision++;if(edited)r.steps.local=localState(id);for(const s of ['checks','pr','deploy'])r.steps[s]='pending';}return r;}
export function taskHandle(id,flow='chat',{fresh=false}={}){
 if(!id||!getRow('conversations',id)||!Object.hasOwn(flows,flow))return null;
 if(observedScope!==scope()){observedScope=scope();records.clear();background.clear();}
 if(fresh)anchorProjectTask(id);
 let r=row(id);if(!r||fresh){r={id:++serial,revision:0,flow,fingerprint:fingerprint(id),bindings:bindings(id),steps:{draft:'pending',local:localState(id),checks:'pending',pr:'pending',deploy:'pending'}};records.set(key(id),r);if(records.size>100)records.delete(records.keys().next().value);}
 r.flow=flow;notify();return {key:key(id),conversation:id,id:r.id,revision:r.revision};
}
export function taskStep(handle,stage,status){
 if(!handle||handle.key!==key(handle.conversation)||!Object.hasOwn(stages,stage)||!Object.hasOwn(labels,status)||!allowed[stage].includes(status))return false;
 const r=row(handle.conversation);if(!r||r.id!==handle.id||(r.revision!==handle.revision&&!['draft','local'].includes(stage))){notify();return false;}
 r.steps[stage]=status;notify();return true;
}
export function taskSnapshot(id){const r=row(id);return r?{id:r.id,revision:r.revision,flow:r.flow,steps:{...r.steps}}:null;}
export function backgroundTaskState(id,statuses,{unread=0}={}){if(!id)return;background.set(key(id),{statuses:statuses.filter(s=>['queued','running','needs_input','completed','failed','cancelled'].includes(s)).slice(0,16),unread:Math.max(0,unread)});if(background.size>100)background.delete(background.keys().next().value);notify();}
export function mountTaskState(host,conversation){
 let loopWasHidden=null;
 function render(){
  const id=conversation(),r=taskSnapshot(id),data=background.get(key(id))||{},jobs=data.statuses||[];
  // Arena-calm: the strip is only a status/reopen affordance. It stays hidden
  // for idle or finished foreground work (that story belongs to the message
  // itself); it surfaces for the publish workflow, waiting/failed/active work,
  // or active background jobs. Finished results live in their message card. The full honest detail stays in the collapsed body.
  const attention=r&&(r.flow==='workflow'||Object.entries(r.steps).some(([s,v])=>(s!=='draft'&&v==='working')||['waiting','monitoring','failed'].includes(v)));
  host.hidden=!attention&&!jobs.some(s=>['queued','running','needs_input'].includes(s));
  if(!r&&!jobs.length){host.hidden=true;host.replaceChildren();loopWasHidden=null;return;}
  const full=(r?`أبو علي: ${flows[r.flow]} · `+Object.entries(stages).map(([s,label])=>`${label}: ${labels[r.steps[s]]}`).join(' ← '):'أبو علي: لا تنفيذ أمامي مثبت')+(jobs.length?` · الخلفية: ${jobs.filter(s=>['queued','running'].includes(s)).length} نشطة/بالانتظار، ${jobs.filter(s=>s==='completed').length} مسودة مكتملة — لا تطبيق أو نشر`:'');
  host.title='حالة مؤقتة؛ طلب التنفيذ مو إثبات نجاح. الخلفية مسودة فقط.';
  let details=host.querySelector('details');
  if(!details){
   details=document.createElement('details');
   details.append(document.createElement('summary'),document.createElement('p'));
   host.replaceChildren(details);
   const actions=document.createElement('div');actions.className='task-strip-actions';host.append(actions);
  }
  // Keep disclosure and keyboard focus stable while live events update the facts.
  const focus=r?(Object.entries(r.steps).find(([s,v])=>s!=='draft'&&['failed','waiting','working','monitoring'].includes(v))||Object.entries(r.steps).find(([s,v])=>s==='draft'&&['failed','waiting'].includes(v))||null):null;
  const shortLabels={waiting:'بانتظار تأكيد',failed:'تعذّر',working:'جارٍ العمل',monitoring:'جارٍ المتابعة',ready:'مسودة جاهزة',pending:'بانتظار البدء',local:'محلي فقط',requested:'قُبل الطلب',opened:'مفتوح للمراجعة',metadata:'بيانات المستودع فقط',success:'اكتمل بنجاح',cancelled:'توقّف',unknown:'غير محسوم',merged:'تم الدمج'};
  const shortStatus=focus?shortLabels[focus[1]]||labels[focus[1]]:shortLabels[r?.steps.draft]||labels[r?.steps.draft]||'';
  let summary=r?(focus?`${stages[focus[0]]}: ${shortStatus}`:`${flows[r.flow]} · ${shortStatus}`):'مهام بالخلفية';
  const activeJobs=jobs.filter(s=>['queued','running','needs_input'].includes(s)).length;
  if(activeJobs)summary+=` · ${activeJobs} جارٍ`;
  if(data.unread)summary+=` · ${data.unread} جديدة`;
  if(details.firstElementChild.textContent!==summary)details.firstElementChild.textContent=summary;
  if(details.lastElementChild.textContent!==full)details.lastElementChild.textContent=full;
  // When the publish card itself was dismissed, open the strip once so its
  // reopen action is reachable without squeezing the summary line.
  const loopHost=host.closest('.chat-panel')?.querySelector('.closed-loop-host');
  const loopHidden=!!loopHost?.hidden;
  if(loopHidden&&loopWasHidden===false)details.open=true;
  loopWasHidden=loopHidden;
  const actions=host.querySelector('.task-strip-actions');actions.replaceChildren();
  const action=(label,event,cls)=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=()=>window.dispatchEvent(new CustomEvent(event));actions.append(b);};
  if(r?.flow==='workflow'||host.closest('.chat-panel')?.querySelector('.closed-loop-card'))action('فتح بطاقة النشر','studio:reopen-workflow','task-reopen-workflow');
  if(jobs.length)action(`المهام${data.unread?' · '+data.unread+' جديدة':''}`,'studio:task-jobs','task-jobs-toggle');
 }

 listeners.add(render);const stops=['project-snapshot','projects','conversations','ui','settings','oauth-connectors','workflow-card'].map(e=>on(e,render));render();return()=>{listeners.delete(render);stops.forEach(fn=>fn());};
}
let observedScope=scope();
for(const event of ['session','workspace'])on(event,()=>{if(observedScope!==scope()){observedScope=scope();records.clear();background.clear();notify();}});
