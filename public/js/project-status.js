import {beginLoading} from './loading-ui.js';
import {state,activeWorkspaceId,sessionEpoch} from './store.js';
import {activeProfiles} from './connectors.js';
import {ensureFreshToken} from './supabase.js';
/** Explicit read-only refresh. No titles, logs, artifacts, credentials or dispatch. */
export function mountProjectStatus(host,{projectId=()=>null}={}){
 let controller=null,generation=0,disposed=false,finishLoading=()=>{};
 const clear=()=>{finishLoading();generation++;controller?.abort();host.replaceChildren();};
 async function refresh(){
  clear();const ticket=generation,epoch=sessionEpoch,workspace=activeWorkspaceId(),conversation=state.ui.conversationId;
  const selectedProject=projectId();
  if(selectedProject&&state.conversations.find(c=>c.id===conversation)?.project_id!==selectedProject){host.textContent='أبو علي: هذا مشروع آخر؛ افتح محادثته لقراءة مستودعه. لا توجد نتائج منسوبة لهذه الملفات.';return;}
  const profile=activeProfiles(conversation).find(p=>p.type==='github'&&p.config.oauth),repo=profile?.config.repo;
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo||'')){host.textContent='اربط GitHub لهذه المحادثة لقراءة PRs والفحوصات.';return;}
  controller=new AbortController();const signal=controller.signal;
  const valid=()=>selectedProject===projectId()&&(!selectedProject||state.conversations.find(c=>c.id===conversation)?.project_id===selectedProject)&&!disposed&&ticket===generation&&epoch===sessionEpoch&&workspace===activeWorkspaceId()&&conversation===state.ui.conversationId&&activeProfiles(conversation).some(p=>p.id===profile.id&&p.config.repo===repo);
  host.textContent='';finishLoading=beginLoading(host,'project');
  try{
   const session=await ensureFreshToken();if(!valid())return;
   const headers={Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'};
   const request=async(url,options={})=>{const res=await fetch(url,{...options,headers,signal,credentials:'same-origin',cache:'no-store'});const data=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(new Error('Read failed'),{status:res.status});return data;};
   const q=new URLSearchParams({workspaceId:workspace,repo});
   const results=await Promise.allSettled([request('/api/connectors/github/request?workspaceId='+encodeURIComponent(workspace),{method:'POST',body:JSON.stringify({path:`/repos/${repo}/pulls?state=open&per_page=5`,method:'GET'})}),request('/api/connectors/github/ci?'+q)]);
   if(!valid())return;finishLoading();host.replaceChildren();
   const heading=document.createElement('strong');heading.textContent='حالة المستودع فقط — مو إثبات فحص الملفات المحلية';host.append(heading);
   const text=value=>{const p=document.createElement('p');p.textContent=value;host.append(p);};
   results.forEach((result,index)=>{
    if(result.status==='rejected'){text(`${index?'Checks':'PRs'} · تعذّرت القراءة${Number.isInteger(result.reason?.status)?' · HTTP '+result.reason.status:''}`);return;}
    const data=result.value;
    if(index===0){if(!Array.isArray(data)||!data.length){text('PRs · لا توجد طلبات مفتوحة متاحة.');return;}for(const pr of data.slice(0,5)){if(!Number.isSafeInteger(pr.number)||pr.number<1)continue;const a=document.createElement('a');a.href=`https://github.com/${repo}/pull/${pr.number}`;a.target='_blank';a.rel='noopener noreferrer';a.textContent=`PR #${pr.number} · ${pr.draft?'Draft':'Open'}`;host.append(a);}}
    else {const runs=Array.isArray(data.runs)?data.runs.slice(0,3):[];if(!runs.length)text('Checks · لا توجد تشغيلات متاحة لـ studio-check.yml.');for(const run of runs){const status=['success','failure','cancelled','skipped','timed_out','action_required','queued','in_progress','completed','waiting','pending','neutral'].includes(run.conclusion||run.status)?run.conclusion||run.status:'unknown';text(`Repo studio-check.yml · ${status}${/^[a-f0-9]{40}$/.test(run.commit||'')?' · '+run.commit.slice(0,8):''}`);}}
   });
   text('بيانات المستودع المرتبط، مو إثبات ارتباط PR أو فحص بهذه التغييرات المحلية. لا سجلات خام ولا تشغيل تلقائي.');
  }catch(error){if(valid()){finishLoading();host.textContent='أبو علي: تعذّرت القراءة. راجع الربط وحاول مجدداً.';}}
  finally{if(ticket===generation)finishLoading();}
 }
 return {refresh,clear,cleanup(){disposed=true;clear();}};
}
