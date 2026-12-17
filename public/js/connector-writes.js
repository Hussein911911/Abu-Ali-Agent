import { ensureFreshToken } from './supabase.js';
import { sessionEpoch, activeWorkspaceId } from './store.js';

/** The browser never manufactures approval tokens or sends provider tokens. */
export async function confirmedConnectorWrite({profile,action,params,project,confirm,signal,guard=()=>{}}) {
 if(!profile?.config?.oauth&&!profile?.config?.serverSide)throw new Error('اربط حساب OAuth واختر المشروع أولاً؛ الكتابة اليدوية القديمة مقفلة للحماية.');
 const epoch=sessionEpoch;
 const request=async(stage,body)=>{
  guard();
  if(signal?.aborted||epoch!==sessionEpoch)throw new DOMException('Session changed','AbortError');
  const session=await ensureFreshToken();guard();
  const response=await fetch(`/api/connectors/${profile.type}/${stage}?workspaceId=${encodeURIComponent(activeWorkspaceId())}`,{method:'POST',credentials:'same-origin',signal,headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  guard();if(epoch!==sessionEpoch)throw new DOMException('Session changed','AbortError');
  if(!response.ok){const message=data.error==='CONFIRMATION_STORE_UNAVAILABLE'?'أبو علي يحتاج تهيئة سجل التأكيد في قاعدة Studio أو استعادة اتصالها؛ القراءة متاحة.':data.error==='PROJECT_INACTIVE_OR_UNAVAILABLE'?'مشروع Supabase غير نشط أو غير متاح. فعّله وأعد الربط.':data.error==='ROW_LIMIT_OR_MATCH_CHANGED'?'عدد الصفوف تجاوز الحد أو تغيّر؛ حدّد فلتر أدق وأعد التأكيد.':data.error==='GITHUB_WORKFLOW_PARTIAL'?`لم يكتمل رفع المشروع. راجع الفرع ${data.branch}؛ لم يتغير الفرع الافتراضي.`:data.error||'Connector request failed';throw Object.assign(new Error(message),{code:data.error,status:response.status,upstreamStatus:data.upstreamStatus});}
  return data;
 };
 const target=profile.type==='github'?{repo:profile.config.repo}:profile.type==='cloudflare'?{project:profile.config.project}:{projectRef:profile.config.projectRef};
 if(params.repo&&params.repo!==target.repo)throw new Error('المستودع مختلف عن ربط هذه المحادثة.');
 const payload={...params,...target};
 if(profile.type==='github'&&action==='push')payload.files={'index.html':project?.html||'',...(project?.files||{})};
 const prepared=await request('prepare',{action,params:payload});
 const approved=confirm?await confirm({description:JSON.stringify(prepared.summary,null,2),type:profile.type,action,profileName:profile.name,appName:profile.type==='github'?'GitHub':'Supabase'}):false;
 if(!approved)return {ok:false,cancelled:true,write:true,message:'أبو علي ألغى العملية بأمان؛ لم تنفذ كتابة.'};
 const approvedToken=await request('confirm',{approvalId:prepared.approvalId});
 const result=await request('execute',{approvalId:approvedToken.approvalId});
 return {ok:true,write:true,profileId:profile.id,type:profile.type,action,name:profile.name,...result};
}
