/** Minimal account destination: no connection credentials or sync controls. */
import {state,on,safeError,setSettings} from './store.js';
import {esc} from './util.js';
import {icon} from './icons.js';
import {toast} from './ui.js';
import * as sb from './supabase.js';

export function renderAccountView(root,{mode='signin'}={}){
 let active=true,busy=false;
 const navigate=()=>window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));
 root.innerHTML=`<div class="settings-view concise-settings account-view">
  <header class="settings-page-heading"><span class="studio-kicker">YOUR ACCOUNT</span><h1>حسابك</h1><p>مساحتك للمحادثة والبناء.</p><button class="btn account-back">العودة للدردشة</button></header>
  <section class="card settings-card auth-card">
   <h2>${icon('chat')} أهلاً بيك</h2>
   <p class="account-identity" dir="auto"></p>
   <form class="studio-login-form" novalidate autocomplete="on">
    <div class="settings-grid-2">
     <label class="field"><span class="field-label">البريد الإلكتروني</span><input class="inp sb-email" id="studio-email" name="email" type="email" inputmode="email" autocapitalize="none" spellcheck="false" autocomplete="username" value="${esc(state.settings.supabase?.email||'')}" placeholder="you@example.com"></label>
     <label class="field"><span class="field-label">كلمة المرور</span><input class="inp sb-pass" id="studio-password" name="password" type="password" autocomplete="current-password" aria-describedby="auth-feedback"><button class="password-toggle" type="button" aria-controls="studio-password" aria-pressed="false">إظهار</button></label>
    </div>
    <div class="settings-actions"><button class="btn btn-gold sb-signin" type="submit">تسجيل الدخول</button><button class="btn sb-signup" type="button">إنشاء حساب</button></div>
   </form>
   <div id="auth-feedback" class="auth-feedback" role="alert" aria-live="polite"></div>
   <button class="btn btn-ghost sb-signout">${icon('logout')} تسجيل الخروج</button>
  </section>
 </div>`;
 const form=root.querySelector('form'),email=root.querySelector('.sb-email'),pass=root.querySelector('.sb-pass'),feedback=root.querySelector('.auth-feedback'),signout=root.querySelector('.sb-signout');
 const render=()=>{
  const signedIn=!!state.session?.user?.id;form.hidden=signedIn;signout.hidden=!signedIn;
  root.querySelector('.account-identity').textContent=signedIn?state.session.user.email||'تم تسجيل الدخول':'';
  if(signedIn)pass.value='';
 };
 const auth=async kind=>{
  if(busy)return;
  feedback.textContent='';email.removeAttribute('aria-invalid');pass.removeAttribute('aria-invalid');
  const invalidEmail=!email.value.trim()||!email.validity.valid,invalidPassword=!pass.value;
  if(invalidEmail||invalidPassword){feedback.textContent='أبو علي: أدخل بريد صحيح وكلمة المرور.';email.setAttribute('aria-invalid',String(invalidEmail));pass.setAttribute('aria-invalid',String(invalidPassword));return;}
  if(kind==='signup'&&pass.value.length<6){feedback.textContent='أبو علي: كلمة المرور لازم تكون 6 أحرف على الأقل.';return;}
  busy=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);
  setSettings({supabase:{email:email.value.trim()}});
  try{await (kind==='signup'?sb.signUp:sb.signIn)(email.value.trim(),pass.value);pass.value='';if(active)render();}
  catch(err){if(active)feedback.textContent=safeError(err);}
  finally{busy=false;if(active)form.querySelectorAll('button').forEach(b=>b.disabled=false);}
 };
 root.querySelector('.account-back').onclick=navigate;
 form.onsubmit=e=>{e.preventDefault();void auth(mode==='signup'?'signup':'signin');};
 root.querySelector('.sb-signup').onclick=()=>void auth(mode==='signup'?'signin':'signup');
 if(mode==='signup'){root.querySelector('.sb-signin').textContent='إنشاء حساب';root.querySelector('.sb-signup').textContent='عندي حساب · تسجيل الدخول';pass.autocomplete='new-password';}
 root.querySelector('.password-toggle').onclick=e=>{const show=pass.type==='password';pass.type=show?'text':'password';e.currentTarget.textContent=show?'إخفاء':'إظهار';e.currentTarget.setAttribute('aria-pressed',String(show));};
 signout.onclick=async()=>{signout.disabled=true;try{await sb.signOut();if(active)render();}catch(err){if(active)toast(safeError(err),'error');}finally{if(active)signout.disabled=false;}};
 const off=on('session',render);render();
 return()=>{active=false;pass.value='';off();};
}
