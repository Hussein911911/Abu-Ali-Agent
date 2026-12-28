import {runtime} from './security.js';
import {loadingMarkup} from './loading-ui.js';
import {displayCode} from './project-changes.js';
import {state,sessionEpoch,activeWorkspaceId,on,getRow} from './store.js';
import {openCloudflare} from './cloudflare-ui.js';
import {esc} from './util.js';
import {icon} from './icons.js';
import {modal,toast,confirmModal} from './ui.js';
import {listConnectorTargets,chooseConnectorTarget,remoteTargetTypes} from './connector-targets.js';
import {CONNECTOR_CATALOG,CONNECTOR_TYPES,getProfiles,getProfile,saveProfile,deleteProfile,isBound,selectedConnectorProfile,selectConnectorProfile,setConnectorEnabled,maskSecret} from './connectors.js';

function safeTarget(value){let text=String(value||'');if(/^https?:\/\//i.test(text)){try{const u=new URL(text);text=u.origin+u.pathname;}catch{return 'هدف محفوظ';}}return displayCode(text,300);}
function targetLabel(p){if(!p)return 'ماكو';return safeTarget(p.config.repo||p.config.project||p.name||p.config.projectRef);}

/** One catalog-driven card, one switch and one target picker for every service. */
export function openConnectorsDrawer({conversationId,conversationTitle='',onChange,initialType}={}){
 const body=document.createElement('div');body.className='conn-drawer';body.dir='rtl';
 const epoch=sessionEpoch,workspace=activeWorkspaceId(),chatAtOpen=state.ui.conversationId;
 let closed=false,picker=null,rows=[],nextPage=null,query='',generation=0,busy=false,account='',enableAfterChoice=false,offs=[];
 const valid=()=>!closed&&epoch===sessionEpoch&&workspace===activeWorkspaceId()&&chatAtOpen===state.ui.conversationId&&!!getRow('conversations',conversationId);
 const m=modal({title:'اتصالات هذه المحادثة',body,wide:true,onClose:()=>{closed=true;generation++;offs.forEach(off=>off());}});
 const invalidate=()=>{if(!valid())m.close();};offs=['session','workspace','ui','conversations'].map(event=>on(event,invalidate));
 const change=()=>{onChange?.();window.dispatchEvent(new CustomEvent('studio:connector-updated'));};
 function render(){
  picker=null;generation++;busy=false;query='';rows=[];
  body.innerHTML=`<div class="studio-drawer-intro"><span class="studio-kicker">CONVERSATION CONNECTIONS</span><p>ربط واضح، وصلاحيات بحدود اختيارك.</p></div><p class="conn-scope">أبو علي: التفعيل يخص «${esc(displayCode(conversationTitle||'الجديدة',120))}» فقط. إيقاف الربط ما يحذف الحساب أو أسراره.</p><div class="conn-cards">${CONNECTOR_TYPES.map(type=>{
   const cat=CONNECTOR_CATALOG[type],chosen=selectedConnectorProfile(conversationId,type),enabled=getProfiles(type).some(p=>isBound(conversationId,p.id));
   return `<article class="conn-card conn-unified" data-type="${type}"><div class="conn-card-head"><span class="conn-ic" aria-hidden="true">${icon(cat.icon)}</span><div class="conn-card-titles"><b>${esc(cat.name)}</b><small>${esc(cat.nameAr)}</small></div><label class="conn-enable" title="تفعيل ${esc(cat.name)} لهذه المحادثة"><input type="checkbox" role="switch" aria-label="تفعيل ${esc(cat.name)} لهذه المحادثة" ${enabled?'checked':''}><span aria-hidden="true"></span></label><button type="button" class="conn-select icon-btn" data-selected="${!!chosen}" aria-label="اختيار هدف ${esc(cat.name)}" title="${chosen?'تغيير الهدف المحدد':'اختيار هدف'} ${esc(cat.name)}">${icon('target')}</button></div><p class="conn-linked-target" aria-label="الهدف المختار" dir="auto">${esc(targetLabel(chosen))}</p><small class="conn-enable-state">${enabled?'مفعّل لهذه المحادثة':chosen?'متوقف · الهدف محفوظ؛ فعّل الربط عند الحاجة':'متوقف · اختَر هدفاً ثم فعّل الربط'}</small></article>`;
  }).join('')}</div><p class="conn-footnote">اختيار الهدف مو إذن للكتابة أو النشر؛ أي إجراء خارجي يبقى بتأكيد مستقل. ممنوع service_role أو Global API Key.</p>`;
  for(const card of body.querySelectorAll('.conn-card')){
   const type=card.dataset.type;
   const openService=phase=>{if(!valid())return;const enabled=phase==='launcher'||getProfiles(type).some(p=>isBound(conversationId,p.id));
    if(runtime.publicMode&&['github','supabase'].includes(type)){m.close();window.dispatchEvent(new CustomEvent('studio:oauth',{detail:{provider:type,conversationId,enabled,phase,returnToConnectors:true}}));}
    else if(type==='cloudflare'){m.close();openCloudflare({enabled,phase});}
    else {renderPicker(type,{enableOnSelect:phase==='launcher'});void loadTargets(type);}
   };
   card.querySelector('.conn-select').onclick=()=>openService('selector');
   card.querySelector('input').onchange=e=>{
    if(!valid())return;
    if(e.target.checked&&remoteTargetTypes.includes(type)&&(runtime.publicMode||type==='cloudflare')){e.target.checked=false;openService('launcher');return;}
    if(!setConnectorEnabled(conversationId,type,e.target.checked)){e.target.checked=false;toast('أبو علي: اختَر الحساب والهدف أولاً؛ التفعيل يتم بعد حفظ اختيارك.','info');renderPicker(type,{enableOnSelect:true});void loadTargets(type);return;}
    change();render();body.querySelector(`[data-type="${type}"] input`)?.focus();
   };
  }
 }
 function renderPicker(type,{enableOnSelect=false}={}){
  picker=type;generation++;busy=false;rows=[];query='';account='';enableAfterChoice=enableOnSelect;nextPage=null;
  const cat=CONNECTOR_CATALOG[type];
  body.innerHTML=`<section class="conn-target-sheet"><header class="conn-picker-heading"><button type="button" class="conn-picker-back icon-btn" aria-label="العودة للاتصالات" title="العودة للاتصالات">${icon('chevronRight')}</button><div><span class="studio-kicker">CHOOSE A TARGET</span><h2>اختيار ${esc(cat.name)}</h2><small>لهذه المحادثة فقط · بدون تنفيذ كتابة</small></div></header>${remoteTargetTypes.includes(type)?`<div class="conn-account-actions"><button type="button" class="btn conn-setup">${type==='cloudflare'?'اختيار حساب Cloudflare':'ربط / تغيير حساب '+esc(cat.name)}</button><small>١. الحساب والصلاحيات · ٢. ${type==='github'?'المستودع':'المشروع أو الهدف'} · ٣. التفعيل</small></div>`:''}<label class="conn-account-filter" ${['github','supabase'].includes(type)?'':'hidden'}><span>${type==='github'?'الحساب / المؤسسة المالكة':'المؤسسة / حساب الفريق'}</span><select class="inp" aria-label="اختيار الحساب أو المؤسسة"><option value="">اختر الحساب أو المؤسسة</option></select></label><label class="conn-target-search">${icon('search')}<span class="sr-only">بحث بالأهداف</span><input type="search" aria-label="بحث بالأهداف" placeholder="ابحث بالاسم…" autocomplete="off"></label><div class="conn-picker-status" role="status"></div><div class="conn-target-list"></div><div class="conn-picker-actions"><button type="button" class="btn conn-picker-retry">تحديث الأهداف</button><button type="button" class="btn conn-picker-more" hidden>المزيد من الأهداف</button></div><details class="conn-picker-advanced"><summary>إعداد الحساب وخيارات متقدمة</summary><p class="conn-guide">${esc(cat.guide)}</p>${type!=='cloudflare'?'<button class="btn conn-add">ربط يدوي محلي…</button>':''}<div class="conn-saved-management"></div><div class="conn-form" hidden></div></details></section>`;
  body.querySelector('.conn-picker-back').onclick=()=>{render();body.querySelector(`[data-type="${type}"] .conn-select`)?.focus();};
  body.querySelector('.conn-account-filter select').onchange=e=>{account=e.target.value;paintRows();};
  body.querySelector('input[type=search]').oninput=e=>{query=e.target.value;paintRows();};
  body.querySelector('.conn-picker-retry').onclick=()=>void loadTargets(type);
  body.querySelector('.conn-picker-more').onclick=()=>void loadTargets(type,nextPage);
  body.querySelector('.conn-setup')?.addEventListener('click',()=>{
   if(!valid())return;m.close();
   if(type==='cloudflare')openCloudflare({enabled:enableAfterChoice||getProfiles(type).some(p=>isBound(conversationId,p.id))});
   else window.dispatchEvent(new CustomEvent('studio:oauth',{detail:{provider:type,conversationId,enabled:enableAfterChoice||getProfiles(type).some(p=>isBound(conversationId,p.id)),returnToConnectors:true}}));
  });
  body.querySelector('.conn-add')?.addEventListener('click',()=>openForm(body,type,null));
  const management=body.querySelector('.conn-saved-management');
  for(const profile of getProfiles(type)){
   const row=document.createElement('div');row.className='conn-saved-row';const label=document.createElement('span');label.textContent=targetLabel(profile);const edit=document.createElement('button');edit.className='btn';edit.textContent='تعديل';edit.onclick=()=>openForm(body,type,profile);const remove=document.createElement('button');remove.className='btn';remove.textContent='حذف…';remove.onclick=async()=>{const approved=await confirmModal('حذف الربط المحفوظ من هذه المساحة؟ ما راح نحذف موارد الخدمة.',{title:'حذف الربط',confirmLabel:'حذف'});if(approved&&valid()){deleteProfile(profile.id);renderPicker(type);void loadTargets(type);change();}};row.append(label,edit,remove);management.append(row);
  }
  body.querySelector('.conn-picker-back').focus();
 }
 function paintRows(){
  const list=body.querySelector('.conn-target-list');if(!list)return;list.replaceChildren();
  const matches=rows.filter(row=>(!row.account||row.account===account)&&(row.label+' '+(row.meta||'')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  if(!matches.length){const empty=document.createElement('p');empty.className='studio-empty';empty.textContent=query?'ماكو أهداف تطابق البحث. جرّب كلمة ثانية.':rows.some(row=>row.account)&&!account?'اختَر الحساب أو المؤسسة أولاً حتى تظهر أهدافه.':'ماكو أهداف متاحة. حدّث القائمة أو اربط حسابك من الزر أعلاه.';list.append(empty);}
  for(const row of matches){
   const button=document.createElement('button');button.type='button';button.className='conn-target-option';button.disabled=busy;
   const label=document.createElement('strong');label.textContent=safeTarget(row.label);label.dir='auto';const meta=document.createElement('small');meta.textContent=safeTarget(row.meta||'هدف محفوظ');
   const chosen=selectedConnectorProfile(conversationId,picker);const selected=row.profileId?chosen?.id===row.profileId:picker==='github'?chosen?.config.repo===row.repository:picker==='supabase'?chosen?.config.projectRef===row.projectRef:chosen?.config.project===row.label&&chosen?.config.kind===row.kind;button.setAttribute('aria-pressed',String(!!selected));button.append(label,meta);
   button.onclick=async()=>{
    if(!valid()||busy)return;const type=picker,g=++generation,enabled=enableAfterChoice||getProfiles(type).some(p=>isBound(conversationId,p.id));busy=true;paintRows();body.querySelector('.conn-picker-status').textContent='أبو علي: جارٍ حفظ اختيارك…';
    try{await chooseConnectorTarget(type,row,{conversationId,enabled,valid:()=>valid()&&g===generation&&picker===type});if(!valid()||g!==generation)return;busy=false;render();change();body.querySelector(`[data-type="${type}"] .conn-select`)?.focus();toast(enabled?'أبو علي: تم حفظ الهدف وتفعيل الربط لهذه المحادثة.':'أبو علي: تم حفظ الهدف؛ فعّل المفتاح لما تحتاجه.','success');}
    catch{if(valid()&&g===generation){busy=false;body.querySelector('.conn-picker-status').textContent='أبو علي: تعذّر حفظ الهدف. حدّث الأهداف وحاول مجدداً؛ ما نفّذت كتابة.';paintRows();}}
   };list.append(button);
  }
 }
 async function loadTargets(type,page=1){
  if(!valid()||busy||picker!==type)return;const g=++generation;busy=true;
  const status=body.querySelector('.conn-picker-status');status.innerHTML=loadingMarkup('project');status.setAttribute('aria-busy','true');body.querySelector('.conn-target-list').replaceChildren();
  try{const result=await listConnectorTargets(type,{page,valid:()=>valid()&&g===generation&&picker===type});if(!valid()||g!==generation)return;
   rows=page===1?result.rows:[...new Map([...rows,...result.rows].map(r=>[r.id,r])).values()];nextPage=result.nextPage;busy=false;
   const select=body.querySelector('.conn-account-filter select');const accounts=[...new Map(rows.filter(r=>r.account).map(r=>[r.account,r.accountLabel||r.account])).entries()];select.replaceChildren(...([['','اختر الحساب أو المؤسسة'],...accounts].map(([id,label])=>{const option=document.createElement('option');option.value=id;option.textContent=label;return option;})));select.value=account;body.querySelector('.conn-account-filter').hidden=!accounts.length;
   status.textContent=result.setup?'أبو علي: اربط حسابك من الزر أعلاه، وبعد الموافقة اختَر المستودع أو المشروع.':result.partial?'أبو علي: ظهرت بعض الأهداف فقط؛ راجع صلاحيات الخدمة وحدّث القائمة.':enableAfterChoice?'أبو علي: اختَر الحساب ثم الهدف؛ راح يتفعّل بعد حفظ اختيارك.':'أبو علي: اختَر الحساب ثم الهدف؛ التفعيل يبقى بمفتاح البطاقة.';
   const more=body.querySelector('.conn-picker-more');more.hidden=!nextPage;paintRows();
  }catch{if(valid()&&g===generation){busy=false;status.textContent='أبو علي: تعذّر تحميل الأهداف. راجع الاتصال والصلاحيات، ثم اضغط تحديث.';rows=[];paintRows();}}
  finally{if(valid()&&g===generation)status.removeAttribute('aria-busy');}
 }
  function formHtml(type, profile) {
    const cat = CONNECTOR_CATALOG[type];
    return `
      <div class="conn-form-title">${profile ? 'تعديل الحساب' : `حساب ${esc(cat.name)} جديد`} <small>— ينربط تلقائياً بهذه المحادثة</small></div>
      ${cat.fields.map((f) => {
        const val = f.key === 'name' ? (profile?.name || '') : (f.secret || f.sensitive) ? '' : (profile?.config?.[f.key] ?? f.default ?? '');
        const saved = f.secret ? profile?.secrets?.[f.key] : f.sensitive ? profile?.config?.[f.key] : null;
        const ph = saved ? `محفوظ ${maskSecret(saved)} — اتركه فارغ للإبقاء عليه` : (f.placeholder || '');
        return `
          <label class="field conn-field">
            <span class="field-label">${esc(f.label)}${f.required ? ' *' : ''}</span>
            <input class="inp conn-input ${f.secret ? 'conn-secret' : ''}" data-key="${f.key}" data-sensitive="${f.sensitive ? 1 : 0}" data-secret="${f.secret ? 1 : 0}"
              type="${f.secret || f.sensitive ? 'password' : 'text'}" value="${esc(val)}" placeholder="${esc(ph)}"
              autocomplete="off" spellcheck="false" dir="${f.secret || /url|token|id|repo|method|header/i.test(f.key) ? 'ltr' : 'auto'}">
          </label>`;
      }).join('')}
      <div class="conn-form-note">${icon('alert')} ${esc(cat.securityNote)}</div>
      <div class="conn-form-err" hidden></div>
      <div class="conn-form-actions">
        <button class="btn btn-gold btn-sm conn-save">${icon('check')} حفظ وربط</button>
        <button class="btn btn-ghost btn-sm conn-cancel">إلغاء</button>
      </div>`;
  }

  function openForm(card, type, profile) {
    if(type==='cloudflare'){openCloudflare();return;}
    const form = card.querySelector('.conn-form');
    form.hidden = false;
    form.innerHTML = formHtml(type, profile);
    form.querySelector('.conn-cancel').addEventListener('click', () => { form.hidden = true; form.innerHTML = ''; });
    form.querySelector('.conn-save').addEventListener('click', async () => {
      const inputs = [...form.querySelectorAll('.conn-input')];
      const name = inputs.find((i) => i.dataset.key === 'name')?.value || '';
      const config = {}, secrets = {};
      for (const i of inputs) {
        if (i.dataset.key === 'name') continue;
        if (i.dataset.secret === '1') { if (i.value.trim()) secrets[i.dataset.key] = i.value.trim(); }
        else if (i.dataset.sensitive !== '1' || i.value.trim()) config[i.dataset.key] = i.value.trim();
      }
      const needsConsent=Object.keys(secrets).some(k=>!(type==='supabase'&&k==='anonKey'))||CONNECTOR_CATALOG[type].fields.some(f=>f.sensitive&&config[f.key]);
      const approved=!needsConsent||await confirmModal('أبو علي: الربط اليدوي يحفظ السر أو رابط القدرة بنص قابل للقراءة على هذا الجهاز فقط، وليس بخزنة السيرفر. لن تتم مزامنته. المفاتيح الموجودة لا تُحذف. توافق؟',{title:'ربط يدوي محلي',confirmLabel:'أوافق على الحفظ المحلي'});if(!approved||!valid())return;
      const res = saveProfile({legacyConsent:needsConsent, id: profile?.id, type, name, config, secrets, bindTo: conversationId });
      const errEl = form.querySelector('.conn-form-err');
      if (!res.ok) { errEl.textContent = res.error; errEl.hidden = false; return; }
      selectConnectorProfile(conversationId,res.profile.id,{enabled:false});
      renderPicker(type);void loadTargets(type);
    });
    form.querySelector('.conn-input')?.focus();
  }


 offs.push(on('oauth-connectors',()=>{if(!valid()||busy)return;if(picker)void loadTargets(picker);else render();}));
 const updated=()=>{if(valid()&&picker&&!busy)void loadTargets(picker);};window.addEventListener('studio:connector-updated',updated);offs.push(()=>window.removeEventListener('studio:connector-updated',updated));
 render();if(CONNECTOR_TYPES.includes(initialType)){renderPicker(initialType);void loadTargets(initialType);}return m;
}
