import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import './connector-ui.css';
import './workspace-polish.css';
import './studio-design-system.css';
import { WorkspaceHeader } from './workspace-header';
import { SidebarDrawer } from './sidebar-drawer';

type Provider = 'supabase' | 'github';
type Selection = {name:string;selected_org_id?:string;selected_project_ref?:string;project_url?:string;anon_key?:string;repository?:string;default_branch?:string};
type ConnectorStatus = {configured:boolean;connected:boolean;selected:Selection|null};
type Context = {signedIn:boolean;email:string;displayName?:string;publicMode:boolean;epoch:number;conversationId:string|null;workspaceId?:string};
type Org={id:string;name:string;slug?:string};
type Project={ref:string;name:string;organization_id:string};
type Repo={id:number;name:string;private:boolean;default_branch:string};
type Reply={url?:string;configured?:boolean;connected?:boolean;selected?:Selection;organizations?:Org[];projects?:Project[];repositories?:Repo[];nextPage?:number|null};
declare global {interface Window {AbuAliOAuth?:{workspaces?:()=>{items:{id:string;name:string}[];activeId:string};createWorkspace?:(name:string)=>string;renameWorkspace?:(id:string,name:string)=>void;switchWorkspace?:(id:string)=>void;context:()=>Context;subscribe:(cb:()=>void)=>()=>void;request:(p:Provider,a:string,b?:unknown)=>Promise<Reply>;link:(p:Provider,s:Selection,scope:string|null,options?:{enabled?:boolean})=>void;unlink:(p:Provider)=>void;logout:()=>Promise<void>;workspace?:()=>{title:string;mode:string;projectId?:string;projects:{id:string;name:string}[]};workspaceAction?:(action:string,value?:string)=>void;history?:()=>{id:string;title:string;created_at:string;updated_at:string}[];subscribeHistory?:(cb:()=>void)=>()=>void;newChat?:()=>void;openChat?:(id:string)=>void;renameChat?:(id:string,title:string)=>void;deleteChat?:(id:string)=>void;connectors?:(options?:{initialType?:string})=>void}}}
const names={supabase:'Supabase',github:'GitHub'};
const messages:Record<string,string>={CONNECTOR_OAUTH_NOT_CONFIGURED:'OAuth is not configured on Cloudflare yet. / الربط يحتاج إعدادات السيرفر.',CONNECTOR_SIGN_IN_REQUIRED:'Connect your account first. / اربط حسابك أولاً.',CONNECTOR_SESSION_EXPIRED:'Your connection expired. Reconnect securely.',CONNECTOR_EXCHANGE_FAILED:'Authorization could not complete. Please try again.',CONNECTOR_RATE_LIMITED:'Please wait a minute before trying again.',CONNECTOR_UNAVAILABLE:'Connection unavailable. Please retry.',CONNECTOR_API_FAILED:'Could not load your resources. Please retry.',SESSION_CHANGED:'Your session changed. Open the connector again.',POPUP_BLOCKED:'Popup blocked. Allow popups and choose Open window again.',PROJECT_PUBLIC_KEY_UNAVAILABLE:'No publishable/anon key is available for that project.',CONNECTOR_SESSION_TOO_LARGE:'This connection cannot fit a secure browser session. Contact the administrator.'};
const friendly=(e:unknown)=>messages[e instanceof Error?e.message:''] || 'Could not complete the connection. / تعذّر الاتصال، حاول مجدداً.';
function Mark({provider}:{provider:Provider}) {return <span className={`oauth-mark ${provider}`} aria-hidden="true">{provider==='supabase'?'ϟ':'⌘'}</span>;}
function App(){
 const [bridgeReady,setBridgeReady]=useState(!!window.AbuAliOAuth);
 const [context,setContext]=useState<Context|null>(window.AbuAliOAuth?.context()||null);
 const [statuses,setStatuses]=useState<Partial<Record<Provider,ConnectorStatus>>>({});
 const [provider,setProvider]=useState<Provider|null>(null);
 const [phase,setPhase]=useState<'launcher'|'selector'>('launcher');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [orgs,setOrgs]=useState<Org[]>([]),[projects,setProjects]=useState<Project[]>([]),[repos,setRepos]=useState<Repo[]>([]);
 const [owner,setOwner]=useState('');
 const [org,setOrg]=useState(''),[project,setProject]=useState(''),[repo,setRepo]=useState(''),[nextPage,setNextPage]=useState<number|null>(null);
 const [mode,setMode]=useState('chat');
 const [navOpen,setNavOpen]=useState(false);
 const [profileMenu,setProfileMenu]=useState(false);
 const enableOnLink=useRef(true),reopenConnectors=useRef(false);
 const popup=useRef<Window|null>(null),scope=useRef<string|null>(null),epoch=useRef(0),generation=useRef(0),dialog=useRef<HTMLDivElement>(null),returnFocus=useRef<HTMLElement|null>(null);
 const bridge=()=>{if(!window.AbuAliOAuth)throw new Error('CONNECTOR_UNAVAILABLE');return window.AbuAliOAuth;};
 const current=(g:number)=>generation.current===g && epoch.current===bridge().context().epoch;
 const close=()=>{generation.current++;popup.current?.close();popup.current=null;setProvider(null);setBusy(false);setError('');returnFocus.current?.focus();};
 const refresh=async()=>{
  const b=window.AbuAliOAuth;if(!b?.context().signedIn){setStatuses({});return;}
  const session=b.context().epoch;
  const entries=await Promise.all((['supabase','github'] as Provider[]).map(async p=>{try{return [p,await b.request(p,'status')] as const;}catch{return [p,{configured:false,connected:false,selected:null}] as const;}}));
  if(session===b.context().epoch)setStatuses(Object.fromEntries(entries) as Partial<Record<Provider,ConnectorStatus>>);
 };
 async function load(p:Provider,page=1){
  const g=generation.current;setBusy(true);setError('');
  try{const result=await bridge().request(p,p==='supabase'?'projects':`repositories?page=${page}`);if(!current(g))return;
   if(p==='supabase'){setOrgs(result.organizations||[]);setProjects(result.projects||[]);setOrg('');setProject('');}
   else {if(page===1){setOwner('');setRepo('');}setRepos(old=>page===1?result.repositories||[]:[...old,...result.repositories||[]]);setNextPage(result.nextPage||null);}
   setPhase('selector');
  }catch(e){if(current(g))setError(friendly(e));}finally{if(current(g))setBusy(false);}
 }
 async function open(p:Provider,conversationId?:string|null,options?:{enabled?:boolean;returnToConnectors?:boolean;phase?:'launcher'|'selector'}){
  setRepos([]);setProjects([]);setOrgs([]);setNextPage(null);
  enableOnLink.current=options?.enabled??true;reopenConnectors.current=!!options?.returnToConnectors;setOwner('');setOrg('');
  generation.current++;epoch.current=bridge().context().epoch;scope.current=conversationId||bridge().context().conversationId;returnFocus.current=document.activeElement as HTMLElement;
  setProvider(p);setError('');setNotice('');setBusy(false);setPhase('launcher');setRepo('');setProject('');
  if(!bridge().context().signedIn){setError('Sign in to Abu Ali Studio first. / سجّل دخولك أولاً.');return;}
  if(options?.phase==='selector'){setPhase('selector');await load(p);}else if(options?.phase!=='launcher'&&statuses[p]?.connected)await load(p);
 }
 async function launch(){
  if(!provider||busy)return;const p=provider,g=generation.current;
  popup.current?.close();popup.current=window.open('about:blank',`abu-ali-${p}-oauth`,'popup,width=520,height=720');
  if(!popup.current){setError(messages.POPUP_BLOCKED);return;}
  setPhase('launcher');setOwner('');setRepo('');setOrg('');setProject('');setBusy(true);setError('');setNotice('Complete authorization in the opened window.');
  try{const result=await bridge().request(p,'authorize',{});if(!current(g)){popup.current?.close();return;}if(!result.url)throw new Error('CONNECTOR_UNAVAILABLE');
   const url=new URL(result.url,location.origin);if(url.origin!==location.origin)throw new Error('CONNECTOR_UNAVAILABLE');popup.current!.location.href=url.href;
  }catch(e){popup.current?.close();if(current(g))setError(friendly(e));}finally{if(current(g))setBusy(false);}
 }
 async function select(){
  if(!provider)return;const p=provider,g=generation.current;setBusy(true);setError('');
  try{const result=await bridge().request(p,'select',p==='supabase'?{org_id:org,project_ref:project}:{repository:repo});if(!current(g))return;if(!result.selected)throw new Error('CONNECTOR_UNAVAILABLE');bridge().link(p,result.selected,scope.current,{enabled:enableOnLink.current});await refresh();close();if(reopenConnectors.current)bridge().connectors?.();}
  catch(e){if(current(g))setError(friendly(e));}finally{if(current(g))setBusy(false);}
 }
 async function disconnect(){if(!provider||!window.confirm(`Disconnect ${names[provider]}? Existing project files and cloud data will not be deleted.`))return;const p=provider,g=generation.current;setBusy(true);
  try{await bridge().request(p,'disconnect',{});if(!current(g))return;bridge().unlink(p);await refresh();setPhase('launcher');setNotice('Disconnected. Your cloud data was not deleted.');}
  catch(e){if(current(g))setError(friendly(e));}finally{if(current(g))setBusy(false);}
 }
 useEffect(()=>{const ready=()=>{setBridgeReady(true);setContext(window.AbuAliOAuth!.context());};window.addEventListener('studio:bridge-ready',ready);return()=>window.removeEventListener('studio:bridge-ready',ready);},[]);
 useEffect(()=>{if(!bridgeReady)return;const b=bridge();void refresh();return b.subscribe(()=>{close();setNavOpen(false);setContext(b.context());setProfileMenu(false);setStatuses({});void refresh();});},[bridgeReady]);
 useEffect(()=>{
  if(!bridgeReady)return;
  const handler=(e:Event)=>{const d=(e as CustomEvent<{provider:Provider;conversationId?:string;enabled?:boolean;returnToConnectors?:boolean;phase?:'launcher'|'selector'}>).detail;if(d&&['supabase','github'].includes(d.provider))void open(d.provider,d.conversationId,d);};
  const updated=()=>{void refresh();};
  window.addEventListener('studio:oauth',handler);window.addEventListener('studio:connector-updated',updated);
  return()=>{window.removeEventListener('studio:oauth',handler);window.removeEventListener('studio:connector-updated',updated);};
 },[bridgeReady,statuses]);
 useEffect(()=>{
  const message=(event:MessageEvent)=>{if(!provider||event.origin!==location.origin||event.source!==popup.current||!['CONNECTOR_OAUTH_SUCCESS','CONNECTOR_OAUTH_ERROR'].includes(event.data?.type)||event.data.provider!==provider)return;popup.current?.close();popup.current=null;if(event.data.type==='CONNECTOR_OAUTH_ERROR'){setBusy(false);setError(friendly(new Error(event.data.error)));return;}setNotice('Account authorized. Choose a resource for this workspace.');void refresh();void load(provider);};
  window.addEventListener('message',message);return()=>window.removeEventListener('message',message);
 },[provider]);
 useEffect(()=>{if(!provider)return;dialog.current?.querySelector<HTMLElement>('button')?.focus();const listener=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();close();}if(event.key==='Tab'){const list=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),a[href]');if(!list?.length)return;const first=list[0],last=list[list.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}};document.addEventListener('keydown',listener);return()=>document.removeEventListener('keydown',listener);},[provider,phase]);
 useEffect(()=>{if(!navOpen)return;const previous=document.activeElement as HTMLElement|null;const drawer=document.querySelector<HTMLElement>('.studio-nav-drawer');drawer?.querySelector<HTMLElement>('button')?.focus();const listener=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setNavOpen(false);}if(e.key==='Tab'){const buttons=drawer?.querySelectorAll<HTMLButtonElement>('button,input,a[href]');if(!buttons?.length)return;const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};document.addEventListener('keydown',listener);return()=>{document.removeEventListener('keydown',listener);previous?.focus();};},[navOpen]);
 useEffect(()=>{const listener=(e:Event)=>setMode((e as CustomEvent<string>).detail);window.addEventListener('studio:mode',listener);return()=>window.removeEventListener('studio:mode',listener);},[]);
 useEffect(()=>{document.body.classList.toggle('guest-session',bridgeReady&&!context?.signedIn);return()=>document.body.classList.remove('guest-session');},[bridgeReady,context?.signedIn]);
 const toolbar=document.getElementById('oauth-toolbar');
 useEffect(()=>{if(toolbar)toolbar.classList.add('oauth-toolbar-ready');},[toolbar]);
 return <>
  <button className="studio-menu-toggle" aria-label="Open navigation" aria-expanded={navOpen} onClick={()=>setNavOpen(!navOpen)}>☰</button>
  {navOpen&&createPortal(<SidebarDrawer mode={mode} onClose={()=>setNavOpen(false)}/>,document.body)}
  <WorkspaceHeader mode={mode}/>
  {bridgeReady&&!context?.signedIn&&<div className="guest-auth-actions" aria-label="Account access"><button className="guest-login" onClick={()=>window.dispatchEvent(new CustomEvent('studio:auth',{detail:{mode:'signin'}}))}>تسجيل الدخول</button><button className="guest-signup" onClick={()=>window.dispatchEvent(new CustomEvent('studio:auth',{detail:{mode:'signup'}}))}>إنشاء حساب</button></div>}
  {provider&&createPortal(<div className="oauth-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><div ref={dialog} className={`oauth-dialog oauth-redesigned ${phase==='launcher'?'light':'dark'} oauth-phase-${phase}`} role="dialog" aria-modal="true" aria-labelledby="oauth-title" aria-describedby="oauth-description">
   <button className="oauth-close" aria-label="Close connector" onClick={close}>×</button>
   <div className="oauth-brands"><span className="oauth-studio-mark" aria-label="Abu Ali Studio"><img src="/abu-ali-mark.svg" alt="شعار أبو علي" width="64" height="64"/></span><span className="oauth-link-line">↔</span><Mark provider={provider}/></div>
   <span className="oauth-eyebrow">أبو علي · اتصال آمن</span>
   <h2 id="oauth-title">{phase==='launcher'?`Log in to ${names[provider]}`:`Connect ${provider==='supabase'?'a project':'a repository'}`}</h2>
   <p id="oauth-description">{phase==='launcher'?'You will be prompted to log in and connect your account':'اختَر الحساب أو المؤسسة، وبعده المستودع أو المشروع. لتبديل هوية الدخول استخدم ربط / تغيير الحساب؛ الموافقة تتم بموقع الخدمة.'}</p>
   {error&&<div className="oauth-banner error" role="alert">{error}<button onClick={()=>phase==='selector'?void load(provider):void launch()}>Try again</button></div>}
   {notice&&<div className="oauth-banner" role="status">{notice}</div>}
   {phase==='launcher'?<><button className="oauth-primary" onClick={()=>void launch()} disabled={busy||!context?.signedIn}>{busy?'Opening…':'Open window ↗'}</button><button className="oauth-text" disabled={busy||!context?.signedIn} onClick={()=>void load(provider)}>Already authorized? Continue</button><p className="oauth-security">Encrypted connection · Tokens never enter the browser app</p></>:
   <><ol className="oauth-steps" aria-label="خطوات الاختيار" dir="rtl"><li className="active"><b>١</b> الحساب</li><li className={(provider==='github'?owner:org)?'active':''}><b>٢</b> {provider==='github'?'المستودع':'المشروع'}</li><li className={(provider==='github'?repo:project)?'active':''}><b>٣</b> تأكيد الاختيار</li></ol><div className="oauth-selection-summary" dir="rtl"><small>الهدف المختار</small><strong dir="auto">{provider==='github'?(repo||'ماكو'):(projects.find(p=>p.ref===project)?.name||'ماكو')}</strong></div>
    {busy?<div className="oauth-skeleton" aria-label="Loading resources" role="status"><i/><i/><i/></div>:provider==='supabase'?<>
     <label className="oauth-field">Organization / المؤسسة<select value={org} onChange={e=>{setOrg(e.target.value);setProject('');}}><option value="">Select organization</option>{orgs.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
     <label className="oauth-field">Project<select disabled={!org} value={project} onChange={e=>setProject(e.target.value)}><option value="">Select project</option>{projects.filter(p=>p.organization_id===org).map(p=><option key={p.ref} value={p.ref}>{p.name}</option>)}</select></label>
     {!orgs.length&&<p>No organizations available. Check the account permissions.</p>}
    </>:<><label className="oauth-field">Account / Organization — الحساب أو المؤسسة<select aria-label="GitHub account or organization" value={owner} onChange={e=>{setOwner(e.target.value);setRepo('');}}><option value="">Select account / organization</option>{[...new Set(repos.map(r=>r.name.split('/')[0]))].map(name=><option key={name} value={name}>{name}</option>)}</select></label><label className="oauth-field">Repository<select disabled={!owner} value={repo} onChange={e=>setRepo(e.target.value)}><option value="">Select repository</option>{repos.filter(r=>r.name.split('/')[0]===owner).map(r=><option key={r.id} value={r.name}>{r.private?'🔒 ':''}{r.name}</option>)}</select></label>{nextPage&&<button className="oauth-text" onClick={()=>void load(provider,nextPage)}>Load more repositories</button>}{!repos.length&&<p>No repositories available. Check the authorized account.</p>}</>}
    <button className="oauth-primary" disabled={busy||(provider==='supabase'?!org||!project:!owner||!repo)} onClick={()=>void select()}>{busy?'Connecting…':provider==='supabase'?'Connect Project · حفظ المشروع':'Connect Repository · حفظ المستودع'}</button>
    <p className="oauth-scope-note" dir="rtl">لهذه المحادثة فقط · اختيار الهدف لا يسمح بالكتابة أو النشر.</p><div className="oauth-management"><button disabled={busy} onClick={()=>void launch()}>ربط / تغيير الحساب ↗</button><button disabled={busy} onClick={()=>void load(provider)}>Refresh / Switch {provider==='supabase'?'Project':'Repository'}</button><button disabled={busy} onClick={()=>void disconnect()}>Disconnect</button><button disabled={busy} onClick={()=>{const type=provider;close();bridge().connectors?.({initialType:type});}}>ربط محلي متقدم…</button></div>
   </>}
  </div></div>,document.body)}
 </>;
}
let mounted=false;
function mount(){if(mounted)return;const header=document.querySelector('.top-actions');if(!header)return;mounted=true;document.body.classList.add('has-oauth');const root=document.createElement('div');root.id='oauth-toolbar';header.prepend(root);createRoot(root).render(<App/>);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
