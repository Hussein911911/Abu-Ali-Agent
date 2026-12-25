import React, {useEffect,useState} from 'react';
import {UiIcon} from './ui-icon';
type Chat={id:string;title:string;created_at:string;updated_at:string};
export function SidebarDrawer({mode,onClose}:{mode:string;onClose:()=>void}){
 const bridge=window.AbuAliOAuth;
 const [chats,setChats]=useState<Chat[]>(bridge?.history?.()||[]);
 const [context,setContext]=useState(bridge?.context());
 const [query,setQuery]=useState(''),[menu,setMenu]=useState<string|null>(null);
 const [accountOpen,setAccountOpen]=useState(false);
 const accountRef=React.useRef<HTMLButtonElement>(null);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&accountOpen){e.stopPropagation();setAccountOpen(false);accountRef.current?.focus();}};window.addEventListener('keydown',close,true);return()=>window.removeEventListener('keydown',close,true);},[accountOpen]);
 useEffect(()=>{const update=()=>{setChats(bridge?.history?.()||[]);setContext(bridge?.context());setMenu(null);};return bridge?.subscribeHistory?.(update);},[bridge]);
 const navigate=(tab:string)=>{window.dispatchEvent(new CustomEvent('studio:navigate',{detail:tab}));onClose();};
 const today=new Date();today.setHours(0,0,0,0);const yesterday=new Date(today);yesterday.setDate(yesterday.getDate()-1);
 const groups:Record<string,Chat[]>={Today:[],Yesterday:[],Older:[]};
 chats.filter(c=>c.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).sort((a,b)=>new Date(b.updated_at||b.created_at).getTime()-new Date(a.updated_at||a.created_at).getTime()).forEach(c=>{const time=new Date(c.updated_at||c.created_at).getTime();groups[time>=today.getTime()?'Today':time>=yesterday.getTime()?'Yesterday':'Older'].push(c);});
 return <div className="studio-nav-backdrop" role="dialog" aria-modal="true" aria-label="Navigation" onClick={onClose}>
  <nav className="studio-nav-drawer compact-sidebar" aria-label="Studio navigation" onClick={e=>e.stopPropagation()}>
   <header className="sidebar-heading studio-surface-header"><div><span className="studio-kicker">ABU ALI STUDIO</span><strong>محادثاتك</strong><span className="studio-header-meta">مساحة للأفكار والعمل</span></div><button className="sidebar-collapse" onClick={onClose} aria-label="Collapse sidebar" title="Collapse sidebar"><UiIcon name="back"/></button></header>
   <button className="sidebar-new" onClick={()=>{bridge?.newChat?.();onClose();}}><span aria-hidden="true"><UiIcon name="plus"/></span> New Chat</button>
   <label className="sidebar-search"><span aria-hidden="true"><UiIcon name="search"/></span><input type="search" placeholder="Search chats / بحث" aria-label="Search conversations" value={query} onChange={e=>setQuery(e.target.value)}/><kbd>⌕</kbd></label>
   <div className="sidebar-history" aria-label="Conversation history">
    {Object.entries(groups).map(([label,rows])=>rows.length>0&&<section key={label}><h2>{label}</h2>{rows.map(chat=><div key={chat.id} className={`sidebar-chat ${context?.conversationId===chat.id?'selected':''}`}><div className="sidebar-chat-line"><button className="sidebar-chat-title" aria-current={context?.conversationId===chat.id?'page':undefined} title={chat.title} dir="auto" onClick={()=>{bridge?.openChat?.(chat.id);onClose();}}>{chat.title||'Untitled chat'}</button><button className="sidebar-chat-more" aria-label={`Actions for ${chat.title}`} aria-expanded={menu===chat.id} onClick={()=>setMenu(menu===chat.id?null:chat.id)}>···</button></div>{menu===chat.id&&<div className="sidebar-chat-actions"><button onClick={()=>{const title=window.prompt('Rename chat / اسم المحادثة',chat.title);if(title?.trim())bridge?.renameChat?.(chat.id,title);setMenu(null);}}>Rename</button><button onClick={()=>{if(window.confirm(`Delete “${chat.title}” and its messages?`))bridge?.deleteChat?.(chat.id);setMenu(null);}}>Delete</button></div>}</div>)}</section>)}
    {!Object.values(groups).some(rows=>rows.length>0)&&<p className="sidebar-empty studio-empty"><><strong>{query?'ماكو نتائج مطابقة':'ابدأ بفكرة'}</strong>{query?'جرّب كلمة ثانية من عنوان المحادثة.':'محادثاتك تظهر هنا؛ كل محادثة إلها سياقها المستقل.'}</></p>}
   </div>
   <footer className="sidebar-footer">
    {accountOpen&&<div className="sidebar-account-menu" id="sidebar-account-options" aria-label="Account options">
     <span className="sidebar-account-caption">حسابك ومساحتك</span>
     <button onClick={()=>navigate('account')}><UiIcon name="chat"/>{context?.signedIn?'الحساب والمزامنة':'تسجيل الدخول / إنشاء حساب'}</button>
     <button onClick={()=>navigate('settings')}><UiIcon name="settings"/>الإعدادات · Settings</button>
    </div>}
    <button ref={accountRef} className="sidebar-account" aria-expanded={accountOpen} aria-controls="sidebar-account-options" onClick={()=>setAccountOpen(!accountOpen)}><span className="sidebar-account-avatar">{context?.email?.[0]?.toUpperCase()||'A'}</span><span><b>{context?.displayName||context?.email||'Sign in / تسجيل الدخول'}</b><small>{context?.signedIn?'الحساب والإعدادات':'حسابك ومساحتك'}</small></span><span aria-hidden="true"><UiIcon name="down"/></span></button>
   </footer>
  </nav>
 </div>;
}
