import {icon} from './icons.js';
import {paintLoading} from './loading-ui.js';
import {state,sessionEpoch,activeWorkspaceId,on,getRow,workspaceRows,setUI,createConversation,openChatWorkspace,messagesFor,createProject,patchRow} from './store.js';
import {projectSnapshot} from './project-snapshot.js';
import {esc,downloadText} from './util.js';
import {extractCodeArtifacts} from './codeextract.js';
import {displayCode} from './project-changes.js';
import {mountProjectStatus} from './project-status.js';

/** Scoped local viewer. Preview stays sandboxed; all remote metadata reads are explicit. */
export function mountChatPreview(root,{continueProject}){
 const panel=document.createElement('aside');panel.className='chat-artifact-panel';panel.hidden=true;panel.setAttribute('aria-label','Project preview');
 panel.innerHTML=`<header class="studio-surface-header"><span class="artifact-brand" aria-hidden="true">${icon('code')}</span><div><small class="studio-kicker">WORKSPACE</small><strong>مساحة المشروع</strong></div><span class="artifact-local-badge">محلي</span><button class="icon-btn artifact-close" aria-label="Close preview">${icon('x')}</button></header>
 <label class="artifact-project-label">المشروع<select class="inp artifact-project" aria-label="Continue project"></select></label>
 <nav class="artifact-tabs" aria-label="Project views"><button class="btn" data-artifact="preview">${icon('eye')}<span>Preview</span></button><button class="btn" data-artifact="code">${icon('code')}<span>Code</span></button><button class="btn" data-artifact="changes">${icon('refresh')}<span>Changes</span></button></nav>
 <div class="artifact-preview-tools" aria-label="Preview controls"><span class="artifact-preview-state" role="status"></span><button type="button" class="btn artifact-device" aria-pressed="false">عرض موبايل</button><button type="button" class="btn artifact-reload">تحديث المعاينة</button></div><section class="artifact-files-section"><div class="artifact-section-title"><strong>${icon('folder')} Files</strong><span class="artifact-file-count"></span></div><div class="artifact-files" aria-label="Project files"></div><details class="artifact-baseline-note"><summary>Task changes · مقارنة محلية</summary><p>خط مقارنة محلي ثابت للمهمة/المشروع داخل هذا التبويب، مو server git diff. لا يُعاد ضبطه بإعادة فتح الدردشة؛ إعادة تحميل الصفحة تبدأ خطاً جديداً. إحصاء الكتل كاستبدال، مو خوارزمية Git. العرض والمعاينة والتنزيل من لقطة منقّحة واحدة؛ المصدر المحفوظ لا يتغيّر. عند تجاوز حدود العرض لا تتوفر معاينة أو تنزيل ناقص بصمت.</p></details></section>
 <p class="artifact-snapshot-note" role="status" dir="rtl"></p><div class="artifact-empty" dir="rtl"><span class="artifact-empty-icon" aria-hidden="true">${icon('code')}</span><h3>فكرتك تبدأ من هنا</h3><p>اوصف لأبو علي شتريد تبني بالدردشة.<br>ملفات مشروعك ومعاينته تظهر هنا، بمكان واحد.</p><button class="btn artifact-start">${icon('chat')} ابدأ بالدردشة</button><button class="btn artifact-recover" hidden>استرجاع كود من هذه المحادثة</button><small>عندك مشروع؟ اختاره من القائمة بالأعلى.</small></div><iframe title="Project preview" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><pre class="artifact-source" tabindex="0" hidden></pre><div class="artifact-diffs" hidden></div>
 <details class="artifact-review"><summary>PRs & Checks <span>حالة المستودع فقط</span></summary><button class="btn artifact-refresh-status">تحديث من GitHub</button><div class="artifact-remote" role="status">لم تُجلب بيانات بعد. لا يُشغّل هذا الزر فحوصات.</div></details>

 <footer class="artifact-actions"><button class="btn artifact-publish">مراجعة GitHub ودمج</button><button class="btn artifact-database">قاعدة البيانات</button><button class="btn artifact-continue">${icon('chat')} متابعة بالدردشة</button><button class="btn artifact-export">${icon('download')} تنزيل HTML المجمّع</button></footer>`;
 root.append(panel);let pane='preview',selected=null,file='index.html',lastHtml=null,focusReturn=null,currentView=null,mobilePreview=false;
 const select=panel.querySelector('select'),frame=panel.querySelector('iframe'),code=panel.querySelector('pre'),diffs=panel.querySelector('.artifact-diffs');
 const remote=mountProjectStatus(panel.querySelector('.artifact-remote'),{projectId:()=>selected});
 function recoverable(){const id=state.ui.conversationId;if(!id||!getRow('conversations',id))return null;for(const row of messagesFor(id).slice(-20).reverse()){if(row.role!=='assistant'||String(row.content||'').length>200000)continue;const artifacts=extractCodeArtifacts(row.content);if(artifacts.html&&/<!doctype html|<html[\s>]|<body[\s>]/i.test(artifacts.html))return artifacts;}return null;}
 function render(){
  const rows=workspaceRows('projects'),chat=getRow('conversations',state.ui.conversationId),desired=selected||chat?.project_id;
  const project=rows.find(p=>p.id===desired);selected=project?.id||null;panel.dataset.projectId=selected||'';panel.classList.toggle('artifact-has-project',!!project);panel.dataset.view=pane;
  select.innerHTML='<option value="">اختر مشروعاً</option>'+rows.map(p=>`<option value="${esc(p.id)}" ${p.id===selected?'selected':''}>${esc(displayCode(p.name))}</option>`).join('');
  currentView=project?projectSnapshot(project):null;
  const files=currentView?.files||{},changes=currentView?.changes||[],byName=new Map(changes.map(c=>[c.name,c]));
  const hasSource=Object.values(files).some(value=>typeof value==='string'&&value.trim());panel.classList.toggle('artifact-has-project',!!project&&hasSource);
  const list=panel.querySelector('.artifact-files');list.replaceChildren();const folders=new Map();
  const fileHost=name=>{let parent=list,path='';for(const segment of name.split('/').slice(0,-1)){path+=(path?'/':'')+segment;if(!folders.has(path)){const folder=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('div');folder.className='artifact-folder';folder.open=true;title.textContent=segment;body.className='artifact-folder-children';folder.append(title,body);parent.append(folder);folders.set(path,body);}parent=folders.get(path);}return parent;};
  for(const name of [...new Set([...Object.keys(files),...changes.map(c=>c.name)])].sort()){
   const row=document.createElement('button');row.type='button';row.className='artifact-file';row.setAttribute('aria-pressed',String(file===name&&pane==='code'));
   const label=document.createElement('span');label.textContent=name.split('/').at(-1);row.title=name;const delta=byName.get(name),stats=document.createElement('small');stats.textContent=delta?`+${delta.added} −${delta.removed}`:'—';stats.className='artifact-line-stats';row.append(label,stats);row.onclick=()=>{file=name;pane=Object.hasOwn(files,name)?'code':'changes';render();};fileHost(name).append(row);
  }
  panel.querySelector('.artifact-preview-state').textContent=project?'ملفات محلية · النشر غير متحقق':'ماكو مشروع مرتبط';
  panel.querySelector('.artifact-device').disabled=!project;panel.querySelector('.artifact-reload').disabled=!project||currentView?.limited;
  panel.querySelector('.artifact-file-count').textContent=`${Object.keys(files).length} files · ${currentView?.changes?changes.length+' changed':'diff unavailable'} · local`;
  const html=currentView&&!currentView.limited?currentView.html:'';
  panel.querySelector('.artifact-snapshot-note').textContent=currentView?`أبو علي: لقطة محلية${currentView.redacted?' منقّحة من أسرار/عناوين IP':''} · ${currentView.baselineReason}${currentView.legacyIndexConflict?' · html هو مصدر index.html؛ النسخة القديمة داخل files غير مستخدمة.':''}${currentView.limited?' · عرض محدود: تجاوزت الملفات الحدود أو تضمنت أسماء غير آمنة؛ المعاينة والتنزيل متوقفان.':''}`:'';
  panel.querySelector('.artifact-recover').hidden=hasSource||!recoverable();
  panel.querySelector('.artifact-empty').hidden=hasSource;frame.hidden=!hasSource||currentView?.limited||pane!=='preview';code.hidden=!hasSource||pane!=='code';diffs.hidden=!hasSource||pane!=='changes';
  panel.querySelector('.artifact-publish').disabled=!project;panel.querySelector('.artifact-database').disabled=!project;
  panel.querySelector('.artifact-continue').disabled=!project;panel.querySelector('.artifact-export').disabled=!hasSource||currentView?.limited;
  if(html!==lastHtml){lastHtml=html;frame.srcdoc=html;}
  if(!Object.hasOwn(files,file))file=Object.keys(files)[0]||'index.html';code.textContent=files[file]||'';code.setAttribute('aria-label','File viewer · '+file);
  diffs.replaceChildren();if(!currentView?.changes)diffs.textContent='المقارنة غير متاحة لهذه اللقطة؛ لا أُظهر إحصاءً جزئياً كأنه كامل.';else if(!changes.length)diffs.textContent='لا توجد تغييرات محلية عن خط المهمة/المشروع في هذا التبويب.';
  for(const change of changes){const detail=document.createElement('details'),summary=document.createElement('summary');summary.textContent=`${change.name} · ${change.kind} · +${change.added} −${change.removed}`;detail.append(summary);for(const [title,value]of [['Before · محذوف',change.before],['After · مضاف',change.after]]){const heading=document.createElement('small'),pre=document.createElement('pre');heading.textContent=title;pre.textContent=value;detail.append(heading,pre);}diffs.append(detail);}
  panel.querySelectorAll('[data-artifact]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.artifact===pane)));
 }
 let loadingCleanup=null;
 const show=e=>{if(e.detail==='chat'){close();return;}focusReturn=document.activeElement;pane=['code','changes'].includes(e.detail)?e.detail:'preview';selected=getRow('conversations',state.ui.conversationId)?.project_id||null;panel.hidden=false;render();loadingCleanup?.();loadingCleanup=paintLoading(panel,'project');panel.querySelector('.artifact-close').focus();};
 const close=()=>{loadingCleanup?.();panel.hidden=true;remote.clear();(focusReturn?.isConnected?focusReturn:document.querySelector('.workspace-panel-toggle'))?.focus();};
 panel.querySelector('.artifact-device').onclick=()=>{mobilePreview=!mobilePreview;panel.dataset.viewport=mobilePreview?'mobile':'desktop';panel.querySelector('.artifact-device').setAttribute('aria-pressed',String(mobilePreview));};
 panel.querySelector('.artifact-reload').onclick=()=>{if(currentView&&!currentView.limited){frame.srcdoc='';frame.srcdoc=currentView.html;}};
 panel.querySelector('.artifact-start').onclick=close;
 panel.querySelector('.artifact-recover').onclick=()=>{
  const chat=getRow('conversations',state.ui.conversationId),artifacts=recoverable();const existing=getRow('projects',chat?.project_id);if(!chat||existing&&(existing.html?.trim()||Object.values(existing.files||{}).some(value=>typeof value==='string'&&value.trim()))||!artifacts?.html)return;
  const restored=existing||createProject(chat.title||'Recovered local site','');patchRow('conversations',chat.id,{project_id:restored.id});patchRow('projects',restored.id,{html:artifacts.html,files:artifacts.files||{}});setUI({projectId:restored.id});selected=restored.id;render();panel.querySelector('.artifact-snapshot-note').textContent='استرجعت كوداً سابقاً من هالمحادثة محلياً فقط؛ ما رفعت على GitHub وما تحققت من تشغيله أو نشره.';
 };
 panel.querySelector('.artifact-close').onclick=close;select.onchange=()=>{selected=select.value;remote.clear();render();};
 panel.querySelectorAll('[data-artifact]').forEach(b=>b.onclick=()=>{pane=b.dataset.artifact;render();});
 panel.querySelector('.artifact-refresh-status').onclick=()=>void remote.refresh();
 const projectAction=event=>{
  const linked=getRow('conversations',state.ui.conversationId)?.project_id;
  if(!selected||linked!==selected){panel.querySelector('.artifact-snapshot-note').textContent='افتح «متابعة بالدردشة» لهذا المشروع أولاً؛ ما أستخدم ربط محادثة ثانية.';return;}
  if(innerWidth<1000)close();window.dispatchEvent(new CustomEvent(event));
 };
 panel.querySelector('.artifact-publish').onclick=()=>projectAction('studio:project-publish');
 panel.querySelector('.artifact-database').onclick=()=>projectAction('studio:project-database');
 panel.querySelector('.artifact-export').onclick=()=>{if(currentView&&!currentView.limited)downloadText(currentView.html,'index.html','text/html');};
 panel.querySelector('.artifact-continue').onclick=()=>{
  const project=workspaceRows('projects').find(p=>p.id===selected);if(!project)return;
  let chat=workspaceRows('conversations').find(c=>c.project_id===project.id);
  if(!chat)chat=createConversation({mode:'chat',projectId:project.id,title:project.name});
  openChatWorkspace(chat.id,{notify:false});continueProject();if(innerWidth<760)close();
 };
 const key=e=>{if(e.key==='Escape'&&!panel.hidden)close();};window.addEventListener('studio:workspace-panel',show);window.addEventListener('keydown',key);
 const invalidate=()=>{loadingCleanup?.();selected=null;lastHtml=null;currentView=null;remote.clear();mobilePreview=false;delete panel.dataset.viewport;panel.querySelector('.artifact-device').setAttribute('aria-pressed','false');frame.srcdoc='';code.textContent='';diffs.replaceChildren();panel.querySelector('.artifact-files').replaceChildren();select.replaceChildren();panel.querySelector('.artifact-snapshot-note').textContent='';panel.dataset.projectId='';panel.hidden=true;};
 let chatId=state.ui.conversationId,linkedId=getRow('conversations',chatId)?.project_id,observedEpoch=sessionEpoch,observedWorkspace=activeWorkspaceId();
 const off=[on('conversations',()=>{const next=getRow('conversations',state.ui.conversationId)?.project_id;if(next!==linkedId){linkedId=next;selected=null;remote.clear();if(!panel.hidden)render();}}),on('project-baseline',id=>{if(id===selected&&!panel.hidden)render();}),on('ui',()=>{if(chatId!==state.ui.conversationId){chatId=state.ui.conversationId;linkedId=getRow('conversations',chatId)?.project_id;selected=null;remote.clear();if(!panel.hidden)render();}}),on('project-snapshot',()=>{remote.clear();if(!panel.hidden)render();}),on('projects',()=>{if(!panel.hidden)render();}),on('settings',()=>{remote.clear();if(!panel.hidden)render();}),on('build-status',()=>{if(!panel.hidden)render();}),on('workspace',invalidate),on('session',()=>{if(observedEpoch!==sessionEpoch||observedWorkspace!==activeWorkspaceId()){observedEpoch=sessionEpoch;observedWorkspace=activeWorkspaceId();invalidate();}})];
 return ()=>{loadingCleanup?.();off.forEach(fn=>fn());remote.cleanup();currentView=null;window.removeEventListener('studio:workspace-panel',show);window.removeEventListener('keydown',key);frame.srcdoc='';panel.remove();};
}
