import {mergeSafeSettings,newLegacySecrets,addsServerManagedSecret} from './settings-boundary.js';
import { encodeMediaCache, decodeMediaCache } from './media-cache.js';
import { scrub, runtime } from './security.js';
/**
 * Local-first state store.
 * Everything persists to localStorage instantly; the sync engine mirrors
 * dirty rows to Supabase in the background. Views subscribe to events.
 */
import { uuid, nowISO, deepMerge, deepClone } from './util.js';

let LS_KEY = 'abu-ali-studio:v1';
const SESSION_KEY = 'abu-ali-studio:session';
export let sessionEpoch = 0;

export function defaultSettings() {
  return {
    provider: 'auto',
    model: 'auto',
    agentV2: true,
    keys: { gemini: '', groq: '', openrouter: '' },
    customModels: { gemini: [], groq: [], openrouter: [] },
    supabase: { url: '', anonKey: '', email: '' },
    github: { token: '', owner: '', autoPush: true, privateRepos: true },
    sync: { enabled: true, syncKeys: false },
    memories: [],                 // أبو علي persistent memory (synced via settings row)
    agent: { autoFixPreview: true },
    // External connectors: saved accounts/profiles + per-conversation bindings.
    // Existing secrets stay on this device; safe settings sync never uploads secrets.
    connectors: { profiles: [], bindings: {}, workspaceBindings: {} },
    workspaces: { primary: {id:'primary',name:'المساحة الرئيسية'} },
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
    workspaceId: 'primary',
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
    try { fn(data); } catch (e) { console.error(`[store] listener error on "${event}"`, '[details suppressed]'); }
  }
}

/* ---------- persistence (quota-aware, never blocks the UI) ----------
 * localStorage is a cache, not the source of truth: Supabase is. On quota
 * errors we persist progressively slimmer snapshots (oldest non-active
 * history first) while keeping the FULL state in memory, so the sync engine
 * still uploads everything this session and pulls refill pruned rows later.
 * If storage is unavailable entirely we run in memory and retry periodically.
 * The UI never sees a storage-full error banner.
 */

let saveTimer = null;
let storageMode = 'ok';            // 'ok' | 'pruned' | 'memory'
let memoryRetryAt = 0;

export function getStorageMode() { return storageMode; }

function setStorageMode(mode) {
  if (storageMode === mode) return;
  storageMode = mode;
  emit('persist-mode', { mode });
}

function isQuotaError(e) {
  return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || e.code === 22 || e.code === 1014);
}

function fullSnapshot() {
  return {
    settings: state.settings,
    conversations: state.conversations,
    messages: state.messages,
    projects: state.projects,
    images: state.images,
    session: null, // Auth pointer is separate from user data partitions.
    ui: state.ui,
    meta,
  };
}

const newestFirst = (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0);

/**
 * Progressively slimmer COPY of the snapshot for localStorage.
 * In-memory state is never mutated. Level 1 drops only clean (already-synced)
 * payloads; levels 2–3 also trim unsynced non-active history (still in memory,
 * still pushed to Supabase this session). The active project + its chat always
 * keep their full payloads. Pruned project rows carry `_pruned` so the sync
 * engine refills them from the cloud instead of uploading the empty shell.
 */
function slimSnapshot(level) {
  const snap = fullSnapshot();
  const activePid = state.ui.projectId;
  const activeConvIds = new Set();
  if (state.ui.conversationId) activeConvIds.add(state.ui.conversationId);
  for (const c of state.conversations) {
    if (activePid && c.project_id === activePid) activeConvIds.add(c.id);
  }

  const activeCap = level >= 3 ? 60 : level === 2 ? 200 : Infinity;
  const otherCap = level >= 3 ? 0 : level === 2 ? 10 : 20;
  const byConv = new Map();
  for (const m of state.messages) {
    if (!byConv.has(m.conversation_id)) byConv.set(m.conversation_id, []);
    byConv.get(m.conversation_id).push(m);
  }
  const messages = [];
  for (const [cid, list] of byConv) {
    list.sort(newestFirst);
    const cap = activeConvIds.has(cid) ? activeCap : otherCap;
    list.forEach((m, i) => {
      if (i < cap || (level === 1 && meta.dirty.messages[m.id])) messages.push(m);
    });
  }
  snap.messages = messages;

  snap.projects = state.projects.map((p) => {
    if (p.id === activePid) return p;
    if (level === 1 && meta.dirty.projects[p.id]) return p;
    if (!p.html && !Object.keys(p.files || {}).length) return p;
    return { ...p, html: '', files: {}, _pruned: true };
  });

  const imgCap = level >= 3 ? 20 : level === 2 ? 40 : 80;
  snap.images = [...state.images].sort(newestFirst)
    .filter((img, i) => i < imgCap || (level === 1 && meta.dirty.images[img.id]));
  return snap;
}

function enterMemoryMode(e) {
  console.warn('[store] localStorage unavailable — continuing in memory; cloud sync still active', '[details suppressed]');
  memoryRetryAt = Date.now() + 30_000;
  setStorageMode('memory');
}

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flushSave(), 120);
}

export function flushSave(force = false) {
  clearTimeout(saveTimer);
  if (storageMode === 'memory' && !force && Date.now() < memoryRetryAt) return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(encodeMediaCache(fullSnapshot())));
    setStorageMode('ok');
    return;
  } catch (e) {
    if (!isQuotaError(e)) { enterMemoryMode(e); return; }
  }
  for (const level of [1, 2, 3]) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(encodeMediaCache(slimSnapshot(level))));
      setStorageMode('pruned');
      return;
    } catch (e) {
      if (!isQuotaError(e)) { enterMemoryMode(e); return; }
    }
  }
  enterMemoryMode(new Error('localStorage quota exceeded even after pruning'));
}

export function load() {
  try {
    const active = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (active?.user?.id) { state.session = active; LS_KEY = `abu-ali-studio:v1:user:${active.user.id}`; }
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const data = decodeMediaCache(JSON.parse(raw));
    const needsAgentMigration = !!(data.settings && data.settings.agentV2 == null);
    if (data.settings) deepMerge(state.settings, data.settings);
    for (const k of ['conversations', 'messages', 'projects', 'images']) {
      if (Array.isArray(data[k])) state[k] = data[k];
    }
    // One-time migration to the unified أبو علي agent (Auto · Groq primary).
    if (needsAgentMigration) {
      state.settings.provider = 'auto';
      state.settings.model = 'auto';
      for (const c of state.conversations) { c.provider = 'auto'; c.model = 'auto'; }
    }
    // One-time: preview auto-fix defaults ON. Explicit opt-outs recorded
    // after this migration carry autoFixV2 and are respected.
    if (data.settings?.agent && data.settings.agent.autoFixV2 == null && state.settings.agent?.autoFixPreview === false) {
      state.settings.agent.autoFixPreview = true;
    }
    if (state.settings.agent) state.settings.agent.autoFixV2 = true;
    state.settings.agentV2 = true;
    // Legacy sessions require fresh sign-in; their local data stays guest-only.
    if (data.ui) Object.assign(state.ui, data.ui);
    if (data.meta) {
      deepMerge(meta, data.meta);
      if (Array.isArray(data.meta.deleted)) meta.deleted = data.meta.deleted;
    }
    normalizeProjects();
    // Pruned cache shells must never be uploaded over the real cloud rows:
    // clear their dirty flags and let the next pull refill them.
    for (const p of state.projects) {
      if (p._pruned) delete meta.dirty.projects[p.id];
    }
  } catch (e) {
    console.error('[store] failed to load persisted state', '[details suppressed]');
  }
}

/* ---------- generic row mutations ---------- */

export function putRow(table, row, { silent = false } = {}) {
  const arr = state[table];
  const i = arr.findIndex((r) => r.id === row.id);
  if(table==='projects'&&i>=0&&arr[i]!==row)emit('project-before-change',arr[i]);
  if (i >= 0) arr[i] = row; else arr.push(row);
  // A pruned project shell becomes authoritative again once it has content.
  if (row._pruned && (table !== 'projects' || row.html || Object.keys(row.files || {}).length)) {
    delete row._pruned;
  }
  row.updated_at = nowISO();
  if (!row.created_at) row.created_at = row.updated_at;
  meta.dirty[table][row.id] = true;
  save();
  if(table==='projects')emit('project-snapshot',row);
  if (!silent) { emit(table, row); emit('mutated', { table, id: row.id }); }
  return row;
}

export function patchRow(table, id, patch, opts) {
  const row = state[table].find((r) => r.id === id);
  if (!row) return null;
  if(table==='projects')emit('project-before-change',row);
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
  return workspaceRows(table).find((r) => r.id === id) || null;
}

/* ---------- settings / session / ui ---------- */

export function setSettings(patch,{legacyConsent=false}={}) {
  const next=deepMerge(deepClone(state.settings),patch);
  if(addsServerManagedSecret(state.settings,next))throw new Error('SERVER_SECRET_IN_SETTINGS_DENIED');
  if(newLegacySecrets(state.settings,next)&&!legacyConsent)throw new Error('LEGACY_SECRET_CONSENT_REQUIRED');
  deepMerge(state.settings, patch);
  meta.settingsDirty = true;
  meta.settingsAt = nowISO();
  save();
  emit('settings', state.settings);
  emit('mutated', { table: 'settings' });
}

export function setSession(session, force = false) {
  if (force || (state.session?.user?.id || null) !== (session?.user?.id || null)) {
    sessionEpoch++;
    clearTimeout(saveTimer);
    // Save outgoing partition without its auth session; never upload guest data as a new user.
    flushSave();
    const supabase = { ...state.settings.supabase, email: '' };
    state.settings = defaultSettings(); state.settings.supabase = supabase;
    for (const table of ['projects', 'conversations', 'messages', 'images']) state[table] = [];
    Object.assign(meta, { dirty: { projects: {}, conversations: {}, messages: {}, images: {} }, deleted: [], settingsDirty: false, settingsAt: null, lastSyncAt: null });
    Object.assign(state.ui, { workspaceId:'primary', conversationId: null, projectId: null, tab: 'settings' });
    state.session = session;
    LS_KEY = session?.user?.id ? `abu-ali-studio:v1:user:${session.user.id}` : runtime.publicMode ? 'abu-ali-studio:v1:public-guest' : 'abu-ali-studio:v1';
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      // Restore only the requested user's partition; guests stay empty on logout.
      if (session) load();
    } catch { /* in-memory isolation still applies */ }
  }
  state.session = session;
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* no persistence */ }
  save();
  emit('session', session);
  emit('settings', state.settings);
}

export function setUI(patch) {
  if(patch.conversationId){const c=state.conversations.find(c=>c.id===patch.conversationId&&(!c.user_id||c.user_id===state.session?.user?.id));if(!c)throw new Error('CONVERSATION_SCOPE_REQUIRED');if(c.workspace_id!==c.id||c.workspace_id!==(patch.workspaceId||activeWorkspaceId())){if(!openChatWorkspace(c.id,{notify:false}))throw new Error('CONVERSATION_SCOPE_REQUIRED');patch={...patch,workspaceId:c.workspace_id,projectId:c.project_id};}}

  Object.assign(state.ui, patch);
  save();
  emit('ui', state.ui);
}

/* ---------- domain helpers ---------- */

export function createConversation({ mode = 'chat', projectId = null, title = 'New chat', provider, model } = {}) {
  const source=projectId?getRow('projects',projectId):null;
  if(projectId&&!source)throw new Error('PROJECT_SCOPE_REQUIRED');
  const available=state.settings.workspaces?.[activeWorkspaceId()]?.kind==='chat'&&!state.settings.workspaces[activeWorkspaceId()].used&&!workspaceRows('conversations').length;
  if(!available)freshChatWorkspace({notify:false});
  const id=activeWorkspaceId();
  if(source&&(source.workspace_id||'primary')!==id){const copy={...deepClone(source),id:uuid(),workspace_id:id,github_repo:null,github_pages_url:null};putRow('projects',copy);projectId=copy.id;}
  const row=putRow('conversations',{id,title,mode,workspace_id:id,project_id:projectId,provider:provider||'auto',model:model||'auto',created_at:nowISO(),updated_at:nowISO()});
  setSettings({workspaces:{[id]:{used:true,updated_at:nowISO()}}});
  setUI({conversationId:row.id,projectId:row.project_id});
  return row;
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
    workspace_id: activeWorkspaceId(),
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
  return [...workspaceRows(table)].sort((a, b) => (a[field] > b[field] ? -1 : a[field] < b[field] ? 1 : 0));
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
    state.settings = deepMerge(defaultSettings(), mergeSafeSettings(state.settings,data.settings));
    if (state.settings.agent?.autoFixV2 !== true) { state.settings.agent.autoFixPreview = true; state.settings.agent.autoFixV2 = true; }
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

export function safeError(value) {
  const secrets = [...Object.values(state.settings.keys || {}), state.settings.github?.token, state.settings.image?.key,
    state.session?.access_token, state.session?.refresh_token,
    ...(state.settings.connectors?.profiles || []).flatMap(p => [...Object.values(p.secrets || {}), ...Object.entries(p.config || {}).filter(([k]) => /hook|token|secret|key|password/i.test(k)).map(([,v]) => v)])];
  return scrub(value, secrets);
}

/** Clear only the current account; never touch another user's cache. */
export function clearLocalAccount() {
  clearTimeout(saveTimer); sessionEpoch++;
  state.session = null;
  state.settings = defaultSettings();
  for (const k of ['projects', 'conversations', 'messages', 'images']) state[k] = [];
  Object.assign(meta, { dirty: { projects: {}, conversations: {}, messages: {}, images: {} }, deleted: [], settingsDirty: false, settingsAt: null, lastSyncAt: null });
  Object.assign(state.ui, { workspaceId:'primary', conversationId: null, projectId: null, tab: 'settings' });
  try { localStorage.removeItem(LS_KEY); localStorage.removeItem(SESSION_KEY); } catch { /* memory cleared */ }
}

/** Workspace names sync through the existing owner-scoped settings JSON.
 * Row ownership remains account-based; workspaces isolate context, not users.
 */
export function workspaceList() {
  return Object.values(state.settings.workspaces || {}).filter(w => w && typeof w.id === 'string' && typeof w.name === 'string').map(w=>w.kind==='chat'?{...w,name:state.conversations.find(c=>c.id===w.id)?.title||w.name}:w);
}
export function activeWorkspaceId() {
  return state.settings.workspaces?.[state.ui.workspaceId]?.id || 'primary';
}
export function workspaceRows(table) {
  const rows = state[table] || [];
  return ['projects', 'conversations'].includes(table)
    ? rows.filter(row => (row.workspace_id || 'primary') === activeWorkspaceId()&&(!row.user_id||row.user_id===state.session?.user?.id)) : rows;
}
export function createWorkspace(name) {
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) throw new Error('أدخل اسم مساحة العمل.');
  if (workspaceList().filter(w=>w.kind!=='chat').length >= 50) throw new Error('الحد الأقصى 50 مساحة.');
  const id = uuid();
  setSettings({workspaces: {[id]: {id, name: clean, updated_at: nowISO()}}});
  switchWorkspace(id);
  return id;
}
export function renameWorkspace(id, name) {
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean || !state.settings.workspaces?.[id]) return;
  const chat=state.conversations.find(c=>c.id===id&&c.workspace_id===id&&(!c.user_id||c.user_id===state.session?.user?.id));
  if(chat)patchRow('conversations',chat.id,{title:clean});
  setSettings({workspaces: {[id]: {id, name: clean, updated_at: nowISO()}}});
}
export function switchWorkspace(id) {
  if (!state.settings.workspaces?.[id] || id === activeWorkspaceId()) return;
  // Existing async account guards also invalidate stale workspace operations.
  sessionEpoch++;
  const chat=state.conversations.find(c=>c.workspace_id===id&&c.id===id);
  setUI({workspaceId: id, conversationId: chat?.id||null, projectId: chat?.project_id||null, tab: 'chat'});
  emit('workspace', id);
}

/** Account-owned history is navigation only. Never use this to resolve tool context. */
export function chatHistory() {
  return state.conversations.filter(c=>!c.user_id||c.user_id===state.session?.user?.id)
    .map(c=>({id:c.id,title:c.title,created_at:c.created_at,updated_at:c.updated_at,workspace_id:c.workspace_id||'primary'}))
    .sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));
}

/** Reserve a clean scope before rendering/connecting; no empty DB chat is created. */
export function freshChatWorkspace({notify=true}={}) {
  const current=state.settings.workspaces?.[activeWorkspaceId()];
  // Reuse an unused empty reservation rather than producing workspaces on every reload.
  const reusable=current?.kind==='chat'&&!current.used&&!state.conversations.some(c=>c.workspace_id===current.id)
    &&!state.projects.some(p=>p.workspace_id===current.id)&&!current.rules
    &&!(state.settings.connectors?.profiles||[]).some(p=>p.workspace_id===current.id);
  const id=reusable?current.id:uuid();
  if(!reusable)setSettings({workspaces:{[id]:{id,name:'محادثة جديدة',kind:'chat',updated_at:nowISO()}}});
  sessionEpoch++;
  setUI({workspaceId:id,conversationId:null,projectId:null,tab:'chat'});
  if(notify)emit('workspace',id);
  return id;
}

/** Old shared-workspace chats are isolated lazily, without copying any credentials.
 * Existing thread bindings stay in the old scope; reconnect is explicit in the new one.
 * Project content is cloned, never moved out from under another conversation.
 */
export function openChatWorkspace(id,{notify=true}={}) {
  const c=state.conversations.find(c=>c.id===id&&(!c.user_id||c.user_id===state.session?.user?.id));
  if(!c)return false;
  let workspaceId=c.workspace_id||'primary';
  if(workspaceId!==c.id||state.settings.workspaces?.[workspaceId]?.kind!=='chat'){
    workspaceId=c.id;
    setSettings({workspaces:{[workspaceId]:{id:workspaceId,name:c.title||'محادثة',kind:'chat',used:true,updated_at:nowISO()}}});
    const oldProject=state.projects.find(p=>p.id===c.project_id&&(p.workspace_id||'primary')===(c.workspace_id||'primary')&&(!p.user_id||p.user_id===state.session?.user?.id));
    let projectId=null;
    if(oldProject){const copy={...deepClone(oldProject),id:uuid(),workspace_id:workspaceId,github_repo:null,github_pages_url:null,created_at:nowISO(),updated_at:nowISO()};putRow('projects',copy);projectId=copy.id;}
    patchRow('conversations',id,{workspace_id:workspaceId,project_id:projectId});
  }
  if(!state.settings.workspaces?.[workspaceId]?.used)setSettings({workspaces:{[workspaceId]:{used:true,updated_at:nowISO()}}});
  sessionEpoch++;
  setUI({workspaceId,conversationId:id,projectId:c.project_id||null,tab:'chat'});
  if(notify)emit('workspace',workspaceId);
  return true;
}
