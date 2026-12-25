/** Explicit, memory-only guest draft handoff. Never copy guest rows or attachments. */
import {state} from './store.js';
import {renderAccountView} from './account-view.js';
import {icon} from './icons.js';
let current=null;
export function closeGuestAuth(){current?.close();}
export function completeGuestAuth(){
 const draft=current?{text:current.text}:null;
 closeGuestAuth();return draft;
}
export function openGuestAuth({mode='signin',text=''}={}){
 if(state.session?.user?.id)return;
 if(current){current.focus();return;}
 // Not persisted: a reload or closing this sheet discards the handoff, not chat data.
 const previous=document.activeElement,overlay=document.createElement('div');
 overlay.className='guest-auth-overlay';
 overlay.innerHTML=`<section class="guest-auth-sheet" role="dialog" aria-modal="true" aria-labelledby="guest-auth-title"><span class="guest-auth-handle" aria-hidden="true"></span><button class="icon-btn guest-auth-close" aria-label="Close sign in / إغلاق تسجيل الدخول">${icon('x')}</button><p class="guest-draft-notice" role="status" dir="rtl">أبو علي: رسالتك باقية كمسودة بهالتبويب حتى تكمل بعد الدخول. ما انرسلت بعد. إذا عندك مرفق، أعد إرفاقه بعد الدخول.</p><div class="guest-auth-content"></div></section>`;
 overlay.querySelector('.guest-draft-notice').hidden=!text;
 document.body.append(overlay);
 const sheet=overlay.querySelector('.guest-auth-sheet'),content=overlay.querySelector('.guest-auth-content');
 const cleanup=renderAccountView(content,{mode});
 content.querySelector('h1').id='guest-auth-title';
 content.querySelector('h1').textContent=mode==='signup'?'أنشئ حسابك، وخلّ نبدي':'سجّل دخولك وكمّل فكرتك';
 const back=content.querySelector('.account-back');back.remove();
 const siblings=[...document.body.children].filter(el=>el!==overlay).map(el=>[el,el.hasAttribute('inert')]);
 siblings.forEach(([el])=>el.setAttribute('inert',''));
 const oldOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
 let closed=false;
 const focus=()=>content.querySelector('.sb-email')?.focus();
 const close=()=>{if(closed)return;closed=true;cleanup();window.removeEventListener('keydown',key,true);overlay.remove();siblings.forEach(([el,wasInert])=>{if(!wasInert)el.removeAttribute('inert');});document.body.style.overflow=oldOverflow;current=null;if(previous?.isConnected)previous.focus();};
 const key=e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
  if(e.key!=='Tab')return;
  const items=[...sheet.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(el=>el.getClientRects().length);
  const first=items[0],last=items.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
 };
 overlay.querySelector('.guest-auth-close').onclick=close;
 overlay.onpointerdown=e=>{if(e.target===overlay)close();};
 window.addEventListener('keydown',key,true);
 current={text:String(text),close,focus};focus();
}
