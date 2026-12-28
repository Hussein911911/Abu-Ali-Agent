import {freshChatWorkspace,openChatWorkspace,chatHistory} from './store.js';
import {openWorkspaceRules} from './workspace-rules.js';
/** Narrow bridge between the existing workspace and the React OAuth surfaces. */
import { state, sessionEpoch, activeWorkspaceId, workspaceRows, workspaceList, createWorkspace, renameWorkspace, switchWorkspace, on, emit, createConversation, setUI, getRow, patchRow, deleteConversation } from './store.js';
import { ensureFreshToken, signOut } from './supabase.js';
import { saveProfile, getProfiles, selectConnectorProfile, setConnectorEnabled, deleteProfile } from './connectors.js';
import { toast } from './ui.js';
import { openConnectorsDrawer } from './connectors-ui.js';
import { runtime } from './security.js';

function accountIdentity(){const user=state.session?.user;const name=user?.user_metadata?.full_name||user?.user_metadata?.name;return (typeof name==='string'&&name.trim()?name.trim():user?.email||'').slice(0,160);}

window.AbuAliOAuth = Object.freeze({
  context: () => ({ signedIn: !!state.session?.user?.id, email: state.session?.user?.email || '', displayName: accountIdentity(), publicMode: runtime.publicMode, epoch: sessionEpoch, workspaceId:activeWorkspaceId(), conversationId: state.ui.conversationId }),
  subscribe: callback => {const offs=[on('session',callback),on('workspace',callback)];return()=>offs.forEach(off=>off());},
  async request(provider, action, body) {
    if (!['supabase','github'].includes(provider) || !['authorize','status','projects','repositories','select','disconnect'].includes(action.split('?')[0])) throw new Error('CONNECTOR_ROUTE_DENIED');
    const epoch = sessionEpoch,workspace=activeWorkspaceId();
    const session = await ensureFreshToken();
    if(epoch!==sessionEpoch||workspace!==activeWorkspaceId())throw new Error('SESSION_CHANGED');
    const response = await fetch(`/api/connectors/${provider}/${action}${action.includes('?')?'&':'?'}workspaceId=${encodeURIComponent(workspace)}`, { method: body === undefined ? 'GET' : 'POST', credentials:'same-origin', cache:'no-store', headers:{Authorization:`Bearer ${session.access_token}`,...(body === undefined ? {} : {'Content-Type':'application/json'})}, body: body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(20000) });
    const data = await response.json().catch(()=>({error:'CONNECTOR_UNAVAILABLE'}));
    if (epoch !== sessionEpoch||workspace!==activeWorkspaceId()) throw new Error('SESSION_CHANGED');
    if (!response.ok) throw new Error(typeof data.error==='string' ? data.error : 'CONNECTOR_UNAVAILABLE');
    return data;
  },
  link(provider, selected, scope, {notify=true,enabled=true}={}) {
    if(scope&&!getRow('conversations',scope))throw new Error('WORKSPACE_CHANGED');
    let conversationId = scope || state.ui.conversationId;
    if (!conversationId) {
      const conversation = createConversation({mode:state.ui.tab==='builder'?'build':'chat',projectId:state.ui.projectId,title:'Connected workspace'});
      conversationId=conversation.id; setUI({conversationId});
    }
    if(!enabled)setConnectorEnabled(conversationId,provider,false);
    const target = provider==='github' ? selected.repository : selected.selected_project_ref;
    const existing = getProfiles(provider).find(p=>p.config.oauth && (provider==='github'?p.config.repo:p.config.projectRef)===target);
    const result=saveProfile({id:existing?.id,type:provider,name:selected.name,config:provider==='github'?{repo:selected.repository,branch:selected.default_branch||'',authMode:'oauth',oauth:true}:{url:selected.project_url,projectRef:selected.selected_project_ref,orgId:selected.selected_org_id,projectStatus:selected.status||'UNKNOWN',oauth:true},secrets:provider==='supabase'?{anonKey:selected.anon_key}:{},bindTo:enabled?conversationId:null});
    if (!result.ok) throw new Error(result.error);
    selectConnectorProfile(conversationId,result.profile.id,{enabled});
    emit('oauth-connectors');
    window.dispatchEvent(new CustomEvent('studio:connector-updated'));
    if(notify)toast('تم ربط مساحة العمل ✓','success');
    return result.profile;
  },
  unlink(provider) {
    for (const profile of getProfiles(provider).filter(p=>p.config.oauth)) deleteProfile(profile.id);
    emit('oauth-connectors');
    window.dispatchEvent(new CustomEvent('studio:connector-updated'));
  },
  workspaces:()=>({items:workspaceList(),activeId:activeWorkspaceId()}),
  createWorkspace,renameWorkspace,switchWorkspace,
  workspace() {const p=getRow('projects',state.ui.projectId)||[...workspaceRows('projects')].sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)))[0];const c=getRow('conversations',state.ui.conversationId);return {title:state.ui.tab==='builder'?(p?.name||'New project'):(c?.title||'New chat'),mode:state.ui.tab,projectId:p?.id,projects:workspaceRows('projects').map(p=>({id:p.id,name:p.name}))};},
  workspaceAction(action,value) {
    if(action==='rules'){openWorkspaceRules();return;}
    if(action==='panel'){if(state.ui.tab==='settings')window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));window.dispatchEvent(new CustomEvent('studio:workspace-panel',{detail:value||'preview'}));return;}
    const selectors={export:'.download-btn',delete:'.delete-project-btn',rename:'.rename-project-btn',new:'.new-project-btn',push:'.push-btn',external:'.open-btn',publish:'.pages-slot > :first-child',live:'.pages-slot a',repo:'.repo-chip-slot a'};
    if(action==='switch'){const select=document.querySelector('#view .project-select');if(select&&[...select.options].some(o=>o.value===value)){select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));}return;}
    if(Object.hasOwn(selectors,action))document.querySelector('#view '+selectors[action])?.click();
  },
  history: () => chatHistory(),
  subscribeHistory(callback) {const offs=['conversations','projects','session','ui','settings'].map(event=>on(event,callback));return()=>offs.forEach(off=>off());},
  newChat() {freshChatWorkspace();},
  openChat(id) {const c=chatHistory().find(c=>c.id===id);const migrating=c&&c.workspace_id!==c.id;if(openChatWorkspace(id)&&migrating)toast('أبو علي: عزلت المحادثة بمساحة خاصة. اختر ربطها من جديد، ويمكنك نسخ القواعد من المساحة السابقة.','info',6500);},
  renameChat(id,title) {const row=chatHistory().find(c=>c.id===id);if(row&&title.trim())patchRow('conversations',id,{title:title.trim().slice(0,200)});},
  deleteChat(id) {const row=chatHistory().find(c=>c.id===id);if(!row)return;const selected=state.ui.conversationId===id;deleteConversation(id);if(selected)freshChatWorkspace();},
  connectors({initialType}={}) {let id=state.ui.conversationId;if(!id){id=createConversation({title:'New chat'}).id;setUI({conversationId:id});window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));}openConnectorsDrawer({conversationId:id,conversationTitle:getRow('conversations',id)?.title,initialType});},
  async logout() { await signOut(); },
});
window.dispatchEvent(new CustomEvent('studio:bridge-ready'));
