import {state,sessionEpoch,activeWorkspaceId,workspaceList,on} from './store.js';
import {ensureFreshToken} from './supabase.js';
import {saveProfile,runConnectorAction,getProfiles,deleteProfile,setBinding} from './connectors.js';
import {modal,confirmModal} from './ui.js';
import {esc,uuid} from './util.js';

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
 const returnFocus=document.activeElement;
 const epoch=sessionEpoch,workspaceId=activeWorkspaceId(),body=document.createElement('div');body.className='cf-connector';
 const headingId='cf-title-'+uuid();
 const workspaceName=workspaceList().find(w=>w.id===workspaceId)?.name||'المساحة الرئيسية';
 const scopeNote=`<p class="cf-workspace-scope" dir="auto">مساحة العمل · ${esc(workspaceName)}</p>`;
 const header=`<div class="oauth-brands"><span class="oauth-studio-mark" aria-label="Abu Ali Studio">ϟ</span><span class="oauth-link-line" aria-hidden="true">↔</span><span class="oauth-mark cloudflare" aria-label="Cloudflare">☁</span></div><span class="oauth-eyebrow">ABU ALI STUDIO · SECURE CONNECTION</span>`;
 const security='<p class="oauth-security">Encrypted connection · Tokens never enter the browser app</p>';
 const dashboard='<a class="oauth-text cf-dashboard" href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">Open Cloudflare dashboard ↗</a>';
 body.innerHTML='<p class="cf-feedback" role="status">أبو علي يتحقق من اتصال Cloudflare…</p>';
 let closed=false,busy=false,allowDeploy=false,resources=[],page=1,profile=getProfiles('cloudflare').find(p=>p.config.serverSide),off=[];
 const m=modal({title:'ربط Cloudflare — مساحة العمل الحالية',body,wide:true,onClose:()=>{closed=true;off.forEach(fn=>fn());if(returnFocus?.isConnected)returnFocus.focus();}});
 m.el.classList.add('cf-connection-overlay','oauth-overlay');
 requestAnimationFrame(()=>{if(closed)m.el.classList.remove('show');});
 const dialog=m.el.querySelector('.modal');dialog.classList.add('oauth-dialog','dark','cf-connection-dialog');dialog.setAttribute('aria-labelledby',headingId);
 const close=m.el.querySelector('.modal-close');close.classList.add('oauth-close');close.setAttribute('aria-label','Close connector');dialog.prepend(close);m.el.querySelector('.modal-head').remove();
 m.el.addEventListener('keydown',event=>{if(event.key!=='Tab')return;const nodes=[...dialog.querySelectorAll('button:not(:disabled),a[href],input,select,summary,[tabindex="0"]')].filter(node=>node.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}});
 off=[on('workspace',()=>m.close()),on('session',()=>m.close())];
 const valid=()=>!closed&&epoch===sessionEpoch&&workspaceId===activeWorkspaceId();
 const messages={CLOUDFLARE_ACCOUNT_REQUIRED:'اختر حساب Cloudflare أو أدخل Account ID؛ توكن السيرفر متوفر.',CLOUDFLARE_TOKEN_PERMISSIONS_REQUIRED:'صلاحيات Cloudflare غير كافية؛ راجع نطاق التوكن. لاكتشاف الحسابات تحتاج Account Read، أو أدخل Account ID يدوياً.',CLOUDFLARE_SERVER_TOKEN_INVALID:'صيغة CLOUDFLARE_API_TOKEN غير صالحة؛ راجع إعداد السيرفر.',CLOUDFLARE_SERVER_ACCOUNT_INVALID:'CLOUDFLARE_ACCOUNT_ID غير صالح؛ راجع إعداد السيرفر.',CLOUDFLARE_SERVER_ACCOUNT_FIXED:'الحساب محدد بإعداد السيرفر؛ لا يمكن تبديله من الواجهة.'};
 const error=e=>{if(valid()){const node=body.querySelector('.cf-feedback');if(node)node.textContent='أبو علي: '+(messages[e.message]||e.message||'تعذّر الاتصال.');}};
 const run=async fn=>{if(busy||!valid())return;busy=true;body.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();}catch(e){error(e);}finally{busy=false;if(valid()){body.querySelectorAll('button').forEach(b=>b.disabled=false);const deploy=body.querySelector('.cf-deploy');if(deploy)deploy.disabled=!allowDeploy;}}};
 const read=async action=>{const result=await cloudflareRequest('read?action='+action);if(valid())body.querySelector('.cf-output').textContent=JSON.stringify(result.data,null,2);};
 const launcher=status=>{
  const backed=status?.connected&&status.source==='server_env';
  const source=backed?'متصل عبر بيئة السيرفر':status?.connected?'متصل عبر توكن شخصي':'تحقق من اتصال السيرفر للمتابعة';
  body.innerHTML=header+`<h2 id="${headingId}">Connect to Cloudflare</h2>${scopeNote}<p dir="auto">${backed?'الاتصال متوفر من السيرفر؛ لا تحتاج إدخال توكن. تابع لاختيار الحساب وPages أو Worker لهذه المساحة.':'Connect securely, then choose the account and project for your active workspace.'}</p><div class="oauth-connection-summary"><span class="oauth-dot"></span><span class="cf-feedback" role="status" dir="auto">أبو علي: ${source}</span>${status?.selected?`<small dir="auto">${esc(status.selected.kind+' · '+status.selected.name)}</small>`:''}</div><button class="oauth-primary cf-primary">${status?.connected?'Continue to workspace':'Check server connection'}</button><button class="oauth-text cf-continue">Already authorized? Continue</button>${dashboard}${status?.source==='user_token'?'<p class="oauth-security">Personal tokens are sent once over HTTPS and stored encrypted on the server.</p>':security}`;
  const proceed=()=>run(()=>render());
  body.querySelector('.cf-primary').onclick=proceed;
  body.querySelector('.cf-continue').onclick=proceed;
 };
 const render=async(phase='selector')=>{
  const status=await cloudflareRequest('status');if(!valid())return;
  if(phase==='launcher'){launcher(status);return;}
  allowDeploy=status.selected?.kind==='pages';
  const sourceLabel=status.source==='server_env'?'متصل عبر بيئة السيرفر':status.connected?'متصل عبر توكن شخصي':'غير متصل';
  const manualForm=`<label class="field">Account ID<input class="inp cf-account" autocomplete="off" spellcheck="false" maxlength="32"></label><label class="field">API Token<input class="inp cf-token" type="password" autocomplete="new-password" spellcheck="false" maxlength="256"></label><button class="btn btn-gold cf-connect">حفظ آمن واتصال</button>`;
  const personalAdvanced=status.source==='server_env'?'<details class="cf-personal-override"><summary>اتصال شخصي متقدم</summary><div class="cf-personal-form"></div></details>':'';
  const accountPicker=`<label class="field">حساب Cloudflare<select class="inp cf-env-accounts" aria-label="Cloudflare account"><option value="">اختر حساباً</option></select></label><details class="cf-account-manual"><summary>إدخال Account ID يدوياً</summary><label class="field">Account ID<input class="inp cf-env-account" maxlength="32" autocomplete="off"></label></details><button class="oauth-primary cf-use-account">استخدام حساب السيرفر</button>`;
  const targetPicker=`<label class="field">Pages / Worker<select class="inp cf-target" aria-label="Cloudflare target"></select></label><button class="oauth-primary cf-select">ربط الهدف بالمساحة</button><div class="cf-secondary"><button class="oauth-text cf-deployments">النشرات</button><button class="oauth-text cf-refresh">تحديث</button></div><details class="cf-advanced"><summary>خيارات متقدمة</summary><div class="cf-actions"><button class="btn cf-more">المزيد من الأهداف</button><button class="btn cf-env">أسماء المتغيرات</button></div><label class="field">Deployment ID لإعادة محاولة نشرة فاشلة (اختياري)<input class="inp cf-retry" autocomplete="off" maxlength="36"></label><button class="btn cf-deploy" ${status.selected?.kind==='pages'?'':'disabled'}>نشر Pages…</button><button class="oauth-text cf-disconnect">${status.source==='server_env'?'إلغاء اختيار الهدف':'فصل الربط الشخصي'}</button>${personalAdvanced}${dashboard}</details><pre class="cf-output" dir="ltr"></pre>`;
  body.innerHTML=header+`<h2 id="${headingId}">ربط Cloudflare</h2>${scopeNote}<p class="cf-feedback" role="status" dir="auto">أبو علي: ${sourceLabel} · ${esc(status.selected?.name||'اختر حسابك والهدف')} ${status.guardReady?'· النشر بعد تأكيد':''}</p>${!status.connected?`<p class="conn-guide">الاتصال غير متوفر. راجع إعداد السيرفر أو استخدم ربطاً شخصياً.</p><details class="cf-manual"><summary>ربط شخصي متقدم</summary>${manualForm}</details>`:status.accountRequired?accountPicker:targetPicker}${!status.connected||status.accountRequired?`<button class="oauth-text cf-refresh">تحديث</button><details class="cf-advanced"><summary>المساعدة والخيارات المتقدمة</summary><p class="conn-guide">صلاحيات محدودة: Pages Read/Edit وWorkers Scripts Read حسب الحاجة. لا تستخدم Global API Key.</p>${personalAdvanced}${dashboard}</details>`:''}<p class="oauth-security">${status.source==='server_env'?'Encrypted connection · Tokens never enter the browser app':'Personal tokens are sent once over HTTPS and stored encrypted on the server.'}</p>`;
  body.querySelector('.cf-refresh').onclick=()=>run(()=>render());
  const bindPersonal=()=>{const personalButton=body.querySelector('.cf-connect');
   if(personalButton)personalButton.onclick=()=>run(async()=>{const token=body.querySelector('.cf-token').value,accountId=body.querySelector('.cf-account').value.trim();body.querySelector('.cf-token').value='';await cloudflareRequest('connect',{token,accountId});if(valid())await render();});
  };bindPersonal();
  const advanced=body.querySelector('.cf-personal-override');
  if(advanced)advanced.ontoggle=()=>{if(!valid())return;advanced.querySelector('.cf-personal-form').innerHTML=advanced.open?manualForm:'';body.querySelector('.oauth-security').textContent=advanced.open?'Personal tokens are sent once over HTTPS and stored encrypted on the server.':'Encrypted connection · Tokens never enter the browser app';bindPersonal();};
  if(!status.connected)return;
  if(status.accountRequired){
   body.querySelector('.cf-use-account').onclick=()=>run(async()=>{const accountId=body.querySelector('.cf-env-account').value.trim()||body.querySelector('.cf-env-accounts').value;await cloudflareRequest('connect',{accountId});if(valid())await render();});
   try{const result=await cloudflareRequest('accounts');if(!valid())return;body.querySelector('.cf-env-accounts').innerHTML='<option value="">اختر حساباً</option>'+result.accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');if(result.accounts.length===1){await cloudflareRequest('connect',{accountId:result.accounts[0].id});if(valid())await render();}}catch(e){error(e);}return;
  }
  const fill=()=>{body.querySelector('.cf-target').innerHTML=resources.map((r,i)=>`<option value="${i}" ${r.kind===status.selected?.kind&&r.name===status.selected?.name?'selected':''}>${esc(r.kind+' · '+r.name)}</option>`).join('');};
  const load=async(next=false)=>{const result=await cloudflareRequest('resources?page='+(next?page+1:1));if(!valid())return;page=next?page+1:1;resources=next?[...resources,...result.resources]:result.resources;fill();if(result.warnings?.length)body.querySelector('.cf-feedback').textContent='أبو علي: '+result.warnings.join(' · ');};
  body.querySelector('.cf-more').onclick=()=>run(()=>load(true));
  body.querySelector('.cf-select').onclick=()=>run(async()=>{const target=resources[Number(body.querySelector('.cf-target').value)];if(!target)throw new Error('اختر هدفاً أولاً.');const result=await cloudflareRequest('select',target);if(!valid())return;const saved=saveProfile({id:profile?.id,type:'cloudflare',name:'Cloudflare · '+result.selected.name,config:{serverSide:true,project:result.selected.name,kind:result.selected.kind},secrets:{}});if(!saved.ok)throw new Error(saved.error);profile=saved.profile;if(state.ui.conversationId)setBinding(state.ui.conversationId,profile.id,true);window.dispatchEvent(new CustomEvent('studio:connector-updated'));await render();});
  body.querySelector('.cf-deployments').onclick=()=>run(()=>read('deployments'));
  body.querySelector('.cf-env').onclick=()=>run(()=>read('env_names'));
  body.querySelector('.cf-disconnect').onclick=()=>run(async()=>{if(!window.confirm('إلغاء ربط الهدف أو التوكن الشخصي لهذه المساحة؟ توكن السيرفر، إن وجد، يبقى متاحاً. لا تُحذف بيانات خارجية.'))return;await cloudflareRequest('disconnect',{});if(valid()){getProfiles('cloudflare').forEach(p=>deleteProfile(p.id));profile=null;await render();}});
  body.querySelector('.cf-deploy').onclick=()=>run(async()=>{if(!profile||status.selected?.kind!=='pages')throw new Error('اربط مشروع Pages أولاً؛ نشر Worker غير مدعوم.');const deploymentId=body.querySelector('.cf-retry').value.trim();const result=await runConnectorAction({profile,action:'trigger_deployment',params:{deploymentId},confirm:details=>confirmModal(details.description,{title:'تأكيد نشر Cloudflare',confirmLabel:'تأكيد النشر'})});if(valid())body.querySelector('.cf-output').textContent=result.ok?result.summary:result.message;});
  await load();
 };
 launcher(null);body.querySelectorAll('button').forEach(b=>b.disabled=true);
 void render('launcher').catch(error).finally(()=>{if(valid()){body.querySelectorAll('button').forEach(b=>b.disabled=false);close.focus();}});return m;
}
