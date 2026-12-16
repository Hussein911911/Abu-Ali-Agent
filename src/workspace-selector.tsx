import React,{useEffect,useState} from 'react';
export function WorkspaceSelector(){
 const b=window.AbuAliOAuth;
 const [value,setValue]=useState(b?.workspaces?.());
 const [error,setError]=useState('');
 useEffect(()=>b?.subscribeHistory?.(()=>setValue(b?.workspaces?.())),[b]);
 const active=value?.items.find(w=>w.id===value.activeId);
 const manage=(rename=false)=>{const name=window.prompt(rename?'اسم مساحة العمل':'مساحة عمل جديدة',rename?active?.name:'');if(!name?.trim())return;try{if(rename&&active)b?.renameWorkspace?.(active.id,name);else b?.createWorkspace?.(name);setError('');}catch(e){setError(e instanceof Error?e.message:'تعذّر إنشاء المساحة');}};
 return <section className="workspace-selector" aria-label="مساحات العمل" dir="rtl"><label>مساحات العمل<select aria-label="مساحة العمل الحالية" value={value?.activeId||'primary'} onChange={e=>b?.switchWorkspace?.(e.target.value)}>{(value?.items||[{id:'primary',name:'المساحة الرئيسية'}]).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><div><button onClick={()=>manage()}>＋ إنشاء</button><button onClick={()=>manage(true)}>تسمية</button></div>{error&&<small role="alert">{error}</small>}</section>;
}
