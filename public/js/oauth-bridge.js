/** Narrow bridge between the existing workspace and the React OAuth surfaces. */
import { state, sessionEpoch, on, emit, createConversation, setUI } from './store.js';
import { ensureFreshToken, signOut } from './supabase.js';
import { saveProfile, getProfiles, setBinding, deleteProfile } from './connectors.js';
import { toast } from './ui.js';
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
  async logout() { await signOut(); },
});
window.dispatchEvent(new CustomEvent('studio:bridge-ready'));
