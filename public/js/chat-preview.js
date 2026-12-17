import {sessionEpoch,activeWorkspaceId,state,on,getRow,workspaceRows,setUI,createConversation} from './store.js';
import {composeProjectHtml} from './codeextract.js';
import {esc,downloadText} from './util.js';
import {projectFiles,changedFiles,displayCode} from './project-changes.js';
import {mountProjectStatus} from './project-status.js';

/** Scoped local viewer. Preview stays sandboxed; all remote metadata reads are explicit. */
export function mountChatPreview(root,{continueProject}){
 const panel=document.createElement('aside');panel.className='chat-artifact-panel';panel.hidden=true;panel.setAttribute('aria-label','Project preview');
 panel.innerHTML=`<header><div><small>PROJECT WORKSPACE</small><strong>المشروع · Files & Preview</strong></div><button class="icon-btn artifact-close" aria-label="Close preview">×</button></header>
 <label class="artifact-project-label">المشروع<select class="inp artifact-project" aria-label="Continue project"></select></label>
 <nav class="artifact-tabs" aria-label="Project views"><button class="btn" data-artifact="preview">Preview</button><button class="btn" data-artifact="code">Code</button><button class="btn" data-artifact="changes">Changes</button></nav>
 <section class="artifact-files-section"><div class="artifact-section-title"><strong>Files</strong><span class="artifact-file-count"></span></div><div class="artifact-files" aria-label="Project files"></div><button class="btn btn-ghost artifact-view-changes">View all changes</button><details class="artifact-baseline-note"><summary>Session changes · مقارنة محلية</summary><p>مقارنة محلية مع أول نسخة شوهدت خلال فتح الدردشة، مو git diff. الملفات المعروضة محدودة إلى 100 و200 ألف حرف للملف؛ الكتل المعدّلة تُحسب كاستبدال. العرض والتنزيل منقّحان من الأسرار وعناوين IP؛ المصدر المحفوظ لا يتغيّر.</p></details></section>
 <p class="artifact-empty">ابدأ بوصف ما تريد بناءه بالدردشة، أو اختر مشروعاً سابقاً.</p><iframe title="Project preview" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><pre class="artifact-source" tabindex="0" hidden></pre><div class="artifact-diffs" hidden></div>
 <details class="artifact-review"><summary>PRs & Checks <span>قراءة فقط</span></summary><button class="btn artifact-refresh-status">تحديث من GitHub</button><div class="artifact-remote" role="status">لم تُجلب بيانات بعد. لا يُشغّل هذا الزر فحوصات.</div></details>
 <section class="artifact-connectors"><strong>Connectors · هذه المحادثة</strong><div><button class="btn" data-connect="github">GitHub</button><button class="btn" data-connect="supabase">Supabase</button><button class="btn" data-connect="cloudflare">Cloudflare</button></div></section>
 <footer class="artifact-actions"><button class="btn artifact-continue">متابعة بالدردشة</button><button class="btn artifact-export">تنزيل HTML</button></footer>`;
 root.append(panel);let pane='preview',selected=null,file='index.html',lastHtml=null,focusReturn=null;
 const baselines=new Map(workspaceRows('projects').map(p=>[p.id,projectFiles(p)]));
 const select=panel.querySelector('select'),frame=panel.querySelector('iframe'),code=panel.querySelector('pre'),diffs=panel.querySelector('.artifact-diffs');
 const remote=mountProjectStatus(panel.querySelector('.artifact-remote'));
 function render(){
  const rows=workspaceRows('projects'),chat=getRow('conversations',state.ui.conversationId),desired=selected||chat?.project_id||state.ui.projectId;
  const project=rows.find(p=>p.id===desired);selected=project?.id||null;panel.dataset.projectId=selected||'';
  select.innerHTML='<option value="">اختر مشروعاً</option>'+rows.map(p=>`<option value="${esc(p.id)}" ${p.id===selected?'selected':''}>${esc(displayCode(p.name))}</option>`).join('');
  const files=project?projectFiles(project):{};if(project&&!baselines.has(project.id))baselines.set(project.id,{});
  const changes=changedFiles(baselines.get(selected)||{},files),byName=new Map(changes.map(c=>[c.name,c]));
  const list=panel.querySelector('.artifact-files');list.replaceChildren();
  for(const name of [...new Set([...Object.keys(files),...changes.map(c=>c.name)])].sort()){
   const row=document.createElement('button');row.type='button';row.className='artifact-file';row.setAttribute('aria-pressed',String(file===name&&pane==='code'));
   const label=document.createElement('span');label.textContent=name;const delta=byName.get(name),stats=document.createElement('small');stats.textContent=delta?`+${delta.added} −${delta.removed}`:'—';stats.className='artifact-line-stats';row.append(label,stats);row.onclick=()=>{file=name;pane=Object.hasOwn(files,name)?'code':'changes';render();};list.append(row);
  }
  panel.querySelector('.artifact-file-count').textContent=`${Object.keys(files).length} files · ${changes.length} changed`;
  panel.querySelector('.artifact-view-changes').disabled=!project;
  const composed=project?composeProjectHtml(project):'',html=displayCode(composed,composed.length);
  panel.querySelector('.artifact-empty').hidden=!!project;frame.hidden=!project||pane!=='preview';code.hidden=!project||pane!=='code';diffs.hidden=!project||pane!=='changes';
  panel.querySelector('.artifact-continue').disabled=!project;panel.querySelector('.artifact-export').disabled=!project;
  if(html!==lastHtml){lastHtml=html;frame.srcdoc=html;}
  if(!Object.hasOwn(files,file))file=Object.keys(files)[0]||'index.html';code.textContent=files[file]||'';code.setAttribute('aria-label','File viewer · '+file);
  diffs.replaceChildren();if(!changes.length)diffs.textContent='لا توجد تغييرات محلية منذ النسخة الأولى بهذه الدردشة.';
  for(const change of changes){const detail=document.createElement('details'),summary=document.createElement('summary');summary.textContent=`${change.name} · +${change.added} −${change.removed}`;detail.append(summary);for(const [title,value]of [['Before · محذوف',change.before],['After · مضاف',change.after]]){const heading=document.createElement('small'),pre=document.createElement('pre');heading.textContent=title;pre.textContent=value;detail.append(heading,pre);}diffs.append(detail);}
  panel.querySelectorAll('[data-artifact]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.artifact===pane)));
 }
 const show=e=>{if(e.detail==='chat'){close();return;}focusReturn=document.activeElement;pane=['code','changes'].includes(e.detail)?e.detail:'preview';selected=getRow('conversations',state.ui.conversationId)?.project_id||state.ui.projectId||selected;panel.hidden=false;render();panel.querySelector('.artifact-close').focus();};
 const close=()=>{panel.hidden=true;remote.clear();(focusReturn?.isConnected?focusReturn:document.querySelector('.workspace-panel-toggle'))?.focus();};
 panel.querySelector('.artifact-close').onclick=close;select.onchange=()=>{selected=select.value;remote.clear();render();};
 panel.querySelectorAll('[data-artifact]').forEach(b=>b.onclick=()=>{pane=b.dataset.artifact;render();});panel.querySelector('.artifact-view-changes').onclick=()=>{pane='changes';render();};
 panel.querySelector('.artifact-refresh-status').onclick=()=>void remote.refresh();
 panel.querySelectorAll('[data-connect]').forEach(b=>b.onclick=()=>{const provider=b.dataset.connect;close();if(provider==='cloudflare'){const epoch=sessionEpoch,workspace=activeWorkspaceId();void import('./cloudflare-ui.js').then(m=>{if(epoch===sessionEpoch&&workspace===activeWorkspaceId()&&panel.isConnected)m.openCloudflare();});}else window.dispatchEvent(new CustomEvent('studio:oauth',{detail:{provider,conversationId:state.ui.conversationId}}));});
 panel.querySelector('.artifact-export').onclick=()=>{const p=workspaceRows('projects').find(p=>p.id===selected);if(p){const html=composeProjectHtml(p);downloadText('index.html',displayCode(html,html.length),'text/html');}};
 panel.querySelector('.artifact-continue').onclick=()=>{
  const project=workspaceRows('projects').find(p=>p.id===selected);if(!project)return;
  let chat=workspaceRows('conversations').find(c=>c.project_id===project.id);
  if(!chat)chat=createConversation({mode:'chat',projectId:project.id,title:project.name});
  setUI({conversationId:chat.id,projectId:project.id});continueProject();if(innerWidth<760)close();
 };
 const key=e=>{if(e.key==='Escape'&&!panel.hidden)close();};window.addEventListener('studio:workspace-panel',show);window.addEventListener('keydown',key);
 const invalidate=()=>{selected=null;lastHtml=null;baselines.clear();remote.clear();frame.srcdoc='';code.textContent='';diffs.replaceChildren();panel.querySelector('.artifact-files').replaceChildren();select.replaceChildren();panel.hidden=true;};
 let chatId=state.ui.conversationId;
 const off=[on('ui',()=>{if(chatId!==state.ui.conversationId){chatId=state.ui.conversationId;selected=null;remote.clear();if(!panel.hidden)render();}}),on('projects',()=>{if(!panel.hidden)render();}),on('settings',()=>remote.clear()),on('build-status',()=>{if(!panel.hidden)render();}),on('workspace',invalidate),on('session',invalidate)];
 return ()=>{off.forEach(fn=>fn());remote.cleanup();baselines.clear();window.removeEventListener('studio:workspace-panel',show);window.removeEventListener('keydown',key);frame.srcdoc='';panel.remove();};
}
