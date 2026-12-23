/** Presentation only. No data, credentials, task claims or network requests. */
export function loadingMarkup(kind='chat'){
 const rows=kind==='project'?5:3;
 return `<div class="studio-skeleton" role="status" aria-label="أبو علي: جارٍ التحميل" data-loading="${kind==='project'?'project':'chat'}"><span class="skeleton-caption">أبو علي · جارٍ التحميل…</span><div aria-hidden="true">${Array.from({length:rows},(_,i)=>`<div class="skeleton-row ${i%2?'short':''}"><i></i><span></span><span></span></div>`).join('')}</div></div>`;
}
export function beginLoading(host,kind='chat'){
 const shell=document.createElement('div');shell.className='loading-layer';shell.innerHTML=loadingMarkup(kind);
 host.append(shell);host.setAttribute('aria-busy','true');let done=false;
 return ()=>{if(done)return;done=true;shell.remove();if(!host.querySelector('.loading-layer'))host.removeAttribute('aria-busy');};
}
/** Cover a synchronous local snapshot until its first paint, without delaying data. */
export function paintLoading(host,kind='chat'){
 const finish=beginLoading(host,kind);let second;const first=requestAnimationFrame(()=>{second=requestAnimationFrame(finish);});
 return ()=>{cancelAnimationFrame(first);if(second)cancelAnimationFrame(second);finish();};
}
