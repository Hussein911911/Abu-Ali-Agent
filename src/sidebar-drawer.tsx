import React, {useEffect,useState} from 'react';
import {WorkspaceSelector} from './workspace-selector';
import {UiIcon} from './ui-icon';
type Chat={id:string;title:string;created_at:string;updated_at:string};
export function SidebarDrawer({mode,onClose}:{mode:string;onClose:()=>void}){
 const bridge=window.AbuAliOAuth;
 const [chats,setChats]=useState<Chat[]>(bridge?.history?.()||[]);
 const [context,setContext]=useState(bridge?.context());
 const [query,setQuery]=useState(''),[menu,setMenu]=useState<string|null>(null);
 const [info,setInfo]=useState<'Terms'|'Privacy'|null>(null);
 useEffect(()=>{const update=()=>{setChats(bridge?.history?.()||[]);setContext(bridge?.context());setMenu(null);};return bridge?.subscribeHistory?.(update);},[bridge]);
 const navigate=(tab:string)=>{window.dispatchEvent(new CustomEvent('studio:navigate',{detail:tab}));onClose();};
 const today=new Date();today.setHours(0,0,0,0);const yesterday=new Date(today);yesterday.setDate(yesterday.getDate()-1);
 const groups:Record<string,Chat[]>={Today:[],Yesterday:[],Older:[]};
 chats.filter(c=>c.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).sort((a,b)=>new Date(b.updated_at||b.created_at).getTime()-new Date(a.updated_at||a.created_at).getTime()).forEach(c=>{const time=new Date(c.updated_at||c.created_at).getTime();groups[time>=today.getTime()?'Today':time>=yesterday.getTime()?'Yesterday':'Older'].push(c);});
 return <div className="studio-nav-backdrop" role="dialog" aria-modal="true" aria-label="Navigation" onClick={onClose}>
  <nav className="studio-nav-drawer compact-sidebar" aria-label="Studio navigation" onClick={e=>e.stopPropagation()}>
   <header className="sidebar-heading"><strong><span aria-hidden="true">ϟ</span> Abu Ali Studio</strong><button className="sidebar-collapse" onClick={onClose} aria-label="Collapse sidebar" title="Collapse sidebar"><UiIcon name="back"/></button></header>
   <WorkspaceSelector/>
   <button className="sidebar-new" onClick={()=>{bridge?.newChat?.();onClose();}}><span aria-hidden="true"><UiIcon name="plus"/></span> New Chat</button>
   <div className="sidebar-views">{[{id:'chat',label:'Chat',icon:'chat' as const},{id:'builder',label:'Builder',icon:'code' as const},{id:'images',label:'Image Studio',icon:'image' as const}].map(item=><button key={item.id} aria-current={mode===item.id?'page':undefined} className={mode===item.id?'active':''} onClick={()=>navigate(item.id)}><span aria-hidden="true"><UiIcon name={item.icon}/></span>{item.label}</button>)}</div>
   <label className="sidebar-search"><span aria-hidden="true"><UiIcon name="search"/></span><input type="search" placeholder="Search chats / بحث" aria-label="Search conversations" value={query} onChange={e=>setQuery(e.target.value)}/><kbd>⌕</kbd></label>
   <div className="sidebar-history" aria-label="Conversation history">
    {Object.entries(groups).map(([label,rows])=>rows.length>0&&<section key={label}><h2>{label}</h2>{rows.map(chat=><div key={chat.id} className={`sidebar-chat ${context?.conversationId===chat.id?'selected':''}`}><div className="sidebar-chat-line"><button className="sidebar-chat-title" title={chat.title} dir="auto" onClick={()=>{bridge?.openChat?.(chat.id);onClose();}}>{chat.title||'Untitled chat'}</button><button className="sidebar-chat-more" aria-label={`Actions for ${chat.title}`} aria-expanded={menu===chat.id} onClick={()=>setMenu(menu===chat.id?null:chat.id)}>···</button></div>{menu===chat.id&&<div className="sidebar-chat-actions"><button onClick={()=>{const title=window.prompt('Rename chat / اسم المحادثة',chat.title);if(title?.trim())bridge?.renameChat?.(chat.id,title);setMenu(null);}}>Rename</button><button onClick={()=>{if(window.confirm(`Delete “${chat.title}” and its messages?`))bridge?.deleteChat?.(chat.id);setMenu(null);}}>Delete</button></div>}</div>)}</section>)}
    {!Object.values(groups).some(rows=>rows.length>0)&&<p className="sidebar-empty">{query?'No matching chats / ماكو نتائج':'Your conversations will appear here. / محادثاتك تظهر هنا'}</p>}
   </div>
   <footer className="sidebar-footer"><button className="sidebar-account" onClick={()=>navigate('settings')}><span className="sidebar-account-avatar">{context?.email?.[0]?.toUpperCase()||'A'}</span><span><b>Account &amp; Settings</b><small>{context?.email||'Sign in / تسجيل الدخول'}</small></span><span aria-hidden="true"><UiIcon name="settings"/></span></button><div className="sidebar-utilities"><button onClick={()=>setInfo(info==='Terms'?null:'Terms')}>Terms</button><span>·</span><button onClick={()=>setInfo(info==='Privacy'?null:'Privacy')}>Privacy</button><span>·</span><button onClick={()=>{bridge?.connectors?.();onClose();}}><UiIcon name="link"/>Connectors</button></div>{info&&<div className="sidebar-info" role="status"><b>{info} · Workspace information</b><p>{info==='Privacy'?'Workspace data is stored on this device and can sync to your configured account. AI requests and selected connector actions are sent to their respective services.':'Review generated content before use. Connected service actions are subject to those services’ terms and your permissions. This is workspace guidance, not a published legal agreement.'}</p><button onClick={()=>setInfo(null)}>Close</button></div>}</footer>
  </nav>
 </div>;
}
