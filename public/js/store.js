/**
 * Local-first state store.
 * Everything persists to localStorage instantly; the sync engine mirrors
 * dirty rows to Supabase in the background. Views subscribe to events.
 */
import { uuid, nowISO, deepMerge, deepClone } from './util.js';

const LS_KEY = 'abu-ali-studio:v1';

export function defaultSettings() {
  return {
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    keys: { gemini: '', groq: '', openrouter: '' },
    customModels: { gemini: [], groq: [], openrouter: [] },
    supabase: { url: '', anonKey: '', email: '' },
    github: { token: '', owner: '', autoPush: true, privateRepos: true },
    sync: { enabled: true, syncKeys: true },
    image: {
      endpoint: 'gen',            // 'gen' = gen.pollinations.ai, 'classic' = image.pollinations.ai
      key: '',                    // optional pollinations key
      model: 'flux',
      width: 1024,
      height: 1024,
      enhance: false,
    },
  };
}

export const state = {
  settings: defaultSettings(),
  conversations: [],   // {id,title,mode,project_id,provider,model,created_at,updated_at}
  messages: [],        // {id,conversation_id,role,content,created_at,updated_at}
  projects: [],        // {id,name,html,github_repo,github_pages_url,created_at,updated_at}
  images: [],          // {id,prompt,url,storage_path,width,height,model,seed,project_id,status,error,created_at,updated_at}
  session: null,       // {access_token,refresh_token,expires_at,user:{id,email}}
  ui: {
    tab: 'chat',
    conversationId: null,
    projectId: null,
    viewport: 'desktop',
    stagePane: 'preview',
    mobileBuilderPane: 'chat',
  },
};

/** Sync bookkeeping (persisted, never uploaded). */
export const meta = {
  dirty: { projects: {}, conversations: {}, messages: {}, images: {} },
  deleted: [],            // [{table,id}]
  settingsDirty: false,
  settingsAt: null,       // last local settings change
  lastSyncAt: null,
};

const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}
export function emit(event, data) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(data); } catch (e) { console.error(`[store] listener error on "${event}"`, e); }
  }
}

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 120);
}
export function flushSave() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      settings: state.settings,
      conversations: state.conversations,
      messages: state.messages,
      projects: state.projects,
      images: state.images,
      session: state.session,
      ui: state.ui,
      meta,
    }));
  } catch (e) {
    console.error('[store] failed to persist', e);
    emit('persist-error', e);
  }
}

export function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.settings) deepMerge(state.settings, data.settings);
    for (const k of ['conversations', 'messages', 'projects', 'images']) {
      if (Array.isArray(data[k])) state[k] = data[k];
    }
    if (data.session) state.session = data.session;
    if (data.ui) Object.assign(state.ui, data.ui);
    if (data.meta) {
      deepMerge(meta, data.meta);
      if (Array.isArray(data.meta.deleted)) meta.deleted = data.meta.deleted;
    }
    normalizeProjects();
  } catch (e) {
    console.error('[store] failed to load persisted state', e);
  }
}

/* ---------- generic row mutations ---------- */

export function putRow(table, row, { silent = false } = {}) {
  const arr = state[table];
  const i = arr.findIndex((r) => r.id === row.id);
  if (i >= 0) arr[i] = row; else arr.push(row);
  row.updated_at = nowISO();
  if (!row.created_at) row.created_at = row.updated_at;
  meta.dirty[table][row.id] = true;
  save();
  if (!silent) { emit(table, row); emit('mutated', { table, id: row.id }); }
  return row;
}

export function patchRow(table, id, patch, opts) {
  const row = state[table].find((r) => r.id === id);
  if (!row) return null;
  Object.assign(row, patch);
  return putRow(table, row, opts);
}

export function removeRow(table, id, { silent = false } = {}) {
  state[table] = state[table].filter((r) => r.id !== id);
  delete meta.dirty[table][id];
  if (!meta.deleted.some((d) => d.table === table && d.id === id)) {
    meta.deleted.push({ table, id });
  }
  save();
  if (!silent) { emit(table, { id, removed: true }); emit('mutated', { table, id, removed: true }); }
}

export function getRow(table, id) {
  return state[table].find((r) => r.id === id) || null;
}

/* ---------- settings / session / ui ---------- */

export function setSettings(patch) {
  deepMerge(state.settings, patch);
  meta.settingsDirty = true;
  meta.settingsAt = nowISO();
  save();
  emit('settings', state.settings);
  emit('mutated', { table: 'settings' });
}

export function setSession(session) {
  state.session = session;
  save();
  emit('session', session);
}

export function setUI(patch) {
  Object.assign(state.ui, patch);
  save();
  emit('ui', state.ui);
}

/* ---------- domain helpers ---------- */

export function createConversation({ mode = 'chat', projectId = null, title = 'New chat', provider, model } = {}) {
  return putRow('conversations', {
    id: uuid(),
    title,
    mode,
    project_id: projectId,
    provider: provider || state.settings.provider,
    model: model || state.settings.model,
    created_at: nowISO(),
    updated_at: nowISO(),
  });
}

export function messagesFor(conversationId) {
  return state.messages
    .filter((m) => m.conversation_id === conversationId)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
}

export function addMessage(conversationId, role, content) {
  return putRow('messages', {
    id: uuid(),
    conversation_id: conversationId,
    role,
    content,
    created_at: nowISO(),
    updated_at: nowISO(),
  });
}

export function deleteConversation(id) {
  for (const m of state.messages.filter((m) => m.conversation_id === id)) {
    removeRow('messages', m.id, { silent: true });
  }
  removeRow('conversations', id);
}

export function createProject(name, html = '') {
  return putRow('projects', {
    id: uuid(),
    name: name || 'Untitled site',
    html,
    files: {},
    github_repo: null,
    github_pages_url: null,
    created_at: nowISO(),
    updated_at: nowISO(),
  });
}

/** Projects created before multi-file support gain an empty files map. */
export function normalizeProjects() {
  for (const p of state.projects) {
    if (!p.files || typeof p.files !== 'object') p.files = {};
  }
}

export function deleteProject(id) {
  for (const c of state.conversations.filter((c) => c.project_id === id)) {
    patchRow('conversations', c.id, { project_id: null }, { silent: true });
  }
  for (const img of state.images.filter((i) => i.project_id === id)) {
    patchRow('images', img.id, { project_id: null }, { silent: true });
  }
  removeRow('projects', id);
}

export function sortedRows(table, field = 'updated_at') {
  return [...state[table]].sort((a, b) => (a[field] > b[field] ? -1 : a[field] < b[field] ? 1 : 0));
}

/** Replace everything from an imported backup. */
export function replaceAll(data) {
  for (const k of ['conversations', 'messages', 'projects', 'images']) {
    if (Array.isArray(data[k])) {
      state[k] = deepClone(data[k]);
      meta.dirty[k] = {};
      for (const r of state[k]) meta.dirty[k][r.id] = true;
    }
  }
  if (data.settings) {
    state.settings = deepMerge(defaultSettings(), deepClone(data.settings));
    meta.settingsDirty = true;
    meta.settingsAt = nowISO();
  }
  normalizeProjects();
  save();
  emit('conversations'); emit('messages'); emit('projects'); emit('images'); emit('settings');
  emit('mutated', { table: '*' });
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
  });
}
