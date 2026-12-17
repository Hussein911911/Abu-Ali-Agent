import {taskHandle,taskStep} from './task-state.js';
import { state, patchRow, workspaceRows, activeWorkspaceId } from './store.js';
import { activeProfiles, runConnectorAction } from './connectors.js';
import { ensureFreshToken } from './supabase.js';
import { b64ToText } from './util.js';
import { confirmModal } from './ui.js';

const encodePath=path=>path.split('/').map(encodeURIComponent).join('/');
async function gh(path,{method='GET',signal}={}) {
 if(method!=='GET')throw new Error('Use the confirmed branch + PR connector workflow.');
 const session=await ensureFreshToken();
 const response=await fetch('/api/connectors/github/request?workspaceId='+encodeURIComponent(activeWorkspaceId()),{method:'POST',credentials:'same-origin',signal,headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({path,method:'GET'})});
 const result=await response.json();
 if(!response.ok){const error=new Error(result.error||'Reconnect GitHub and select this repository.');error.status=response.status;throw error;}
 return result;
}
export async function testGitHub(){return gh('/user');}
function boundProfile(project){
 const conversation=workspaceRows('conversations').find(c=>c.id===state.ui.conversationId&&(!project||c.project_id===project.id))||workspaceRows('conversations').find(c=>project&&c.project_id===project.id&&c.mode==='build');
 const profiles=activeProfiles(conversation?.id).filter(p=>p.type==='github'&&p.config.oauth&&(!project?.github_repo||p.config.repo===project.github_repo));
 if(profiles.length!==1)throw new Error('اربط مستودع GitHub واحداً بمحادثة هذا المشروع عبر OAuth أولاً.');
 return profiles[0];
}
export async function ensureRepo(project){const profile=boundProfile(project);return gh('/repos/'+profile.config.repo);}
export async function pushProject(project,{onStatus}={}){
 const profile=boundProfile(project);const conversation=workspaceRows('conversations').find(c=>c.id===state.ui.conversationId&&c.project_id===project.id);const task=taskHandle(conversation?.id,'workflow');onStatus?.('أبو علي يزامن مع GitHub… بانتظار تأكيد الفرع وطلب الدمج.');
 const result=await runConnectorAction({profile,action:'push',params:{repo:profile.config.repo,title:'Update '+project.name},project,confirm:details=>{taskStep(task,'pr','waiting');return confirmModal(details.description,{title:'Confirm GitHub branch + PR',confirmLabel:'Confirm changes'});}});
 if(!result.ok){taskStep(task,'pr',result.cancelled?'cancelled':'unknown');throw new Error(result.message||'Operation cancelled safely.');}
 taskStep(task,'pr','opened');
 patchRow('projects',project.id,{github_repo:profile.config.repo});
 return {repo:{full_name:profile.config.repo},url:result.data.url,branch:result.data.branch};
}
export async function enablePages(){throw new Error('ادمج PR بعد المراجعة، ثم فعّل GitHub Pages من إعدادات المستودع. النشر المباشر القديم مقفل للحماية.');}

/** Read a file (or list a directory) from a repo. repo = "owner/name". */
export async function readRepoFile({ repo, path, ref, signal } = {}) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name) throw new Error('Invalid repo — expected "owner/name".');
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const j = await gh(`/repos/${owner}/${name}/contents/${encodePath(path || '')}${q}`, { signal });
  if (Array.isArray(j)) {
    return { type: 'dir', path: path || '', entries: j.map((e) => ({ name: e.name, path: e.path, type: e.type, size: e.size })) };
  }
  const content = j.encoding === 'base64' ? b64ToText(String(j.content || '').replace(/\n/g, '')) : (j.content || '');
  return { type: 'file', path: j.path, content, sha: j.sha, size: j.size };
}

/** Recursively list a repo's tree (project structure). */
export async function listRepoTree({ repo, ref = 'HEAD', signal } = {}) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name) throw new Error('Invalid repo — expected "owner/name".');
  const j = await gh(`/repos/${owner}/${name}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { signal });
  return (j.tree || []).map((e) => ({ path: e.path, type: e.type === 'tree' ? 'dir' : 'file', size: e.size }));
}
