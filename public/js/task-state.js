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
export function backgroundTaskState(id,statuses){if(!id)return;background.set(key(id),statuses.filter(s=>['queued','running','done','failed','cancelled'].includes(s)).slice(0,16));if(background.size>100)background.delete(background.keys().next().value);notify();}
export function mountTaskState(host,conversation){
 function render(){
  const id=conversation(),r=taskSnapshot(id),jobs=background.get(key(id))||[];
  host.hidden=!r&&!jobs.length;
  if(host.hidden){host.replaceChildren();return;}
  const full=(r?`أبو علي: ${flows[r.flow]} · `+Object.entries(stages).map(([s,label])=>`${label}: ${labels[r.steps[s]]}`).join(' ← '):'أبو علي: لا تنفيذ أمامي مثبت')+(jobs.length?` · الخلفية: ${jobs.filter(s=>['queued','running'].includes(s)).length} نشطة/بالانتظار، ${jobs.filter(s=>s==='done').length} مسودة مكتملة — لا تطبيق أو نشر`:'');
  host.title='حالة مؤقتة؛ طلب التنفيذ مو إثبات نجاح. الخلفية مسودة فقط.';
  let details=host.querySelector('details');
  if(!details){
   details=document.createElement('details');
   details.append(document.createElement('summary'),document.createElement('p'));
   host.replaceChildren(details);
  }
  // Keep disclosure and keyboard focus stable while live events update the facts.
  const focus=r?Object.entries(r.steps).find(([,v])=>['failed','waiting','working','monitoring'].includes(v)):null;
  const summary=r?`أبو علي · ${flows[r.flow]} · ${focus?stages[focus[0]]+': '+labels[focus[1]]:labels[r.steps.draft]}`:'أبو علي · مهمة بالخلفية';
  if(details.firstElementChild.textContent!==summary)details.firstElementChild.textContent=summary;
  if(details.lastElementChild.textContent!==full)details.lastElementChild.textContent=full;
 }

 listeners.add(render);const stops=['project-snapshot','projects','conversations','ui','settings','oauth-connectors'].map(e=>on(e,render));render();return()=>{listeners.delete(render);stops.forEach(fn=>fn());};
}
let observedScope=scope();
for(const event of ['session','workspace'])on(event,()=>{if(observedScope!==scope()){observedScope=scope();records.clear();background.clear();notify();}});
