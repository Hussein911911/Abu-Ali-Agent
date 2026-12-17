import {state,on,emit,getRow,activeWorkspaceId,workspaceRows} from './store.js';
import {composeProjectHtml} from './codeextract.js';
import {displayCode,changedFiles} from './project-changes.js';

const MAX_FILES=100,MAX_FILE=200000,MAX_TOTAL=2000000,MAX_BASELINES=24,MAX_BASELINE_CHARS=4000000;
const baselines=new Map();let revision=0,owner=state.session?.user?.id||null;
const scope=(project,conversation)=>JSON.stringify([owner,activeWorkspaceId(),conversation||null,project.id]);
// One canonical, immutable, redacted display snapshot. Never modifies saved source.
export function captureProject(project){
 const files=Object.create(null);let size=0,limited=false,redacted=false;
 // project.html is authoritative; a legacy files['index.html'] must not override it.
 const entries=[['index.html',project?.html||''],...Object.entries(project?.files||{}).filter(([name])=>name!=='index.html').sort(([a],[b])=>a.localeCompare(b))];
 for(const [name,value] of entries){
  if(typeof value!=='string'){limited=true;continue;}
  if(!name||/^(?:\/|.*(?:^|\/)\.\.(?:\/|$))/.test(name)||name.includes('\\')||/^[a-z][a-z0-9+.-]*:|[\u0000-\u001f\u007f?#]/i.test(name)||name.length>160||displayCode(name)!==name){limited=true;continue;}
  if(Object.keys(files).length>=MAX_FILES||size>=MAX_TOTAL){limited=true;continue;}
  const limit=Math.min(MAX_FILE,MAX_TOTAL-size),redactedValue=displayCode(value.slice(0,limit),limit*16+1024),safe=redactedValue.slice(0,limit);size+=safe.length;
  if(value.length>limit||redactedValue.length>limit)limited=true;if(safe!==value)redacted=true;files[name]=safe;
 }
 const html=limited?'':composeProjectHtml({html:files['index.html']||'',files:Object.fromEntries(Object.entries(files).filter(([name])=>name!=='index.html'))});
 return Object.freeze({files:Object.freeze(files),html,legacyIndexConflict:typeof project?.files?.['index.html']==='string'&&project.files['index.html']!==(project.html||''),limited,redacted,size});
}
function remember(project,conversation,reason){
 const key=scope(project,conversation);if(baselines.has(key))return baselines.get(key);
 const snapshot=captureProject(project),entry={files:snapshot.files,size:snapshot.size,limited:snapshot.limited,reason,id:++revision};
 // Do not silently rebase an existing task when the memory budget is full.
 if(baselines.size>=MAX_BASELINES||[...baselines.values()].reduce((n,b)=>n+b.size,0)+entry.size>MAX_BASELINE_CHARS)return null;
 baselines.set(key,entry);return entry;
}
export function anchorProjectTask(conversation){
 const c=getRow('conversations',conversation),project=workspaceRows('projects').find(p=>p.id===c?.project_id);if(!project)return;
 baselines.delete(scope(project,conversation));remember(project,conversation,'بداية المهمة الحالية');emit('project-baseline',project.id);
}
export function projectSnapshot(project,conversation=state.ui.conversationId){
 if(!project||!workspaceRows('projects').some(p=>p.id===project.id))return null;
 const baseline=remember(project,conversation,'أول نسخة محلية متاحة لهذا المشروع في التبويب'),current=captureProject(project);
 const safeBase=baseline?captureProject({html:baseline.files['index.html'],files:baseline.files}):null;
 return Object.freeze({...current,baselineId:baseline?.id||null,baselineReason:baseline?.reason||'خط المقارنة غير متاح — حد الذاكرة؛ لم أُنشئ مقارنة بديلة',changes:baseline&&!baseline.limited&&!safeBase.limited&&!current.limited?changedFiles(safeBase.files,current.files):null});
}
// Runs before patchRow mutates the row, including silent streaming updates.
on('project-before-change',previous=>{
 if(!previous||!workspaceRows('projects').some(p=>p.id===previous.id))return;
 for(const c of workspaceRows('conversations').filter(c=>c.project_id===previous.id))remember(previous,c.id,'قبل أول تعديل محلي في هذا التبويب');
});
on('session',()=>{const next=state.session?.user?.id||null;if(next!==owner){owner=next;baselines.clear();}});
