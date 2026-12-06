/** Temporary owner-authorized migration. Secrets stay in memory, never in logs or app messages. */
import { state, sessionEpoch, on, meta, emit, flushSave } from './store.js';
import { ensureFreshToken, rest } from './supabase.js';
import { CONNECTOR_CATALOG } from './connectors.js';
import { confirmModal, toast } from './ui.js';
import { copyText } from './util.js';

const LEGACY = ['abu-ali-studio:v1', 'abu-ali-studio:v1:public-guest'];
const assertUser = (uid, epoch) => {
  if (!uid || state.session?.user?.id !== uid || sessionEpoch !== epoch) throw new Error('Session changed');
};
export async function authorizeMigration() {
  const epoch = sessionEpoch;
  const session = await ensureFreshToken();
  const uid = session.user?.id;
  assertUser(uid, epoch);
  const res = await fetch('/api/migration/authorize', {
    method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` },
    cache: 'no-store', signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error('Migration unavailable');
  const permission = await res.json();
  assertUser(uid, epoch);
  if (!permission.authorized || permission.userId !== uid || !Number.isFinite(Date.parse(permission.expiresAt)) || Date.parse(permission.expiresAt) <= Date.now()) throw new Error('Migration unavailable');
  return { uid, epoch, expiresAt: Date.parse(permission.expiresAt) };
}
export function localMigrationSources(storage, uid) {
  const result = [];
  for (const key of [...LEGACY, `abu-ali-studio:v1:user:${uid}`]) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const snapshot = JSON.parse(raw);
      // Never read a legacy snapshot explicitly owned by a different account.
      if (snapshot.session?.user?.id && snapshot.session.user.id !== uid) continue;
      if (snapshot.settings) result.push({ label: key, settings: snapshot.settings, projects: snapshot.projects || [] });
    } catch { /* Malformed/unavailable storage is not logged. */ }
  }
  return result;
}
/** Serialize allowlisted service fields only: never Supabase sessions, passwords, or OAuth cookies. */
export function migrationEnv(sources) {
  const values = new Map();
  const add = (key, value) => {
    if (typeof value !== 'string' || !value || value.startsWith('••••') || value.length > 32768) return;
    const existing = values.get(key) || [];
    if (!existing.includes(value)) { existing.push(value); values.set(key, existing); }
  };
  for (const { settings: s, projects = [] } of sources.filter(source => source?.settings && typeof source.settings === 'object')) {
    for (const p of ['groq', 'gemini', 'openrouter']) add(`${p.toUpperCase()}_API_KEY`, s.keys?.[p]);
    add('SUPABASE_URL', s.supabase?.url); add('SUPABASE_ANON_KEY', s.supabase?.anonKey);
    add('GITHUB_TOKEN', s.github?.token); add('GITHUB_OWNER', s.github?.owner); add('GITHUB_REPO', s.github?.repo);
    add('POLLINATIONS_API_KEY', s.image?.key);
    for (const p of (Array.isArray(projects) ? projects : [])) add('GITHUB_REPO', p.github_repo);
    for (const [index, p] of (Array.isArray(s.connectors?.profiles) ? s.connectors.profiles : []).entries()) {
      const cat = CONNECTOR_CATALOG[p.type];
      if (!cat) continue;
      const prefix = `CONNECTOR_${p.type.toUpperCase()}_${index + 1}`;
      for (const f of cat.fields) {
        if (f.key === 'name' || f.key === 'capabilities') continue;
        const key = f.key.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
        add(`${prefix}_${key}`, f.secret ? p.secrets?.[f.key] : p.config?.[f.key]);
      }
    }
  }
  const lines = ['# PRIVATE migration export — do not commit, share, log, or source/eval this file.',
    '# First value wins. ALTERNATIVE_* values are conflicts to review, not additional active keys.',
    '# Only GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, SUPABASE_URL and SUPABASE_ANON_KEY',
    '# below are consumed directly by the current server. Other fields are migration reference only.',
    '# GitHub OAuth CLIENT_ID/CLIENT_SECRET and SESSION_SECRET cannot be recovered from saved PATs.'];
  for (const [key, entries] of values) entries.forEach((value, i) => lines.push(`${i ? `ALTERNATIVE_${i + 1}_` : ''}${key}=${JSON.stringify(value)}`));
  return lines.join('\n');
}
export function stripLocalCredentials(settings) {
  const s = JSON.parse(JSON.stringify(settings));
  s.keys = { groq: '', gemini: '', openrouter: '' };
  if (s.github) s.github.token = '';
  if (s.image) s.image.key = '';
  if (s.sync) s.sync.syncKeys = false;
  for (const p of s.connectors?.profiles || []) {
    p.secrets = {};
    for (const f of CONNECTOR_CATALOG[p.type]?.fields || []) if (f.sensitive && p.config) p.config[f.key] = '';
  }
  return s;
}
export function purgeLocalMigrationKeys(storage, uid) {
  // Transform just known snapshots, never clear all storage or inspect other users' partitions.
  for (const key of [...LEGACY, `abu-ali-studio:v1:user:${uid}`]) {
    const raw = storage.getItem(key);
    if (!raw) continue;
    let snapshot;
    try { snapshot = JSON.parse(raw); } catch { continue; }
    if (snapshot.session?.user?.id && snapshot.session.user.id !== uid) continue;
    if (snapshot.settings) snapshot.settings = stripLocalCredentials(snapshot.settings);
    snapshot.session = null; // obsolete snapshot auth only, NOT the active auth pointer
    storage.setItem(key, JSON.stringify(snapshot));
  }
}
export function mountMigrationPanel(container) {
  let destroyed = false, timer, busy = false;
  const panel = document.createElement('section');
  panel.className = 'card settings-card migration-panel'; panel.hidden = true;
  panel.innerHTML = `<h2>Export Existing Keys (.env) for Cloudflare</h2>
    <p>Temporary owner-only migration. Reads this account’s saved settings and this trusted browser’s legacy snapshots only after confirmation. Never reads Cloudflare server secrets.</p>
    <p>Use a private device: unowned legacy browser data has no provable user attribution. Do not share screenshots or commit the export. Display clears after two minutes. Clipboard contents must be cleared manually.</p>
    <button class="btn btn-gold migration-reveal">Reveal &amp; Copy .env for Cloudflare Migration</button>
    <div class="migration-output" hidden><textarea class="inp migration-env" readonly spellcheck="false" autocomplete="off" aria-label="Private migration environment values" style="width:100%;min-height:240px;font-family:monospace;direction:ltr"></textarea>
    <button class="btn btn-blue migration-copy">Copy .env</button> <button class="btn btn-ghost migration-hide">Hide &amp; clear</button></div>
    <p class="migration-status" role="status"></p>
    <button class="btn btn-danger migration-purge">Purge Local Legacy Keys After Migration</button>
    <p>Purge keeps chats/projects and public Supabase URL/anon configuration. It does not delete cloud keys, other users’ data, active login tokens or your clipboard. Disable this helper on Cloudflare when finished.</p>`;
  container.appendChild(panel);
  const output = panel.querySelector('.migration-output');
  const text = panel.querySelector('.migration-env');
  const status = panel.querySelector('.migration-status');
  const clear = () => { clearTimeout(timer); text.value = ''; output.hidden = true; };
  const valid = grant => { assertUser(grant.uid, grant.epoch); if (Date.now() >= grant.expiresAt || destroyed || document.hidden) throw new Error('View closed'); };
  const off = on('session', () => { clear(); panel.hidden = true; });
  const onVisibility = () => { if (document.hidden) clear(); };
  document.addEventListener('visibilitychange', onVisibility);
  authorizeMigration().then(grant => { valid(grant); panel.hidden = false; }).catch(() => {});
  panel.querySelector('.migration-hide').onclick = clear;
  panel.querySelector('.migration-reveal').onclick = async () => {
    if (busy) return; busy = true; clear();
    try {
      const grant = await authorizeMigration(); valid(grant);
      if (!await confirmModal('Reveal your saved credentials from this trusted browser and your authenticated Supabase settings row? Anyone viewing this screen can read them. Never paste the export into chat. Continue?', { title: 'Private owner migration', confirmLabel: 'Reveal my keys' })) return;
      valid(grant);
      const permission = await authorizeMigration(); valid(permission);
      status.textContent = 'Reading your saved settings…';
      // Query only this user's app row. RLS remains the remote security boundary.
      let rows = [], cloudAvailable = true;
      try {
        rows = await rest('settings', { query: `?select=user_id,key,value&user_id=eq.${encodeURIComponent(grant.uid)}&key=eq.app&limit=1` });
      } catch { cloudAvailable = false; }
      valid(grant);
      const remote = (Array.isArray(rows) ? rows : []).find(row => row.user_id === grant.uid && row.key === 'app');
      const sources = [{ settings: state.settings, projects: state.projects }, ...(remote ? [{ settings: remote.value }] : []), ...localMigrationSources(localStorage, grant.uid)];
      text.value = migrationEnv(sources); output.hidden = false;
      status.textContent = (cloudAvailable ? 'Ready. ' : 'Cloud settings could not be read; this export contains LOCAL values only. ') + 'Review alternative values, then use Copy .env. No secrets were sent to logs or app messages.';
      timer = setTimeout(clear, Math.min(120000, permission.expiresAt - Date.now()));
    } catch { clear(); status.textContent = 'Export unavailable. Verify owner authorization, migration expiry, connection and sign-in; no credentials were displayed.'; }
    finally { busy = false; }
  };
  panel.querySelector('.migration-copy').onclick = async () => {
    try {
      const grant = await authorizeMigration(); valid(grant);
      if (!text.value || output.hidden) return;
      const copied = await copyText(text.value); valid(grant);
      status.textContent = copied ? 'Copied. Paste privately into Cloudflare, then clear your clipboard.' : 'Clipboard unavailable. Select and copy the visible block manually.';
    } catch { clear(); status.textContent = 'Copy unavailable. Sign in as the authorized owner.'; }
  };
  panel.querySelector('.migration-purge').onclick = async () => {
    if (busy) return; busy = true; clear();
    try {
      const grant = await authorizeMigration(); valid(grant);
      if (!await confirmModal('Have you migrated and verified your keys in Cloudflare? Wipe local provider, GitHub, image, connector credentials and private hook URLs from this account and unowned legacy snapshots? Cloud settings are not deleted. This cannot be undone.', { title: 'Purge local legacy keys', confirmLabel: 'Purge local keys' })) return;
      valid(grant); await authorizeMigration(); valid(grant);
      purgeLocalMigrationKeys(localStorage, grant.uid);
      const clean = stripLocalCredentials(state.settings);
      // Direct local replacement avoids deep-merge retaining old secret object properties.
      state.settings = clean;
      for (const input of container.querySelectorAll('.provider-key, .gh-token, .img-key')) input.value = '';
      // Local-only purge: do not schedule a cloud settings upsert that would erase its saved keys.
      clean.sync = { ...clean.sync, syncKeys: false };
      meta.settingsDirty = false;
      emit('settings', clean); flushSave(true);
      status.textContent = 'Local keys purged; cloud rows and public auth configuration were preserved. Reload Settings to refresh all masked controls.';
      toast('Local migration keys purged.', 'success');
    } catch { status.textContent = 'Purge incomplete or unavailable. Check sign-in/storage, then retry. No cloud keys were deleted.'; }
    finally { busy = false; }
  };
  return () => { destroyed = true; clear(); off(); document.removeEventListener('visibilitychange', onVisibility); panel.remove(); };
}
