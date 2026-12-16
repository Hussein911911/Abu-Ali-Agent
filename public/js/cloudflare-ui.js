import {state,sessionEpoch,activeWorkspaceId,on} from './store.js';
import {ensureFreshToken} from './supabase.js';
import {saveProfile,runConnectorAction,getProfiles,deleteProfile} from './connectors.js';
import {modal,confirmModal} from './ui.js';
import {esc} from './util.js';

export async function cloudflareRequest(action,body){
 const epoch=sessionEpoch,workspaceId=activeWorkspaceId(),session=await ensureFreshToken();
 if(epoch!==sessionEpoch)throw new Error('SESSION_CHANGED');
 const response=await fetch(`/api/connectors/cloudflare/${action}${action.includes('?')?'&':'?'}workspaceId=${encodeURIComponent(workspaceId)}`,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:{Authorization:`Bearer ${session.access_token}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});
 const result=await response.json().catch(()=>({}));
 if(epoch!==sessionEpoch)throw new Error('SESSION_CHANGED');
 if(!response.ok)throw new Error(result.error||'CLOUDFLARE_UNAVAILABLE');
 return result;
}
export function openCloudflare(){
 const epoch=sessionEpoch,workspaceId=activeWorkspaceId(),body=document.createElement('div');body.className='cf-connector';
 let closed=false,busy=false,allowDeploy=false,resources=[],page=1,profile=getProfiles('cloudflare').find(p=>p.config.serverSide),off=[];
 const m=modal({title:'ربط Cloudflare — مساحة العمل الحالية',body,wide:true,onClose:()=>{closed=true;off.forEach(fn=>fn());}});
 off=[on('workspace',()=>m.close()),on('session',()=>m.close())];
 const valid=()=>!closed&&epoch===sessionEpoch&&workspaceId===activeWorkspaceId();
 const error=e=>{if(valid()){const node=body.querySelector('.cf-feedback');if(node)node.textContent='أبو علي: '+(e.message||'تعذّر الاتصال.');}};
 const run=async fn=>{if(busy||!valid())return;busy=true;body.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();}catch(e){error(e);}finally{busy=false;if(valid()){body.querySelectorAll('button').forEach(b=>b.disabled=false);const deploy=body.querySelector('.cf-deploy');if(deploy)deploy.disabled=!allowDeploy;}}};
 const read=async action=>{const result=await cloudflareRequest('read?action='+action);if(valid())body.querySelector('.cf-output').textContent=JSON.stringify(result.data,null,2);};
 const render=async()=>{
  const status=await cloudflareRequest('status');if(!valid())return;
  allowDeploy=status.selected?.kind==='pages';
  body.innerHTML=`<p class="conn-guide">توكن API محدود: Account → Cloudflare Pages: Read/Edit، وWorkers Scripts: Read حسب الحاجة. ممنوع Global API Key. التوكن يُرسل مرة واحدة ويُحفظ مشفّراً بالسيرفر فقط.</p><p class="cf-feedback" role="status">أبو علي: ${status.connected?'متصل':'غير متصل'} · ${esc(status.selected?.name||'اختر Pages أو Worker')} ${status.guardReady?'· التأكيد جاهز':''}</p>${!status.connected?`<label class="field">Account ID<input class="inp cf-account" autocomplete="off" spellcheck="false" maxlength="32"></label><label class="field">API Token<input class="inp cf-token" type="password" autocomplete="new-password" spellcheck="false" maxlength="256"></label><button class="btn btn-gold cf-connect">حفظ آمن واتصال</button>`:`<label class="field">الهدف<select class="inp cf-target" aria-label="Cloudflare target"></select></label><div class="cf-actions"><button class="btn btn-gold cf-select">ربط الهدف بالمساحة</button><button class="btn cf-more">المزيد من الأهداف</button><button class="btn cf-deployments">النشرات</button><button class="btn cf-env">أسماء المتغيرات</button><button class="btn cf-deploy" ${status.selected?.kind==='pages'?'':'disabled'}>نشر Pages…</button><button class="btn cf-disconnect">فصل الربط</button></div><label class="field">Deployment ID لإعادة محاولة نشرة فاشلة (اختياري)<input class="inp cf-retry" autocomplete="off" maxlength="36"></label><pre class="cf-output" dir="ltr"></pre>`}`;
  if(!status.connected){body.querySelector('.cf-connect').onclick=()=>run(async()=>{const token=body.querySelector('.cf-token').value,accountId=body.querySelector('.cf-account').value.trim();body.querySelector('.cf-token').value='';await cloudflareRequest('connect',{token,accountId});if(valid())await render();});return;}
  const fill=()=>{body.querySelector('.cf-target').innerHTML=resources.map((r,i)=>`<option value="${i}" ${r.kind===status.selected?.kind&&r.name===status.selected?.name?'selected':''}>${esc(r.kind+' · '+r.name)}</option>`).join('');};
  const load=async(next=false)=>{const result=await cloudflareRequest('resources?page='+(next?page+1:1));if(!valid())return;page=next?page+1:1;resources=next?[...resources,...result.resources]:result.resources;fill();if(result.warnings?.length)body.querySelector('.cf-feedback').textContent='أبو علي: '+result.warnings.join(' · ');};
  body.querySelector('.cf-more').onclick=()=>run(()=>load(true));
  body.querySelector('.cf-select').onclick=()=>run(async()=>{const target=resources[Number(body.querySelector('.cf-target').value)];if(!target)throw new Error('اختر هدفاً أولاً.');const result=await cloudflareRequest('select',target);if(!valid())return;const saved=saveProfile({id:profile?.id,type:'cloudflare',name:'Cloudflare · '+result.selected.name,config:{serverSide:true,project:result.selected.name,kind:result.selected.kind},secrets:{}});if(!saved.ok)throw new Error(saved.error);profile=saved.profile;window.dispatchEvent(new CustomEvent('studio:connector-updated'));await render();});
  body.querySelector('.cf-deployments').onclick=()=>run(()=>read('deployments'));
  body.querySelector('.cf-env').onclick=()=>run(()=>read('env_names'));
  body.querySelector('.cf-disconnect').onclick=()=>run(async()=>{if(!window.confirm('فصل Cloudflare لهذه المساحة فقط؟ لا تُحذف أي بيانات خارجية.'))return;await cloudflareRequest('disconnect',{});if(valid()){getProfiles('cloudflare').forEach(p=>deleteProfile(p.id));profile=null;await render();}});
  body.querySelector('.cf-deploy').onclick=()=>run(async()=>{if(!profile||status.selected?.kind!=='pages')throw new Error('اربط مشروع Pages أولاً؛ نشر Worker غير مدعوم.');const deploymentId=body.querySelector('.cf-retry').value.trim();const result=await runConnectorAction({profile,action:'trigger_deployment',params:{deploymentId},confirm:details=>confirmModal(details.description,{title:'تأكيد نشر Cloudflare',confirmLabel:'تأكيد النشر'})});if(valid())body.querySelector('.cf-output').textContent=result.ok?result.summary:result.message;});
  await load();
 };
 void render().catch(error);return m;
}
