import {runtime} from './security.js';
import {activeWorkspaceId,getRow} from './store.js';
import {cloudflareRequest} from './cloudflare-ui.js';
import {getProfiles,saveProfile,selectConnectorProfile,setConnectorEnabled} from './connectors.js';

// Fixed adapters: remote data provides metadata, never URLs/routes to execute.
// Callers fence epoch/workspace/chat + request generation before each effect.
export const remoteTargetTypes=['github','supabase','cloudflare'];
export async function listConnectorTargets(type,{page=1,valid=()=>true}={}){
 if(!valid())throw new Error('WORKSPACE_CHANGED');
 if(!remoteTargetTypes.includes(type))return {rows:getProfiles(type).map(p=>({id:p.id,label:p.name,profileId:p.id})),nextPage:null};
 const saved=getProfiles(type).filter(p=>!p.config.oauth&&!p.config.serverSide).map(p=>({id:p.id,label:p.name,profileId:p.id,meta:'ربط يدوي محفوظ'}));
 if(!runtime.publicMode&&type!=='cloudflare')return {rows:saved,nextPage:null};
 const request=(action)=>type==='cloudflare'?cloudflareRequest(action):window.AbuAliOAuth.request(type,action);
 const status=await request('status');if(!valid())throw new Error('WORKSPACE_CHANGED');
 if(!status.connected||status.accountRequired)return {rows:saved,setup:true,nextPage:null};
 const data=await request(type==='github'?`repositories?page=${page}`:type==='supabase'?'projects':`resources?page=${page}`);
 if(!valid())throw new Error('WORKSPACE_CHANGED');
 if(type==='github')return {rows:[...saved,...(data.repositories||[]).map(r=>({id:String(r.id),label:r.name,repository:r.name,account:r.name.split('/')[0],accountLabel:r.name.split('/')[0],meta:r.private?'خاص':'عام'}))],nextPage:data.nextPage||null};
 if(type==='supabase')return {rows:[...saved,...(data.projects||[]).map(p=>({id:p.ref,label:p.name,projectRef:p.ref,orgId:p.organization_id,account:p.organization_id,accountLabel:(data.organizations||[]).find(o=>o.id===p.organization_id)?.name||p.organization_id,meta:(data.organizations||[]).find(o=>o.id===p.organization_id)?.name||'مشروع'}))],nextPage:null};
 return {rows:(data.resources||[]).map(r=>({id:r.kind+':'+r.name,label:r.name,kind:r.kind,meta:r.kind==='pages'?'Pages':'Worker'})),nextPage:data.resources?.length?page+1:null,partial:!!data.resourceErrors?.length};
}
export async function chooseConnectorTarget(type,row,{conversationId,enabled,valid=()=>true}){
 if(!valid()||!getRow('conversations',conversationId))throw new Error('WORKSPACE_CHANGED');
 if(!enabled&&!setConnectorEnabled(conversationId,type,false))throw new Error('WORKSPACE_CHANGED');
 let profile;
 if(row.profileId)profile=getProfiles(type).find(p=>p.id===row.profileId);
 else if(type==='cloudflare'){
  const result=await cloudflareRequest('select',{kind:row.kind,name:row.label});if(!valid())throw new Error('WORKSPACE_CHANGED');
  const verified=await cloudflareRequest('status');if(!valid())throw new Error('WORKSPACE_CHANGED');
  if(verified.workspaceId!==activeWorkspaceId()||verified.selected?.kind!==row.kind||verified.selected?.name!==row.label||!result.selected||result.selected.kind!==row.kind||result.selected.name!==row.label||result.selected.revision&&verified.selected.revision!==result.selected.revision)throw new Error('BINDING_NOT_PERSISTED');
  const old=getProfiles(type).find(p=>p.config.serverSide&&p.config.kind===row.kind&&p.config.project===row.label);
  const saved=saveProfile({id:old?.id,type,name:'Cloudflare · '+row.label,config:{serverSide:true,kind:row.kind,project:row.label},secrets:{}});
  if(!saved.ok)throw new Error('TARGET_SAVE_FAILED');profile=saved.profile;
 }else{
  const result=await window.AbuAliOAuth.request(type,'select',type==='github'?{repository:row.repository}:{org_id:row.orgId,project_ref:row.projectRef});
  if(!valid())throw new Error('WORKSPACE_CHANGED');
  const selected=result.selected;
  if(!selected||(type==='github'?selected.repository!==row.repository:selected.selected_project_ref!==row.projectRef||selected.selected_org_id!==row.orgId))throw new Error('BINDING_NOT_PERSISTED');
  // Existing bridge projects only allowed target metadata and the public anon key.
  // OAuth and Cloudflare credentials remain entirely server-side.
  profile=window.AbuAliOAuth.link(type,selected,conversationId,{notify:false,enabled});
 }
 if(!valid()||!profile||!selectConnectorProfile(conversationId,profile.id,{enabled}))throw new Error('TARGET_SAVE_FAILED');
 return profile;
}
