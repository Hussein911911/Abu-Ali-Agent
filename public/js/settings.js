import {currentTheme,setTheme} from './theme.js';
import { providerConfigured, providerStatusLabel, refreshProviderStatus } from './provider-access.js';
import { mountMigrationPanel } from './migration-export.js';
import { runtime, maskKey } from './security.js';
import { safeError } from './store.js';
/**
 * Settings: AI provider keys, Supabase cloud sync (sign in / create account),
 * GitHub token, image defaults, backup export/import.
 */
import { state, meta, sessionEpoch, activeWorkspaceId, on, setSettings, defaultSettings, replaceAll, clearLocalAccount } from './store.js';
import { esc, timeAgo, downloadText, deepClone } from './util.js';
import { icon, LOGO_SVG } from './icons.js';
import { toast, confirmModal } from './ui.js';
import { PROVIDERS, modelsFor, testProvider } from './ai.js';
import * as sb from './supabase.js';
import { syncNow, stripSecrets } from './sync.js';
import { testGitHub } from './github.js';
import { imageModels } from './pollinations.js';

function keyCard(id) {
  const p = PROVIDERS[id];
  if(p.serverOnly)return '';
  const val = state.settings.keys[id] || '';
  return `
    <div class="provider-card" data-provider="${id}">
      <div class="provider-head">
        <div>
          <b>${p.label}</b>
          <small>${p.tagline}</small>
        </div>
        <a class="mini-link" href="${p.keyUrl}" target="_blank" rel="noopener">Get free key ↗</a>
      </div>
      <div class="key-row">
        <input class="inp provider-key" type="password" placeholder="${p.label} API key" value="${esc(maskKey(val))}" autocomplete="off" spellcheck="false">
        <button class="icon-btn key-eye" title="Show / hide">${icon('eye')}</button>
        <button class="btn btn-blue btn-sm key-test">Test</button>
      </div>
      <div class="provider-status"><span class="${providerConfigured(id) ? 'ok-dot' : 'muted-dot'}"></span> ${esc(providerStatusLabel(id))}</div>
    </div>`;
}

export function renderSettingsView(root, {accountOnly=false} = {}) {
  const s = state.settings;
  const sess = state.session;
  const deployedSupabase = sb.sbConfig();
  const offs = [];

  root.innerHTML = `
    <div class="settings-view concise-settings">

      <section class="card settings-card">
        <h2>${icon('bolt')} الذكاء الاصطناعي</h2>
        <button class="btn btn-ghost btn-sm refresh-providers" hidden>Refresh Server Status</button>
        <p class="card-sub">Use Cloudflare server providers without entering a browser key. A personal key is optional and overrides the server default for your requests. Legacy personal keys require explicit device-storage consent and are never synced.</p>
        <div class="providers-grid" hidden inert>${Object.keys(PROVIDERS).map(keyCard).join('')}</div>
        <div class="settings-row">
          <label class="field-label">تفضيل المزوّد للمسارات القديمة</label><p class="provider-default-note">المحادثات الجديدة تبدأ بـ Auto؛ تقدر تختار موديل خاص داخل المحادثة.</p>
          <div class="settings-inline">
            <select class="inp default-provider" aria-label="Default AI provider">
              <option value="auto" ${s.provider === 'auto' ? 'selected' : ''}>Auto · أبو علي</option>
              ${Object.entries(PROVIDERS).filter(([id,p])=>!p.serverOnly||providerConfigured(id)).map(([id, p]) => `<option value="${id}" ${id === s.provider ? 'selected' : ''}>${p.label}</option>`).join('')}
            </select>
            <select class="inp default-model" aria-label="Default AI model"></select>
          </div>
        </div>
        <div class="settings-row">
          <label class="field-label">Add a custom model ID (for the selected provider)</label>
          <div class="settings-inline">
            <input class="inp custom-model-input" placeholder="e.g. gemini-3.8-flash or any model ID">
            <button class="btn btn-ghost btn-sm custom-model-add">${icon('plus')} Add</button>
          </div>
        </div>
        <div class="settings-toggles">
          <label class="toggle-row"><span>إصلاح أخطاء المعاينة <small>محاولات إصلاح محلية تلقائية؛ مو نشر للمشروع.</small></span><input type="checkbox" class="tg-autofix" ${s.agent?.autoFixPreview ? 'checked' : ''}><i class="switch"></i></label>
        </div>
        <p class="card-note">أبو علي يستخدم أدوات تلقائياً: تعديل موضعي للكود، إصلاح أخطاء المعاينة، قراءة الروابط، ذاكرة دائمة، GitHub، وتحويل الصور إلى واجهات — Groq يختار الأداة المناسبة.</p>
      </section>

      <section class="card settings-card auth-card">
        <div class="auth-brand">${LOGO_SVG}<span>ABU ALI STUDIO</span></div><h1>أهلاً بيك، خلّ نبني شي مميز.</h1><p class="auth-subtitle">Your ideas. An intelligent workspace.<br>مساحتك الذكية للمحادثة والبناء</p>
        <h2>${icon('cloud')} الحساب والمزامنة</h2>
        <p class="card-sub">${runtime.publicMode ? 'Cloudflare manages the project URL and public key. Saved device/account settings cannot override them. ' : ''}Your projects, chats, images and settings sync automatically to your own Supabase project (<code>hqrprutdylqjjhceprxk</code>). Sign in once — everything else is automatic.</p>
        <div class="settings-grid-2">
          <label class="field"><span class="field-label">Project URL</span>
            <input class="inp sb-url" value="${esc(deployedSupabase.url)}" placeholder="https://xxxx.supabase.co" spellcheck="false"></label>
          <label class="field"><span class="field-label">Publishable / anon key</span>
            <input class="inp sb-key" value="${esc(maskKey(deployedSupabase.key))}" placeholder="sb_publishable_… or eyJ…" spellcheck="false"></label>
          <label class="field"><span class="field-label">Email</span>
            <input class="inp sb-email" id="studio-email" name="email" inputmode="email" autocapitalize="none" spellcheck="false" type="email" value="${esc(s.supabase.email)}" placeholder="you@example.com" autocomplete="username"></label>
          <label class="field"><span class="field-label">Password</span>
            <input class="inp sb-pass" id="studio-password" name="password" type="password" placeholder="••••••••" autocomplete="current-password" aria-describedby="auth-feedback"><button type="button" class="password-toggle" aria-controls="studio-password" aria-pressed="false">Show / إظهار</button></label>
        </div>
        <div class="settings-actions">
          <button class="btn btn-gold sb-signin">${icon('cloud')} Sign in</button>
          <button class="btn btn-blue sb-signup">${icon('plus')} Create account</button>
          <button class="btn btn-ghost sb-sync">${icon('sync')} Sync now</button>
          <button class="btn btn-ghost sb-signout" ${sess ? '' : 'hidden'}>${icon('logout')} Sign out</button>
        </div>
        <div id="auth-feedback" class="auth-feedback" role="alert" aria-live="polite"></div><div class="sb-status settings-status"></div>
        <div class="settings-toggles">
          <label class="toggle-row"><span>مزامنة التغييرات تلقائياً</span><input type="checkbox" class="tg-sync" ${s.sync.enabled ? 'checked' : ''}><i class="switch"></i></label>
          <label class="toggle-row"><span>Sync API keys across my devices <small>(stored in your private, RLS-protected row)</small></span><input type="checkbox" class="tg-keys" ${s.sync.syncKeys ? 'checked' : ''}><i class="switch"></i></label>
        </div>
        <p class="card-note">First time? Tap <b>Create account</b> — email confirmation is already disabled on your project, so it works instantly. Your data is protected by row-level security: only your account can read it.</p>
      </section>

      <section class="card settings-card">
        <h2>${icon('github')} Repository preferences</h2>
        <p class="card-sub">Push generated sites to repos automatically. Create a token at <a class="mini-link" href="https://github.com/settings/tokens" target="_blank" rel="noopener">github.com/settings/tokens ↗</a> — classic token with <code>repo</code> scope (add <code>workflow</code>/<code>pages</code> if you like), or a fine-grained token with Contents + Pages + Administration read/write.</p>
        <div class="settings-grid-2">
          <label class="field"><span class="field-label">Personal access token</span>
            <input class="inp gh-token" type="password" value="${esc(maskKey(s.github.token))}" placeholder="github_pat_… or ghp_…" autocomplete="off" spellcheck="false"></label>
          <label class="field"><span class="field-label">Owner (optional — auto-detected)</span>
            <input class="inp gh-owner" value="${esc(s.github.owner)}" placeholder="your-username" spellcheck="false"></label>
        </div>
        <div class="settings-actions">
          <button class="btn btn-blue gh-test">${icon('github')} Test connection</button>
        </div>
        <div class="gh-status settings-status"></div>
        <div class="settings-toggles">
          <label class="toggle-row"><span>Auto-push on save</span><input type="checkbox" class="tg-autopush" ${s.github.autoPush ? 'checked' : ''}><i class="switch"></i></label>
          <label class="toggle-row"><span>Create new repos as private</span><input type="checkbox" class="tg-private" ${s.github.privateRepos ? 'checked' : ''}><i class="switch"></i></label>
        </div>
      </section>

      <section class="card settings-card">
        <h2>${icon('image')} Images &amp; Backup</h2>
        <p class="card-sub">Powered by Pollinations. The free tier works with no key (about one image per 45 seconds); a free key from <a class="mini-link" href="https://enter.pollinations.ai" target="_blank" rel="noopener">enter.pollinations.ai ↗</a> removes limits and unlocks all models.</p>
        <div class="settings-grid-2">
          <label class="field"><span class="field-label">Endpoint</span>
            <select class="inp img-endpoint">
              <option value="gen" ${s.image.endpoint === 'gen' ? 'selected' : ''}>Modern · gen.pollinations.ai (all models)</option>
              <option value="classic" ${s.image.endpoint === 'classic' ? 'selected' : ''}>Classic · image.pollinations.ai (simple free)</option>
            </select></label>
          <label class="field"><span class="field-label">Pollinations key (optional)</span>
            <input class="inp img-key" type="password" value="${esc(maskKey(s.image.key))}" placeholder="pk_… / sk_…" autocomplete="off" spellcheck="false"></label>
          <label class="field"><span class="field-label">Default model</span>
            <select class="inp img-default-model">${imageModels().map((m) => `<option value="${esc(m.id)}" ${m.id === s.image.model ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
          <label class="field"><span class="field-label">Default size</span>
            <select class="inp img-default-size">
              ${['1024x1024', '1280x720', '768x1280', '1536x640'].map((z) => `<option value="${z}" ${z === `${s.image.width}x${s.image.height}` ? 'selected' : ''}>${z.replace('x', ' × ')}</option>`).join('')}
            </select></label>
        </div>
        <div class="settings-toggles">
          <label class="toggle-row"><span>Enhance prompts with AI by default</span><input type="checkbox" class="tg-enhance" ${s.image.enhance ? 'checked' : ''}><i class="switch"></i></label>
        </div>
      </section>

      <section class="card settings-card">
        <h2>${icon('folder')} Data &amp; Backup</h2>
        <p class="card-sub">Everything lives in your browser first, then syncs to Supabase. Export a full JSON backup any time.</p>
        <div class="settings-actions">
          <button class="btn btn-blue data-export">${icon('download')} Export backup</button>
          <button class="btn btn-ghost data-import">${icon('upload')} Import backup</button>
          <button class="btn btn-danger data-clear">${icon('trash')} Clear local data</button>
          <input type="file" class="data-file" accept="application/json" hidden>
        </div>
      </section>

      <section class="card settings-card about-card">
        <h2>${icon('spark')} About</h2>
        <p class="card-sub"><b>أبو علي — Abu Ali Studio</b> v1.0 — وكيلك الذكي الموحّد. Groq هو المحرك الأساسي الذي يخطط ويوزّع المهام تلقائياً: Gemini / OpenRouter للمواقع والأكواد المعقدة، ومولّد الصور للصور. استوديو خاص لمستخدم واحد: محادثة، بناء مواقع بمعاينة حية، وتوليد صور. Dark mode, gold &amp; neon-blue. Built to run anywhere: <code>npm start</code> and open the page.</p>
        <p class="card-note">Public mode: AI calls use the authenticated server proxy. Server keys never enter this browser. Personal keys are local by default; enable key sync only if you understand the risks.</p>
      </section>
    </div>`;

  const authCard=root.querySelector('.auth-card');
  const settingsView=root.querySelector('.settings-view');
  if (!sess && accountOnly) settingsView.classList.add('signed-out');
  const configFields=authCard.querySelector('.settings-grid-2');
  const advanced=document.createElement('details');advanced.className='advanced-connection';advanced.innerHTML='<summary>الربط اليدوي المتقدم</summary>';
  [...configFields.children].slice(0,2).forEach(el=>advanced.append(el));authCard.append(advanced);
  const githubCard=root.querySelector('.gh-token').closest('section');
  const ghAdvanced=document.createElement('details');ghAdvanced.className='advanced-connection';ghAdvanced.innerHTML='<summary>الربط اليدوي المتقدم</summary>';
  githubCard.insertBefore(ghAdvanced,githubCard.querySelector('.settings-grid-2'));
  ['.settings-grid-2','.settings-actions','.gh-status'].forEach(selector=>ghAdvanced.append(githubCard.querySelector(selector)));
  const connections=document.createElement('section');connections.className='connection-cards';settingsView.insertBefore(connections,githubCard);
  connections.innerHTML='<p>إدارة GitHub وSupabase وCloudflare لهذه المحادثة من أيقونة «اتصالات المحادثة» داخل شريط الكتابة.</p>';
  const loginForm=document.createElement('form');loginForm.className='studio-login-form';loginForm.noValidate=true;loginForm.autocomplete='on';
  configFields.before(loginForm);loginForm.append(configFields,authCard.querySelector('.settings-actions'));
  loginForm.querySelectorAll('button').forEach(button=>button.type='button');
  loginForm.addEventListener('submit',e=>{e.preventDefault();void doAuth('signin');});
  loginForm.querySelector('.sb-signin').type='submit';
  const feedback=root.querySelector('.auth-feedback');
  root.querySelector('.password-toggle').addEventListener('click',e=>{const input=root.querySelector('.sb-pass');const show=input.type==='password';input.type=show?'text':'password';e.currentTarget.textContent=show?'Hide / إخفاء':'Show / إظهار';e.currentTarget.setAttribute('aria-pressed',String(show));});
  // Keep masked legacy provider controls inert for compatibility, without
  // exposing developer setup in the user-facing Settings surface.
  const customEditor=root.querySelector('.custom-model-input').closest('.settings-row');customEditor.hidden=true;customEditor.setAttribute('inert','');
  root.querySelectorAll('.card-sub,.card-note,.auth-brand,.auth-card h1,.auth-subtitle').forEach(el=>el.remove());
  root.querySelector('.about-card').insertAdjacentHTML('beforeend','<p class="about-summary"><bdi>Abu Ali Studio</bdi> · محادثة وبناء وصور بمساعدة الذكاء الاصطناعي.</p>');
  advanced.append(root.querySelector('.tg-keys').closest('.toggle-row'));
  offs.push(mountMigrationPanel(root.querySelector('.settings-view')));
  const connectorGroup=document.createElement('section');connectorGroup.className='card settings-card connector-group';
  connectorGroup.innerHTML='<h2>Connectors <small dir="rtl">الربط</small></h2>';connections.before(connectorGroup);connectorGroup.append(connections,githubCard);
  const imageCard=root.querySelector('.img-default-model').closest('section');
  const imageAdvanced=document.createElement('details');imageAdvanced.className='advanced-connection';imageAdvanced.innerHTML='<summary>Advanced image options</summary>';
  ['.img-endpoint','.img-key'].forEach(selector=>imageAdvanced.append(root.querySelector(selector).closest('.field')));imageCard.append(imageAdvanced);
  const backupCard=root.querySelector('.data-export').closest('section');
  backupCard.querySelector('h2').innerHTML=icon('folder')+' البيانات والنسخ الاحتياطي';
  backupCard.querySelector('h2').insertAdjacentHTML('afterend','<p class="settings-section-description" dir="rtl">صدّر نسخة أو استورد نسخة سابقة. مسح البيانات المحلية ما يحذف بيانات السحابة.</p>');
  const danger=document.createElement('details');danger.className='settings-danger';danger.innerHTML='<summary>إدارة بيانات هذا الجهاز</summary>';danger.append(root.querySelector('.data-clear'));backupCard.append(danger);
  imageCard.querySelector('h2').innerHTML=icon('image')+' تفضيلات الصور';
  const appearance=document.createElement('section');appearance.className='card settings-card appearance-card';
  appearance.innerHTML='<h2>المظهر</h2><div class="theme-choices" role="group" aria-label="Color theme"><button class="btn" data-theme-choice="dark">Dark · داكن</button><button class="btn" data-theme-choice="light">Light · فاتح</button></div><button class="btn back-to-chat">العودة للدردشة</button>';
  settingsView.prepend(appearance);
  const heading=document.createElement('header');heading.className='settings-page-heading';heading.innerHTML='<span class="studio-kicker">PREFERENCES</span><h1>إعداداتك، على طريقتك</h1><p>المظهر وتفضيلات العمل، بمكان واحد. حسابك بأسفل قائمة المحادثات.</p>';settingsView.prepend(heading);
  const themeButtons=appearance.querySelectorAll('[data-theme-choice]');
  const updateTheme=()=>themeButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeChoice===currentTheme())));
  themeButtons.forEach(b=>b.onclick=()=>{setTheme(b.dataset.themeChoice);updateTheme();});updateTheme();
  appearance.querySelector('.back-to-chat').onclick=()=>window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));
  const extras=document.createElement('details');extras.className='settings-extras';extras.innerHTML='<summary>إعدادات متقدمة · Advanced</summary>';
  settingsView.append(extras);extras.append(githubCard,root.querySelector('.about-card'),root.querySelector('.migration-panel'));
  settingsView.insertBefore(imageCard,extras);settingsView.insertBefore(backupCard,extras);
  const aiCard=root.querySelector('.tg-autofix').closest('section');
  const aiAdvanced=document.createElement('details');aiAdvanced.className='advanced-connection';aiAdvanced.innerHTML='<summary>تفضيلات المسارات القديمة · Advanced AI</summary>';
  aiAdvanced.append(root.querySelector('.default-provider').closest('.settings-row'));aiCard.append(aiAdvanced);
  aiCard.querySelector('h2').insertAdjacentHTML('afterend','<p class="settings-section-description" dir="rtl">المحادثات الجديدة تبدأ بوضع Auto. تختار وضع المحادثة من داخلها.</p>');
  connectorGroup.querySelector('h2').textContent='اتصالات المحادثة';
  // No duplicate OAuth CTA: connection status cards own Connect/Switch actions.


  const updateProviderBadges = () => root.querySelectorAll('.provider-card').forEach(card => {
    const id = card.dataset.provider;
    card.querySelector('.provider-status').innerHTML = `<span class="${providerConfigured(id) ? 'ok-dot' : 'muted-dot'}"></span> ${esc(providerStatusLabel(id))}`;
  });
  offs.push(on('providers', updateProviderBadges));
  root.querySelector('.refresh-providers').addEventListener('click', () => refreshProviderStatus());

  const legacyNote=document.createElement('p');legacyNote.className='legacy-secret-boundary';legacyNote.dir='rtl';legacyNote.textContent='أبو علي: أسرار OAuth ومزوّدي السيرفر تبقى بالسيرفر. المفاتيح القديمة الموجودة لم تُحذف؛ أي مفتاح يدوي جديد يحتاج موافقة لحفظه على هذا الجهاز. مزامنة الأسرار متوقفة حتى لو كان syncKeys مفعّلاً سابقاً؛ صف app القديم بالسحابة لا يُعدَّل تلقائياً.';advanced.prepend(legacyNote);
  const keySync=root.querySelector('.tg-keys');keySync.disabled=true;keySync.checked=false;keySync.closest('.toggle-row').querySelector('span').textContent='مزامنة الأسرار القديمة متوقفة — الإعدادات غير السرية فقط';
  async function saveLegacy(patch){const epoch=sessionEpoch,workspace=activeWorkspaceId();const approved=await confirmModal('أبو علي: هذا مسار يدوي قديم. سيتم حفظ المفتاح بنص قابل للقراءة في تخزين هذا الجهاز، وليس في خزنة السيرفر، ولن تتم مزامنته للسحابة. هل توافق؟',{title:'حفظ مفتاح محلي قديم',confirmLabel:'أوافق على الحفظ بهذا الجهاز'});if(!approved||epoch!==sessionEpoch||workspace!==activeWorkspaceId())return false;setSettings(patch,{legacyConsent:true});return true;}
  /* ---------- provider keys ---------- */
  root.querySelectorAll('.provider-card').forEach((card) => {
    const id = card.dataset.provider;
    const input = card.querySelector('.provider-key');
    const status = card.querySelector('.provider-status');
    input.addEventListener('change', async () => {
      if (input.value.startsWith('••••')) return;
      await saveLegacy({ keys: { [id]: input.value.trim() } });
      input.value = maskKey(state.settings.keys[id]);
      updateProviderBadges();
    });
    card.querySelector('.key-eye').addEventListener('click', () => {
      input.value = maskKey(state.settings.keys[id]);
      input.type = 'text'; // Never reveal the saved key.
    });
    card.querySelector('.key-test').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      status.innerHTML = '<span class="spinner"></span> Testing…';
      try {
        const msg = await testProvider(id, state.settings.keys[id]);
        status.innerHTML = `<span class="ok-dot"></span> ${esc(msg)}`;
      } catch (err) {
        status.innerHTML = `<span class="err-dot"></span> ${esc(safeError(err))}`;
      } finally { btn.disabled = false; }
    });
  });

  /* ---------- default provider/model ---------- */
  const defProvider = root.querySelector('.default-provider');
  const defModel = root.querySelector('.default-model');
  function fillModels() {
    const p = defProvider.value;
    if (p === 'auto') {
      defModel.innerHTML = '<option value="auto" selected>أبو علي يختار المحرك تلقائياً</option>';
      return;
    }
    const models = modelsFor(p);
    const current = p === s.provider ? s.model : models[0]?.id;
    defModel.innerHTML = models.map((m) => `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.label)}</option>`).join('')
      + (current && !models.some((m) => m.id === current) ? `<option value="${esc(current)}" selected>${esc(current)}</option>` : '');
  }
  fillModels();
  defProvider.addEventListener('change', () => {
    fillModels();
    setSettings({ provider: defProvider.value, model: defModel.value });
  });
  defModel.addEventListener('change', () => setSettings({ provider: defProvider.value, model: defModel.value }));
  root.querySelector('.custom-model-add').addEventListener('click', () => {
    const input = root.querySelector('.custom-model-input');
    const id = input.value.trim();
    if (!id) return;
    const p = defProvider.value;
    const list = [...(state.settings.customModels[p] || [])];
    if (!list.includes(id)) list.push(id);
    setSettings({ customModels: { [p]: list }, provider: p, model: id });
    input.value = '';
    fillModels();
    defModel.value = id;
    toast(`Custom model added: ${id}`, 'success');
  });

  /* ---------- supabase ---------- */
  const sbUrl = root.querySelector('.sb-url');
  const sbKey = root.querySelector('.sb-key');
  const sbEmail = root.querySelector('.sb-email');
  if (runtime.publicMode) { sbUrl.readOnly = true; sbKey.readOnly = true; }
  const sbPass = root.querySelector('.sb-pass');
  const sbStatus = root.querySelector('.sb-status');
  const signoutBtn = root.querySelector('.sb-signout');

  function renderSbStatus(syncState) {
    const session = state.session;
    signoutBtn.hidden = !session;
    [sbEmail.closest('.field'),sbPass.closest('.field'),root.querySelector('.sb-signin'),root.querySelector('.sb-signup')].forEach(el=>el.hidden=!!session);
    root.querySelector('.sb-sync').hidden=!session;
    if (session) {
      const syncTxt = syncState?.status === 'syncing' ? 'syncing…'
        : syncState?.status === 'error' ? `sync error: ${esc(syncState.error || '')}`
        : meta.lastSyncAt ? `synced ${timeAgo(meta.lastSyncAt)}` : 'connected';
      sbStatus.innerHTML = `<span class="ok-dot"></span> Signed in as <bdi>${esc(session.user?.email || '')}</bdi> · ${syncTxt}`;
    } else if (sb.sbReady()) {
      sbStatus.innerHTML = '<span class="muted-dot"></span> Configured — sign in or create your account to start syncing.';
    } else {
      sbStatus.innerHTML = '<span class="muted-dot"></span> Not connected — local-only mode. Everything still saves on this device.';
    }
  }
  renderSbStatus();
  offs.push(on('sync', renderSbStatus));
  offs.push(on('session', () => renderSbStatus()));

  function persistSbFields() {
    setSettings({ supabase: runtime.publicMode ? { email: sbEmail.value.trim() } : { url: sbUrl.value.trim(), anonKey: sbKey.value.startsWith('••••') ? state.settings.supabase.anonKey : sbKey.value.trim(), email: sbEmail.value.trim() } });
  }
  [sbUrl, sbKey, sbEmail].forEach((el) => el.addEventListener('change', persistSbFields));

  async function doAuth(kind) {
    persistSbFields();
    const email = sbEmail.value.trim();
    const pass = sbPass.value;
    feedback.textContent='';sbEmail.removeAttribute('aria-invalid');sbPass.removeAttribute('aria-invalid');
    if (!email || !sbEmail.validity.valid || !pass) { feedback.textContent='Enter a valid email and password. / أدخل بريد صحيح وكلمة المرور.';sbEmail.setAttribute('aria-invalid',String(!email||!sbEmail.validity.valid));sbPass.setAttribute('aria-invalid',String(!pass));return; }
    if (kind === 'signup' && pass.length < 6) { feedback.textContent='Password must be at least 6 characters. / كلمة المرور 6 أحرف على الأقل.'; return; }
    if (!runtime.publicMode && !sb.sbReady()) { toast('Enter the project URL and key first', 'error'); return; }
    const btn = root.querySelector(kind === 'signup' ? '.sb-signup' : '.sb-signin');
    btn.disabled = true;
    try {
      const session = kind === 'signup' ? await sb.signUp(email, pass) : await sb.signIn(email, pass);
      sbPass.value = '';
      toast(`Connected as ${session.user.email} — syncing everything now ☁️`, 'success');
      syncNow('signin');
    } catch (err) {
      const hint = /invalid login/i.test(err.message) ? ' — if this is your first time, tap “Create account”.' : '';
      feedback.textContent=safeError(err)+hint;
      toast(err.message + hint, 'error', 6500);
    } finally { btn.disabled = false; }
  }
  // Sign-in is handled through the form submit event for password managers.
  root.querySelector('.sb-signup').addEventListener('click', () => doAuth('signup'));

  root.querySelector('.sb-sync').addEventListener('click', async () => {
    if (!state.session) { toast('Sign in first to sync', 'info'); return; }
    await syncNow('manual');
    toast(meta.lastSyncAt ? 'Sync complete ✓' : 'Sync finished with errors — check the status pill', meta.lastSyncAt ? 'success' : 'warn');
  });
  signoutBtn.addEventListener('click', async () => {
    await sb.signOut();
    toast('Signed out — local data stays on this device', 'info');
  });
  root.querySelector('.tg-autofix')?.addEventListener('change', (e) => setSettings({ agent: { autoFixPreview: e.target.checked } }));
  root.querySelector('.tg-sync').addEventListener('change', (e) => setSettings({ sync: { enabled: e.target.checked } }));
  // Legacy syncKeys is retained for compatibility but never authorizes secret sync.

  /* ---------- github ---------- */
  if (runtime.githubOAuth) {
    const button = document.createElement('button');
    button.hidden = true; button.className = 'btn btn-blue'; button.textContent = 'Connect GitHub securely (OAuth)';
    githubCard.insertBefore(button,ghAdvanced);
    button.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('studio:oauth', { detail: { provider: 'github' } }));
    });
  }

  const ghToken = root.querySelector('.gh-token');
  const ghOwner = root.querySelector('.gh-owner');
  const ghStatus = root.querySelector('.gh-status');
  ghToken.addEventListener('change', async () => {if(!ghToken.value.startsWith('••••'))await saveLegacy({github:{token:ghToken.value.trim()}});ghToken.value=maskKey(state.settings.github.token);});
  ghOwner.addEventListener('change', () => setSettings({ github: { owner: ghOwner.value.trim() } }));
  root.querySelector('.gh-test').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    ghStatus.innerHTML = '<span class="spinner"></span> Checking…';
    try {
      setSettings({ github: { token: state.settings.github.token, owner: ghOwner.value.trim() } });
      const u = await testGitHub();
      ghStatus.innerHTML = `<span class="ok-dot"></span> Connected as <b>@${esc(u.login)}</b>${u.name ? ` (${esc(u.name)})` : ''}`;
      if (!ghOwner.value.trim()) { ghOwner.value = u.login; setSettings({ github: { owner: u.login } }); }
    } catch (err) {
      ghStatus.innerHTML = `<span class="err-dot"></span> ${esc(safeError(err))}`;
    } finally { btn.disabled = false; }
  });
  root.querySelector('.tg-autopush').addEventListener('change', (e) => setSettings({ github: { autoPush: e.target.checked } }));
  root.querySelector('.tg-private').addEventListener('change', (e) => setSettings({ github: { privateRepos: e.target.checked } }));

  /* ---------- image settings ---------- */
  root.querySelector('.img-endpoint').addEventListener('change', (e) => setSettings({ image: { endpoint: e.target.value } }));
  root.querySelector('.img-key').addEventListener('change',async e=>{if(!e.target.value.startsWith('••••'))await saveLegacy({image:{key:e.target.value.trim()}});e.target.value=maskKey(state.settings.image.key);});
  root.querySelector('.img-default-model').addEventListener('change', (e) => setSettings({ image: { model: e.target.value } }));
  root.querySelector('.img-default-size').addEventListener('change', (e) => {
    const [w, h] = e.target.value.split('x').map(Number);
    setSettings({ image: { width: w, height: h } });
  });
  root.querySelector('.tg-enhance').addEventListener('change', (e) => setSettings({ image: { enhance: e.target.checked } }));

  /* ---------- data ---------- */
  root.querySelector('.data-export').addEventListener('click', () => {
    const backup = {
      app: 'abu-ali-studio', version: 1, exported_at: new Date().toISOString(),
      settings: stripSecrets(state.settings),
      conversations: state.conversations, messages: state.messages,
      projects: state.projects, images: state.images,
    };
    downloadText(JSON.stringify(backup, null, 2), `abu-ali-studio-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    toast('Backup exported', 'success');
  });
  const fileInput = root.querySelector('.data-file');
  root.querySelector('.data-import').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'abu-ali-studio') throw new Error('Not an Abu Ali Studio backup file.');
      if (await confirmModal('Import this backup? It merges into your current data (imported rows win) and syncs to the cloud.', { title: 'Import backup', danger: false, confirmLabel: 'Import' })) {
        replaceAll(data);
        toast('Backup imported ✓', 'success');
        syncNow('import');
      }
    } catch (err) { toast(err.message, 'error', 6000); }
  });
  root.querySelector('.data-clear').addEventListener('click', async () => {
    if (await confirmModal('Erase this account’s local data (chats, projects, images, settings, session)? Cloud data in Supabase is NOT deleted. This cannot be undone.', { confirmLabel: 'Erase everything' })) {
      clearLocalAccount();
      localStorage.removeItem('abu-ali-studio:models');
      location.reload();
    }
  });

  // One shared account implementation, but separate user-facing destinations.
  // Hidden sections stay inert so legacy handlers retain their scoped references.
  settingsView.classList.toggle('account-view',accountOnly);
  for(const section of settingsView.children){
    const visible=section===heading || (accountOnly?section===authCard:section!==authCard);
    if(!visible){section.hidden=true;section.setAttribute('inert','');}
  }
  if(accountOnly){
    heading.innerHTML='<span class="studio-kicker">YOUR ACCOUNT</span><h1>حسابك ومساحتك</h1><p>تسجيل الدخول والمزامنة وإدارة الحساب.</p><button class="btn account-back">العودة للدردشة</button>';
    heading.querySelector('.account-back').onclick=()=>window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));
    authCard.querySelector('h2').insertAdjacentHTML('afterend','<p class="settings-section-description" dir="rtl">سجّل دخولك لمزامنة محادثاتك ومشاريعك. إعدادات ربط الموقع يديرها مسؤول النشر.</p>');
  }

  return () => offs.forEach((off) => off());
}
