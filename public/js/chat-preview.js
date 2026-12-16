import {state,on,getRow,workspaceRows,setUI,createConversation} from './store.js';
import {composeProjectHtml} from './codeextract.js';
import {esc,downloadText} from './util.js';

/** One workspace-scoped artifact surface. Generated HTML never shares app origin. */
export function mountChatPreview(root,{continueProject}){
 const panel=document.createElement('aside');panel.className='chat-artifact-panel';panel.hidden=true;panel.setAttribute('aria-label','Project preview');
 panel.innerHTML='<header><strong>Artifacts · المشاريع</strong><button class="icon-btn artifact-close" aria-label="Close preview">×</button></header><label>المشروع<select class="inp artifact-project" aria-label="Continue project"></select></label><div class="artifact-actions"><button class="btn artifact-continue">متابعة بالدردشة</button><button class="btn artifact-export">تنزيل HTML</button></div><div class="artifact-tabs"><button class="btn" data-artifact="preview">Preview</button><button class="btn" data-artifact="code">Code</button></div><p class="artifact-empty">ابدأ بوصف ما تريد بناءه بالدردشة، أو اختر مشروعاً سابقاً.</p><iframe title="Project preview" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><pre class="artifact-source" tabindex="0" hidden></pre>';
 root.append(panel);let pane='preview',selected=null,lastHtml=null;
 const select=panel.querySelector('select'),frame=panel.querySelector('iframe'),code=panel.querySelector('pre');
 function render(){
  const rows=workspaceRows('projects');const chat=getRow('conversations',state.ui.conversationId);
  const desired=selected||chat?.project_id||state.ui.projectId;
  const project=rows.find(p=>p.id===desired);selected=project?.id||null;panel.dataset.projectId=selected||'';
  select.innerHTML='<option value="">اختر مشروعاً</option>'+rows.map(p=>`<option value="${esc(p.id)}" ${p.id===selected?'selected':''}>${esc(p.name)}</option>`).join('');
  const html=project?composeProjectHtml(project):'';
  panel.querySelector('.artifact-empty').hidden=!!project;frame.hidden=!project||pane!=='preview';code.hidden=!project||pane!=='code';
  panel.querySelector('.artifact-continue').disabled=!project;panel.querySelector('.artifact-export').disabled=!project;
  if(html!==lastHtml){lastHtml=html;frame.srcdoc=html;code.textContent=html;}
  panel.querySelectorAll('[data-artifact]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.artifact===pane)));
 }
 const show=e=>{if(e.detail==='chat'){panel.hidden=true;return;}pane=e.detail==='code'?'code':'preview';selected=getRow('conversations',state.ui.conversationId)?.project_id||state.ui.projectId||selected;panel.hidden=false;render();};
 const close=()=>{panel.hidden=true;document.querySelector('.workspace-panel-toggle')?.focus();};
 panel.querySelector('.artifact-close').onclick=close;
 select.onchange=()=>{selected=select.value;render();};
 panel.querySelectorAll('[data-artifact]').forEach(b=>b.onclick=()=>{pane=b.dataset.artifact;render();});
 panel.querySelector('.artifact-export').onclick=()=>{const p=workspaceRows('projects').find(p=>p.id===selected);if(p)downloadText(p.name+'.html',composeProjectHtml(p),'text/html');};
 panel.querySelector('.artifact-continue').onclick=()=>{
  const project=workspaceRows('projects').find(p=>p.id===selected);if(!project)return;
  let chat=workspaceRows('conversations').find(c=>c.project_id===project.id);
  if(!chat)chat=createConversation({mode:'chat',projectId:project.id,title:project.name});
  setUI({conversationId:chat.id,projectId:project.id});continueProject();if(innerWidth<760)close();
 };
 const key=e=>{if(e.key==='Escape'&&!panel.hidden)close();};
 window.addEventListener('studio:workspace-panel',show);window.addEventListener('keydown',key);
 let chatId=state.ui.conversationId;
 const off=[on('ui',()=>{if(chatId!==state.ui.conversationId){chatId=state.ui.conversationId;selected=null;if(!panel.hidden)render();}}),on('projects',()=>{if(!panel.hidden)render();}),on('build-status',()=>{if(!panel.hidden)render();}),on('workspace',()=>{selected=null;frame.srcdoc='';panel.hidden=true;})];
 return ()=>{off.forEach(fn=>fn());window.removeEventListener('studio:workspace-panel',show);window.removeEventListener('keydown',key);frame.srcdoc='';panel.remove();};
}
