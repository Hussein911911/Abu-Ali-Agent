import {freshChatWorkspace} from './store.js';
import './oauth-bridge.js';
import { loadServerConfig } from './runtime-config.js';
import { refreshProviderStatus, resetProviderStatus } from './provider-access.js';
import { runtime } from './security.js';
/**
 * Abu Ali Studio — app shell & bootstrap.
 */
import { state, load, on, setUI, setSettings, setSession, flushSave } from './store.js';
import { esc, timeAgo } from './util.js';
import { icon, LOGO_SVG } from './icons.js';
import { toast } from './ui.js';
import * as sync from './sync.js';
import { renderChatView } from './chat.js';
import {initTheme} from './theme.js';

import { renderSettingsView } from './settings.js';
import {openGuestAuth,completeGuestAuth,closeGuestAuth} from './guest-auth.js';
import { renderAccountView } from './account-view.js';

const TABS = [
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

const VIEWS = {
  chat: renderChatView,
  settings: renderSettingsView,
  account: renderAccountView,
};

let currentCleanup = null;
let currentTab = null;
let lastSyncState = { status: 'local' };

function renderNav() {
  const tabs = document.getElementById('tabs');
  const bottom = document.getElementById('bottom-nav');
  const html = (t, cls) => `<button class="${cls} ${currentTab === t.id ? 'active' : ''}" data-tab="${t.id}">${icon(t.icon)}<span>${t.label}</span></button>`;
  tabs.innerHTML = TABS.map((t) => html(t, 'tab-btn')).join('');
  bottom.innerHTML = TABS.map((t) => html(t, 'bottom-btn')).join('');
  document.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => switchTab(b.dataset.tab)));
}

export function switchTab(tab) {
  if(tab==='builder'||tab==='images'){const artifact=tab==='builder';if(currentTab==='chat'){if(artifact)window.dispatchEvent(new CustomEvent('studio:workspace-panel',{detail:state.ui.stagePane||'preview'}));return;}tab='chat';}
  if (!VIEWS[tab]) tab = 'chat';
  currentCleanup?.();
  currentCleanup = null;
  currentTab = tab;
  window.dispatchEvent(new CustomEvent('studio:mode',{detail:tab}));
  setUI({ tab });
  renderNav();
  const view = document.getElementById('view');
  view.innerHTML = '';
  view.removeAttribute('aria-busy');
  view.dataset.view = tab;
  try {
    currentCleanup = VIEWS[tab](view) || null;
  } catch (e) {
    console.error(`[app] failed to render ${tab}`, '[details suppressed]');
    view.innerHTML = `<div class="view-error">${icon('alert')}<p>Something went wrong rendering this view.</p><small>أبو علي: تعذّر عرض الصفحة. حدّث الصفحة وحاول مجدداً.</small></div>`;
  }
}

function renderSyncPill() {
  const pill = document.getElementById('sync-pill');
  if (!pill) return;
  const s = lastSyncState;
  const signedIn = !!state.session;
  let cls = 'local'; let ic = 'cloudOff'; let text = 'Local only';
  if (!signedIn) { cls = 'local'; ic = 'cloudOff'; text = 'Sign in to sync'; }
  else if (s.status === 'syncing') { cls = 'syncing'; ic = 'sync'; text = 'Syncing…'; }
  else if (s.status === 'error') { cls = 'error'; ic = 'alert'; text = 'Sync error'; }
  else { cls = 'synced'; ic = 'cloud'; text = s.at ? `Synced ${timeAgo(s.at)}` : 'Synced'; }
  pill.className = `sync-pill ${cls}`;
  pill.innerHTML = `${icon(ic)}<span class="sync-pill-text">${esc(text)}</span>`;
  pill.title = s.status === 'error'
    ? 'تعذّرت المزامنة — اضغط للمحاولة مجدداً'
    : signedIn ? 'Cloud sync active — click to sync now' : 'Connect Supabase in Settings to sync across devices';
}

async function applyServerConfig() {
  if (runtime.publicMode) {
    // Never silently replace deployment config with static/local/account values.
    try { await loadServerConfig(); }
    catch { runtime.serverSupabase = Object.freeze({ url: '', key: '' }); }
    return;
  }
  // Two bootstrap sources, tried in order:
  //  1. api/config  — the local Node server (reads git-ignored data/config.json)
  //  2. config.json — static file shipped with the app (Cloudflare Pages / any
  //     static host). Contains only the public Supabase URL + publishable key.
  for (const source of ['api/config', 'config.json']) {
    try {
      const res = await fetch(source);
      if (!res.ok) continue;
      const ct = res.headers.get('Content-Type') || '';
      if (!/json/i.test(ct)) continue; // SPA fallback HTML → not a config
      const cfg = await res.json();
      Object.assign(runtime, { publicMode: !!cfg.publicMode, githubOAuth: !!cfg.githubOAuth });
      const patch = {};
      if (cfg.supabaseUrl && (cfg.publicMode || !state.settings.supabase.url)) patch.url = cfg.supabaseUrl;
      if (cfg.supabaseKey && (cfg.publicMode || !state.settings.supabase.anonKey)) patch.anonKey = cfg.supabaseKey;
      if (Object.keys(patch).length) setSettings({ supabase: patch });
      if (cfg.publicMode || cfg.supabaseUrl) return; // found a real config source
    } catch { /* try the next source */ }
  }
}

async function boot() {
  initTheme();
  load();
  await applyServerConfig();
  if (runtime.publicMode && !state.session) setSession(null, true);
  // A launch is a fresh workspace, not a request to reopen saved history.
  // Preserve saved rows/account configuration, but never inherit an active project.
  // No empty conversation is created until the first message is sent.
  freshChatWorkspace({notify:false});
  void refreshProviderStatus();
  window.addEventListener('storage', e => { if (e.key === 'abu-ali-studio:session') location.reload(); });

  document.getElementById('brand-mark').innerHTML = LOGO_SVG;
  document.getElementById('btn-settings').innerHTML = icon('gear');
  document.getElementById('btn-settings').addEventListener('click', () => switchTab('settings'));
  document.getElementById('sync-pill').addEventListener('click', () => {
    if (state.session) sync.syncNow('manual');
    else switchTab('account');
  });

  on('sync', (s) => { lastSyncState = s; renderSyncPill(); });
  on('workspace', () => switchTab('chat'));
  let activeOwner=state.session?.user?.id;
  on('session', () => {
    const owner=state.session?.user?.id;
    const draft=owner&&!activeOwner?completeGuestAuth():null;
    if(!draft)closeGuestAuth();
    if(owner&&owner!==activeOwner)freshChatWorkspace({notify:false});
    activeOwner=owner;resetProviderStatus();renderSyncPill();switchTab(draft?'chat':'account');
    if(draft){const input=document.querySelector('.composer-input');if(input){input.value=draft.text;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();}if(draft.text)toast('أبو علي: رجّعت مسودتك؛ راجعها واضغط إرسال حتى نكمل.','info');}
    void refreshProviderStatus();
  });
  setInterval(renderSyncPill, 30_000);

  window.addEventListener('studio:auth',e=>openGuestAuth({mode:e.detail?.mode,text:document.querySelector('.composer-input')?.value||''}));
  on('workspace',closeGuestAuth);
  window.addEventListener('studio:navigate', (e) => {closeGuestAuth();switchTab(e.detail);});
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key >= '1' && e.key <= '4') {
      e.preventDefault();
      switchTab(TABS[Number(e.key) - 1].id);
    }
  });
  // Storage pressure is handled silently by the store (pruning / memory mode);
  // surface at most one gentle, non-blocking notice per mode.
  const persistNotified = new Set();
  on('persist-mode', ({ mode }) => {
    if (mode === 'ok') { persistNotified.clear(); return; }
    if (persistNotified.has(mode)) return;
    persistNotified.add(mode);
    toast(mode === 'pruned'
      ? 'Local cache is full — older history was trimmed to keep things running. Your work still syncs to the cloud.'
      : 'Local storage is unavailable — running in memory for now. Sign in to keep everything synced.', 'info', 6000);
  });

  sync.init();
  switchTab(state.ui.tab || 'chat');
  renderSyncPill();

  // Debug / power-user handle.
  window.studio = { state, switchTab, sync, flushSave };
}

boot().catch(()=>{const view=document.getElementById('view');view.removeAttribute('aria-busy');view.innerHTML='<p class="view-error" role="alert">أبو علي: تعذّر التحميل. حدّث الصفحة وحاول مجدداً.</p>';});
