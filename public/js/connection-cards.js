import { esc } from './util.js';
/** Read server session metadata only; never render management credentials. */
export function mountConnectionCards(root) {
  let active=true,version=0;
  async function render(){
    const current=++version,b=window.AbuAliOAuth;
    if(!b?.context().signedIn){root.innerHTML='<p class="card-note">Sign in to manage secure connections · سجّل دخولك لإدارة الربط</p>';return;}
    const statuses=await Promise.all(['supabase','github'].map(async provider=>{try{return [provider,await b.request(provider,'status')];}catch{return [provider,{connected:false}];}}));
    if(!active||current!==version)return;
    root.innerHTML=statuses.map(([p,s])=>`<article class="card connection-card"><div class="connection-heading"><h2>${p==='supabase'?'ϟ Supabase':'⌘ GitHub'}</h2><span class="connection-badge ${s.connected?'online':''}">${s.connected?'Connected':'Not connected'}</span></div><p>${s.selected?esc(s.selected.name):'Choose a workspace · اختار مساحة العمل'}</p>${s.selected?`<div class="resource-badges"><span>${esc(s.selected.selected_org_id||s.selected.repository||'')}</span>${s.selected.selected_project_ref?`<span>${esc(s.selected.selected_project_ref)}</span>`:''}</div>`:''}<div class="settings-actions"><button class="btn btn-gold" data-connect="${p}">${s.connected?'Switch':'Connect'}</button>${s.connected?`<button class="btn btn-ghost" data-disconnect="${p}">Disconnect</button>`:''}</div><div class="connection-error" role="alert"></div></article>`).join('');
    root.querySelectorAll('[data-connect]').forEach(button=>button.onclick=()=>window.dispatchEvent(new CustomEvent('studio:oauth',{detail:{provider:button.dataset.connect}})));
    root.querySelectorAll('[data-disconnect]').forEach(button=>button.onclick=async()=>{
      if(!confirm('Disconnect this provider? Your cloud data will not be deleted.'))return;
      button.disabled=true;
      try{await b.request(button.dataset.disconnect,'disconnect',{});if(!active)return;b.unlink(button.dataset.disconnect);await render();}
      catch{if(active){button.closest('article').querySelector('.connection-error').textContent='Could not disconnect. Try again. / تعذّر فصل الربط';button.disabled=false;}}
    });
  }
  const update=()=>void render();window.addEventListener('studio:connector-updated',update);const off=window.AbuAliOAuth?.subscribe(update);update();
  return()=>{active=false;version++;off?.();window.removeEventListener('studio:connector-updated',update);};
}
