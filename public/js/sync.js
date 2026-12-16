import {safeWorkspaceRules} from './workspace-rules-data.js';
import { CONNECTOR_CATALOG } from './connectors.js';
import { safeError } from './store.js';
/**
 * Auto-sync engine: local-first, last-write-wins per row.
 * - Every mutation marks rows dirty; a debounced push upserts them.
 * - Deletes are tombstoned and replayed.
 * - A pull merges remote rows by updated_at.
 * - Settings sync as a single JSON row (key = 'app'), optionally including
 *   API keys so your devices share configuration. Sessions never sync.
 */
import { state, meta, sessionEpoch, on, emit, save, putRow, defaultSettings } from './store.js';
import { deepMerge, deepClone, nowISO, debounce } from './util.js';
import * as sb from './supabase.js';

const TABLES = ['projects', 'conversations', 'messages', 'images'];
const SYNC_INTERVAL = 45_000;

let syncing = false;
let pending = false;
let started = false;
export let lastError = null;

function status(s, extra = {}) {
  emit('sync', { status: s, at: meta.lastSyncAt, error: lastError, ...extra });
}

const COLUMNS = {
  projects: ['workspace_id', 'id', 'name', 'html', 'files', 'github_repo', 'github_pages_url', 'created_at', 'updated_at'],
  conversations: ['workspace_id', 'id', 'title', 'mode', 'project_id', 'provider', 'model', 'created_at', 'updated_at'],
  messages: ['id', 'conversation_id', 'role', 'content', 'created_at', 'updated_at'],
  images: ['id', 'prompt', 'url', 'storage_path', 'width', 'height', 'model', 'seed', 'project_id', 'created_at', 'updated_at'],
};

function rowForUpload(table, row) {
  // Whitelist real DB columns — local-only fields (status, error, enhance,
  // AbortController handles, …) must never reach PostgREST.
  const out = { user_id: state.session.user.id };
  for (const c of COLUMNS[table]) {
    if (row[c] !== undefined) out[c] = deepClone(row[c]);
  }
  return out;
}

export function stripSecrets(settings) {
  const s = deepClone(settings);
  s.keys = { gemini: '', groq: '', openrouter: '' };
  if (s.github) s.github.token = '';
  if (s.image) s.image.key = '';
  // Connector profiles sync (names/config/bindings) but secrets stay local
  // unless the user enabled key-sync — same policy as provider API keys.
  if (s.connectors?.profiles) {
    s.connectors.profiles = s.connectors.profiles.map((p) => {
      const config = { ...p.config };
      for (const f of CONNECTOR_CATALOG[p.type]?.fields || []) if (f.sensitive) config[f.key] = '';
      return { ...p, config, secrets: {} };
    });
  }
  return s;
}

async function pushSettings() {
  const epoch = sessionEpoch;
  if (!meta.settingsDirty) return;
  const payload = state.settings.sync.syncKeys ? deepClone(state.settings) : stripSecrets(state.settings);
  for(const w of Object.values(payload.workspaces||{}))if(w&&typeof w==='object'&&Object.hasOwn(w,'rules'))w.rules=safeWorkspaceRules(w.rules);
  for(const p of payload.connectors?.profiles||[])if(p.type==='cloudflare'){p.secrets={};delete p.config.deployHookUrl;}
  await sb.rest('settings', {
    method: 'POST',
    query: '?on_conflict=user_id,key',
    body: [{ user_id: state.session.user.id, key: 'app', value: payload }],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  meta.settingsDirty = false;
}

async function pullSettings() {
  const epoch = sessionEpoch;
  const rows = await sb.rest('settings', { query: `?select=*&user_id=eq.${encodeURIComponent(state.session.user.id)}&key=eq.app&limit=1` });
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  const remote = rows?.[0];
  if (!remote) {
    // nothing in cloud yet → seed it
    meta.settingsDirty = true;
    await pushSettings();
    return;
  }
  const remoteAt = remote.updated_at || '';
  const localAt = meta.settingsAt || '';
  if (remoteAt > localAt && remote.value) {
    // Remote is newer → adopt it (last-write-wins).
    const incoming = deepClone(remote.value);
    const mergedWorkspaces={...(incoming.workspaces||{})};
    for(const [id,w] of Object.entries(state.settings.workspaces||{}))if(!mergedWorkspaces[id]||(w.updated_at||'')>(mergedWorkspaces[id].updated_at||''))mergedWorkspaces[id]=deepClone(w);
    const workspaceMergeNeeded=JSON.stringify(mergedWorkspaces)!==JSON.stringify(incoming.workspaces||{});
    incoming.workspaces=mergedWorkspaces;
    incoming.sync = { ...incoming.sync, syncKeys: state.settings.sync.syncKeys };
    // Never lose local secrets when the cloud copy was synced without keys.
    if (!state.settings.sync.syncKeys) {
      incoming.keys = state.settings.keys;
      if (incoming.github) incoming.github.token = state.settings.github.token;
      if (incoming.image) incoming.image.key = state.settings.image.key;
      // Keep local connector secrets when the cloud copy was synced without keys.
      if (incoming.connectors?.profiles) {
        const localProfiles = state.settings.connectors?.profiles || [];
        incoming.connectors.profiles = incoming.connectors.profiles.map((p) => {
          const local = localProfiles.find((x) => x.id === p.id);
          const config = { ...p.config };
          for (const f of CONNECTOR_CATALOG[p.type]?.fields || []) if (f.sensitive) config[f.key] = local?.config?.[f.key] || '';
          return { ...p, config, secrets: local?.secrets || {} };
        });
      }
    }
    // Connection fields for THIS device stay local if remote left them empty.
    incoming.supabase = state.settings.supabase;
    for(const p of incoming.connectors?.profiles||[])if(p.type==='cloudflare'){p.secrets={};delete p.config.deployHookUrl;}
    state.settings = deepMerge(defaultSettings(), incoming);
    meta.settingsAt = remoteAt;
    meta.settingsDirty = workspaceMergeNeeded;
    if(workspaceMergeNeeded)meta.settingsAt=nowISO();
    save();
    emit('settings', state.settings);
  } else if (meta.settingsDirty) {
    await pushSettings();
  }
}

export function mergeRemote(table, rows) {
  let changed = false;
  for (const remote of rows) {
    if (remote.user_id && remote.user_id !== state.session?.user?.id) continue;
    const local = state[table].find((r) => r.id === remote.id);
    if (!local) {
      if (table === 'images') { remote.status = 'ready'; }
      state[table].push(remote);
      changed = true;
      continue;
    }
    const remoteNewer = (remote.updated_at || '') > (local.updated_at || '');
    // `_pruned` rows are empty cache shells (localStorage quota pruning) —
    // always refill them from the cloud, even when timestamps match.
    if (remoteNewer || local._pruned) {
      if (table === 'images') { remote.status = local.status === 'loading' ? 'loading' : 'ready'; }
      Object.assign(local, remote);
      delete local._pruned;
      changed = true;
    }
  }
  if (changed) { save(); emit(table); }
  return changed;
}

export async function syncNow(reason = 'manual') {
  if (!state.session || !sb.sbReady()) { status('local'); return; }
  if (reason === 'auto' && !state.settings.sync.enabled) return;
  if (syncing) { pending = true; return; }
  syncing = true;
  const epoch = sessionEpoch;
  const guard = () => { if (epoch !== sessionEpoch) throw new Error('Session changed'); };
  lastError = null;
  status('syncing');
  try {
    await sb.ensureFreshToken(); guard();

    // 1) replay deletes
    const stillDeleted = [];
    for (const d of meta.deleted) {
      guard();
      try { await sb.deleteRemote(d.table, d.id); guard(); }
      catch (e) {
        if (e.status && e.status >= 400 && e.status < 500 && e.status !== 404) stillDeleted.push(d);
        else if (!e.status) stillDeleted.push(d); // network error → retry later
      }
    }
    guard();
    meta.deleted = stillDeleted;

    // 2) push dirty rows
    for (const table of TABLES) {
      const ids = Object.keys(meta.dirty[table]);
      if (!ids.length) continue;
      // Never upload pruned cache shells — they would wipe the real cloud row.
      const rows = ids.map((id) => state[table].find((r) => r.id === id))
        .filter((r) => r && !r._pruned).map((r) => rowForUpload(table, r));
      for (let i = 0; i < rows.length; i += 200) {
        await sb.upsertRows(table, rows.slice(i, i + 200)); guard();
      }
      meta.dirty[table] = {};
    }

    // 3) settings push/pull
    await pullSettings(); guard();

    // 4) pull everything and merge
    let changed = false;
    for (const table of TABLES) {
      const rows = await sb.fetchAll(table); guard();
      changed = mergeRemote(table, rows) || changed;
    }

    meta.lastSyncAt = nowISO();
    save();
    status('synced', { changed });
    if (changed) emit('data-synced');
  } catch (e) {
    if (epoch !== sessionEpoch) return;
    lastError = safeError(e);
    console.error('[sync]', '[details suppressed]');
    status('error');
  } finally {
    syncing = false;
    if (pending) { pending = false; schedule(800); }
  }
}

const debouncedSync = debounce(() => syncNow('auto'), 1600);
export function schedule(ms) {
  if (ms != null) setTimeout(() => syncNow('auto'), ms);
  else debouncedSync();
}

export function init() {
  if (started) return;
  started = true;
  on('mutated', () => { if (state.session && state.settings.sync.enabled) debouncedSync(); });
  on('session', (s) => { if (s) syncNow('signin'); else status('local'); });
  setInterval(() => { if (state.session && state.settings.sync.enabled && navigator.onLine !== false) syncNow('auto'); }, SYNC_INTERVAL);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.session && state.settings.sync.enabled) syncNow('auto');
  });
  window.addEventListener('online', () => syncNow('auto'));
  if (state.session) syncNow('startup'); else status('local');
}
