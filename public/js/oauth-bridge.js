/** Narrow bridge between the existing workspace and the React OAuth surfaces. */
import { state, sessionEpoch, on, emit, createConversation, setUI, getRow, patchRow, deleteConversation } from './store.js';
import { ensureFreshToken, signOut } from './supabase.js';
import { saveProfile, getProfiles, setBinding, deleteProfile } from './connectors.js';
import { toast } from './ui.js';
import { openConnectorsDrawer } from './connectors-ui.js';
import { runtime } from './security.js';

window.AbuAliOAuth = Object.freeze({
  context: () => ({ signedIn: !!state.session?.user?.id, email: state.session?.user?.email || '', publicMode: runtime.publicMode, epoch: sessionEpoch, conversationId: state.ui.conversationId }),
  subscribe: callback => on('session', callback),
  async request(provider, action, body) {
    if (!['supabase','github'].includes(provider) || !['authorize','status','projects','repositories','select','disconnect'].includes(action.split('?')[0])) throw new Error('CONNECTOR_ROUTE_DENIED');
    const epoch = sessionEpoch;
    const session = await ensureFreshToken();
    const response = await fetch(`/api/connectors/${provider}/${action}`, { method: body === undefined ? 'GET' : 'POST', credentials:'same-origin', cache:'no-store', headers:{Authorization:`Bearer ${session.access_token}`,...(body === undefined ? {} : {'Content-Type':'application/json'})}, body: body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(20000) });
    const data = await response.json().catch(()=>({error:'CONNECTOR_UNAVAILABLE'}));
    if (epoch !== sessionEpoch) throw new Error('SESSION_CHANGED');
    if (!response.ok) throw new Error(typeof data.error==='string' ? data.error : 'CONNECTOR_UNAVAILABLE');
    return data;
  },
  link(provider, selected, scope) {
    let conversationId = scope || state.ui.conversationId;
    if (!conversationId) {
      const conversation = createConversation({mode:state.ui.tab==='builder'?'build':'chat',projectId:state.ui.projectId,title:'Connected workspace'});
      conversationId=conversation.id; setUI({conversationId});
    }
    const target = provider==='github' ? selected.repository : selected.selected_project_ref;
    const existing = getProfiles(provider).find(p=>p.config.oauth && (provider==='github'?p.config.repo:p.config.projectRef)===target);
    const result=saveProfile({id:existing?.id,type:provider,name:selected.name,config:provider==='github'?{repo:selected.repository,authMode:'oauth',oauth:true}:{url:selected.project_url,projectRef:selected.selected_project_ref,orgId:selected.selected_org_id,oauth:true},secrets:provider==='supabase'?{anonKey:selected.anon_key}:{},bindTo:conversationId});
    if (!result.ok) throw new Error(result.error);
    setBinding(conversationId,result.profile.id,true);
    emit('oauth-connectors');
    window.dispatchEvent(new CustomEvent('studio:connector-updated'));
    toast('تم ربط مساحة العمل ✓','success');
  },
  unlink(provider) {
    for (const profile of getProfiles(provider).filter(p=>p.config.oauth)) deleteProfile(profile.id);
    emit('oauth-connectors');
    window.dispatchEvent(new CustomEvent('studio:connector-updated'));
  },
  history: () => state.conversations.filter(c=>c.mode==='chat').map(c=>({id:c.id,title:c.title,updated_at:c.updated_at,created_at:c.created_at})),
  subscribeHistory(callback) {const offs=['conversations','session','ui'].map(event=>on(event,callback));return()=>offs.forEach(off=>off());},
  newChat() {setUI({conversationId:null});window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));},
  openChat(id) {const row=getRow('conversations',id);if(!row||row.mode!=='chat')return;setUI({conversationId:id});window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));},
  renameChat(id,title) {const row=getRow('conversations',id);if(row?.mode==='chat'&&title.trim())patchRow('conversations',id,{title:title.trim().slice(0,200)});},
  deleteChat(id) {const row=getRow('conversations',id);if(!row||row.mode!=='chat')return;const selected=state.ui.conversationId===id;deleteConversation(id);if(selected){setUI({conversationId:null});window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));}},
  connectors() {let id=state.ui.conversationId;if(!id){id=createConversation({title:'Connected workspace'}).id;setUI({conversationId:id});}openConnectorsDrawer({conversationId:id,conversationTitle:getRow('conversations',id)?.title});},
  async logout() { await signOut(); },
});
window.dispatchEvent(new CustomEvent('studio:bridge-ready'));
