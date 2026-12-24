import {loadingMarkup} from './loading-ui.js';
import {displayCode} from './project-changes.js';
import {bindingFeedback} from './binding-feedback.js';
import {sessionEpoch,activeWorkspaceId,workspaceList} from './store.js';
import {openCloudflare,cloudflareRequest} from './cloudflare-ui.js';
import { runtime } from './security.js';
import { on } from './store.js';
/**
 * Connectors drawer — scoped to ONE conversation.
 * App cards with one-tap access to the official dashboard/token pages,
 * inline bind/save forms, masked secrets, and per-chat ON/OFF toggles.
 * Shared by the Chat composer and the Builder composer.
 */
import { esc } from './util.js';
import { icon } from './icons.js';
import { modal, toast, confirmModal } from './ui.js';
import {
  CONNECTOR_CATALOG, CONNECTOR_TYPES, getProfiles, getProfile, saveProfile,
  deleteProfile, isBound, setBinding, maskSecret, profileSecretValues,
} from './connectors.js';

function safeTarget(value){
 let text=String(value||'');
 if(/^https?:\/\//i.test(text)){try{const url=new URL(text);text=url.origin+url.pathname;}catch{return 'هدف محفوظ';}}
 return displayCode(text,300);
}

/** Masked one-line summary of a profile — raw secrets never enter the DOM. */
function profileSummary(p) {
  const cat = CONNECTOR_CATALOG[p.type];
  const parts = [];
  const target = p.config.repo || p.config.url || p.config.baseUrl || p.config.accountId || p.config.chatId;
  if (target) {
    let shown = String(target);
    if (profileSecretValues(p).includes(shown)) shown = maskSecret(shown);
    else if (/^https?:\/\//.test(shown)) shown = safeTarget(shown).replace(/^https?:\/\//, '').slice(0, 40);
    parts.push(shown);
  }
  for (const f of cat.fields) {
    if (f.secret && p.secrets?.[f.key]) parts.push(maskSecret(p.secrets[f.key]));
  }
  return parts.join(' · ');
}

/**
 * Open the connectors drawer for a conversation.
 * opts: { conversationId, conversationTitle, onChange }
 */
export function openConnectorsDrawer({ conversationId, conversationTitle = '', onChange } = {}) {
  const body = document.createElement('div');
  body.className = 'conn-drawer';
  body.setAttribute('dir', 'rtl');
  let live={},closed=false;const epoch=sessionEpoch,workspace=activeWorkspaceId();
  const valid=()=>!closed&&epoch===sessionEpoch&&workspace===activeWorkspaceId();
  let refreshGeneration=0;
  const updateLive=type=>{
    if(!valid())return;
    const node=body.querySelector(`[data-type="${type}"] .conn-live-status`);
    if(!node)return;
    node.setAttribute('aria-busy',String(!!live[type]?.loading));
    if(live[type]?.loading)node.innerHTML=loadingMarkup('project');
    else node.textContent=connectionStatus(type,getProfiles(type));
    const badge=body.querySelector(`[data-type="${type}"] .conn-state-badge`);
    if(badge)badge.textContent=live[type]?.loading?'جارٍ التحقق':live[type]?.connected?'الخدمة متصلة':'غير متحقق';
  };
  const refresh=async()=>{
    const generation=++refreshGeneration;
    await Promise.all(['github','supabase','cloudflare'].map(async type=>{
      if(!valid())return;live[type]={loading:true};updateLive(type);
      let result;
      try{result=type==='cloudflare'?await cloudflareRequest('status'):await window.AbuAliOAuth?.request(type,'status');}
      catch{result={connected:false};}
      if(!valid()||generation!==refreshGeneration)return;
      live[type]=result||{connected:false};updateLive(type);
    }));
  };
  let off = () => {};let offScope=()=>{};
  const m = modal({ title: 'اتصالات هذه المحادثة' , body, wide: true, onClose: () => {closed=true;off();offScope();} });
  const stops=[on('workspace',()=>m.close()),on('session',()=>m.close())];offScope=()=>stops.forEach(stop=>stop());
  off = on('oauth-connectors', () => {render();void refresh();});

  function render() {
    body.innerHTML = `
      <div class="studio-drawer-intro"><span class="studio-kicker">CONVERSATION CONNECTIONS</span><p>ربط واضح، وصلاحيات بحدود اختيارك.</p></div>
      <div class="conn-scope">
        ${icon('info')}
        <span>التفعيل هنا يخص محادثة <b dir="auto">«${esc(displayCode(conversationTitle || 'الجديدة',120))}»</b> فقط — كل محادثة إلها كونكتراتها المستقلة.</span>
      </div>
      <details class="conn-security"><summary>الأمان والتأكيدات</summary><p>
        🔒 المفاتيح تُعرض مقنّعة (آخر 4 أحرف فقط) وما تظهر بالسجلات أو الرسائل.
        استخدم توكنات محدودة الصلاحيات — <b>أبداً</b> مفتاح <code>service_role</code> من Supabase أو <code>Global API Key</code> من Cloudflare.
        إجراءات الكتابة والنشر تحتاج تأكيدك بضغطة وحدة.
      </p></details>
      <div class="conn-cards">
        ${['github','supabase','cloudflare'].map(type=>cardHtml(type)).join('')}<details class="conn-extra"><summary>تكاملات إضافية ومتقدمة</summary>${CONNECTOR_TYPES.filter(type=>!['github','supabase','cloudflare'].includes(type)).map(type=>cardHtml(type)).join('')}</details>
      </div>`;
    wire();
    onChange?.();
  }

  function connectionStatus(type,profiles){
    const bound=profiles.filter(p=>isBound(conversationId,p.id));
    if(type==='cloudflare'&&live[type]?.connected&&live[type]?.source==='server_env'&&!bound.length)return 'متصل عبر بيئة السيرفر — اختر مشروع Pages أو Worker لهذه المساحة؛ لا تحتاج إدخال توكن.';
    if(!bound.length)return 'غير مرتبط بهذه المحادثة — اختر مستودعاً أو مشروعاً عبر Connect ثم فعّل الربط هنا.';
    const target=bound.map(p=>(p.config.repo?(p.config.repo+(p.config.branch?' · '+p.config.branch:'')):p.config.projectRef||p.config.project||p.config.url)).map(safeTarget).join(' · ');
    const status=live[type];
    if(bound.some(p=>!p.config.oauth&&!p.config.serverSide))return target+' — ربط يدوي محفوظ؛ الكتابة تحتاج OAuth وتأكيد السيرفر.';
    if(!status||status.loading)return target+' — جاري التحقق من اتصال OAuth…';
    if(!status.connected)return target+' — الجلسة غير متصلة؛ أعد ربط الحساب.';
    if(type==='cloudflare'&&(status.selected?.name!==bound[0].config.project||status.selected?.kind!==bound[0].config.kind))return target+' — الهدف المحفوظ تغيّر؛ افتح ربط Cloudflare وأعد اختيار الهدف.';
    if(type==='supabase'&&status.selected?.selected_project_ref!==bound[0].config.projectRef)return target+' — اختر هذا المشروع في OAuth قبل الكتابة.';
    if(type==='supabase'&&status.selected?.status!=='ACTIVE_HEALTHY')return target+' — حالة المشروع غير نشطة أو غير متحققة؛ فعّله أو أعد اختيار المشروع.';
    if(type==='github'&&!status.repositories?.includes(bound[0].config.repo))return target+' — أعد اختيار المستودع للسماح بالوصول.';
    return target+(type==='cloudflare'&&status.source==='server_env'?' — عبر بيئة السيرفر':'')+(status.guardReady?' — متصل؛ الكتابة بعد تأكيد محدد.':' — متصل؛ القراءة متاحة. الكتابة تحتاج تهيئة سجل التأكيد في قاعدة Studio أو استعادة اتصالها.');
  }
  function cardHtml(type) {
    const cat = CONNECTOR_CATALOG[type];
    const profiles = getProfiles(type);
    const dash = cat.dashboardUrl || profiles[0]?.config?.baseUrl || null;
    return `
      <div class="conn-card" data-type="${type}">
        <div class="conn-card-head">
          <span class="conn-ic" style="color:${cat.color}">${icon(cat.icon)}</span>
          <div class="conn-card-titles">
            <b>${esc(cat.name)} <small>${esc(cat.nameAr)}</small></b>
            <small>${esc(cat.descAr)}</small>${['github','supabase','cloudflare'].includes(type)?`<span class="conn-state-badge">${live[type]?.loading?'جارٍ التحقق':live[type]?.connected?'الخدمة متصلة':'غير متحقق'}</span>`:''}
          </div>
          ${dash ? `<a class="btn btn-ghost btn-sm conn-open" href="${esc(dash)}" target="_blank" rel="noopener noreferrer" title="${esc(cat.dashboardLabel)}">${icon('external')}<span>لوحة الخدمة</span></a>` : ''}
        </div>
        ${['github','supabase','cloudflare'].includes(type)?`<div class="conn-linked-target" dir="auto"><small>هدف هذه المحادثة</small><b>${esc(profiles.filter(p=>isBound(conversationId,p.id)).map(p=>safeTarget(p.config.repo||p.config.projectRef||p.config.project||p.config.url||p.name)).join(' · ')||'لم يُحدد بعد' )}</b></div><div class="conn-guide conn-live-status" role="status" dir="auto">${live[type]?.loading?loadingMarkup('project'):esc(connectionStatus(type,profiles))}</div>`:''}
        <details class="conn-saved-options" ${profiles.length?'':'hidden'}><summary>خيارات الربط المحفوظ</summary><div class="conn-profiles">
          ${profiles.length ? profiles.map((p) => `
            <div class="conn-profile ${isBound(conversationId, p.id) ? 'on' : ''}" data-id="${p.id}">
              <label class="toggle-row conn-toggle" title="تفعيل/إيقاف لهذه المحادثة">
                <input type="checkbox" ${isBound(conversationId, p.id) ? 'checked' : ''}><i class="switch"></i>
              </label>
              <div class="conn-profile-info">
                <b dir="auto">${esc(p.name)}</b>
                <small dir="ltr">${esc(profileSummary(p))}</small>
              </div>
              <button class="icon-btn conn-edit" title="تعديل">${icon('edit')}</button>
              <button class="icon-btn conn-del" title="حذف الحساب">${icon('trash')}</button>
            </div>`).join('')
          : `<div class="conn-none">ماكو حساب محفوظ بعد — اضغط «اتصال» لفتح لوحة الخدمة، ثم «إضافة حساب».</div>`}
        </div>
        </details><div class="conn-card-foot">
          ${runtime.publicMode && ['supabase','github'].includes(type) ? `<button class="btn btn-gold btn-sm conn-oauth">${icon('link')} Connect ${esc(cat.name)}</button>` : ''}
          ${type==='cloudflare'?`<button class="btn btn-gold btn-sm conn-cloudflare">ربط Cloudflare الآمن</button>`:''}
          ${type!=='cloudflare'?`<details class="advanced-connection"><summary>الربط اليدوي المتقدم</summary><button class="btn btn-blue btn-sm conn-add">${icon('plus')} إضافة حساب</button></details>`:''}
          <details class="conn-guidance"><summary>تفاصيل الاستخدام</summary><span class="conn-guide">${esc(cat.guide)}</span></details>
        </div>
        <div class="conn-form" hidden></div>
      </div>`;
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
    if(type==='cloudflare'){m.close();openCloudflare();return;}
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
      render();
      bindingFeedback({body,close:()=>m.close(),target:res.profile.name,workspace:workspaceList().find(w=>w.id===activeWorkspaceId())?.name||'المساحة الرئيسية',source:'اتصال محفوظ · '+type,valid:()=>m.el.isConnected&&m.el.classList.contains('show')});
    });
    form.querySelector('.conn-input')?.focus();
  }

  function wire() {
    body.querySelector('.conn-cloudflare')?.addEventListener('click',()=>{m.close();openCloudflare();});
    for (const card of body.querySelectorAll('.conn-card')) {
      const type = card.dataset.type;
      card.querySelector('.conn-oauth')?.addEventListener('click', () => {if(!valid())return;m.close();window.dispatchEvent(new CustomEvent('studio:oauth', {detail:{provider:type,conversationId}}));});
      card.querySelector('.conn-add')?.addEventListener('click', () => openForm(card, type, null));
      for (const row of card.querySelectorAll('.conn-profile')) {
        const id = row.dataset.id;
        row.querySelector('.conn-toggle input').addEventListener('change', (e) => {
          setBinding(conversationId, id, e.target.checked);
          row.classList.toggle('on', e.target.checked);
          onChange?.();
        });
        row.querySelector('.conn-edit').addEventListener('click', () => openForm(card, type, getProfile(id)));
        row.querySelector('.conn-del').addEventListener('click', async () => {
          const p = getProfile(id);
          if (await confirmModal(`حساب «${p?.name || ''}» بينحذف من كل المحادثات. متأكد؟`, { title: 'حذف الحساب', confirmLabel: 'حذف' })) {
            deleteProfile(id);
            toast('انحذف الحساب.', 'success', 2000);
            render();
          }
        });
      }
    }
  }

  render();
  void refresh();
  return m;
}
