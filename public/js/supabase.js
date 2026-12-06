import { runtime } from './security.js';
import { loadServerConfig } from './runtime-config.js';
import { safeError } from './store.js';
/**
 * Minimal Supabase client built on fetch (no external SDK).
 * Auth (email/password), PostgREST CRUD, and Storage upload/signed URLs.
 * The publishable/anon key is safe for the browser; RLS protects all data.
 */
import { state, setSession, sessionEpoch } from './store.js';

export function sbConfig() {
  if (runtime.publicMode) return runtime.serverSupabase || { url: '', key: '' };
  const s = state.settings.supabase || {};
  return {
    url: String(s.url || '').trim().replace(/\/+$/, '').replace(/\/(?:rest|auth|storage)\/v1$/, ''),
    key: String(s.anonKey || '').trim(),
  };
}

export function sbReady() {
  const { url, key } = sbConfig();
  return Boolean(url && key);
}

function authHeaders() {
  const { key } = sbConfig();
  return { apikey: key, 'Content-Type': 'application/json' };
}

async function parseError(res) {
  let detail = '';
  try {
    const j = await res.json();
    detail = j.error_description || j.msg || j.message || j.error || j.hint || JSON.stringify(j);
  } catch {
    try { detail = await res.text(); } catch { /* noop */ }
  }
  const err = new Error(safeError(detail || `Request failed (${res.status})`));
  err.status = res.status;
  return err;
}

function normalizeSession(j) {
  if (!j?.access_token) return null;
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expires_at: Date.now() + (Number(j.expires_in || 3600) * 1000),
    user: { id: j.user?.id, email: j.user?.email },
  };
}

export async function signIn(email, password) {
  if (runtime.publicMode) await loadServerConfig();
  const { url } = sbConfig();
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw await parseError(res);
  const session = normalizeSession(await res.json());
  setSession(session);
  return session;
}

export async function signUp(email, password) {
  if (runtime.publicMode) await loadServerConfig();
  const { url } = sbConfig();
  const res = await fetch(`${url}/auth/v1/signup`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw await parseError(res);
  const j = await res.json();
  const session = normalizeSession(j);
  if (session) {
    setSession(session);
    return session;
  }
  // Auto-confirm is enabled on this project, so a session is expected.
  throw new Error('Account created but email confirmation is required. Confirm the email, then sign in.');
}

let pendingRefresh = null;
export function refreshSession() {
  const epoch = sessionEpoch;
  if (pendingRefresh?.epoch === epoch) return pendingRefresh.promise;
  const promise = performRefresh();
  const pending = { epoch, promise };
  pendingRefresh = pending;
  promise.finally(() => { if (pendingRefresh === pending) pendingRefresh = null; }).catch(() => {});
  return promise;
}
async function performRefresh() {
  const { url } = sbConfig();
  const epoch = sessionEpoch;
  const rt = state.session?.refresh_token;
  if (!rt) throw new Error('No refresh token');
  const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify({ refresh_token: rt }),
  });
  if (!res.ok) {
    if (epoch !== sessionEpoch) throw new Error('Session changed');
    if (![400, 401, 403].includes(res.status)) throw new Error('Authentication temporarily unavailable — retry shortly.');
    setSession(null);
    throw new Error('Session expired — sign in again in Settings.');
  }
  const session = normalizeSession(await res.json());
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  setSession(session);
  return session;
}

export async function ensureFreshToken() {
  if (!state.session) throw new Error('Not signed in');
  const current = state.session;
  const epoch = sessionEpoch;
  let expiry = Number(current.expires_at);
  if (expiry > 0 && expiry < 1e12) expiry *= 1000; // tolerate Supabase seconds
  if (!Number.isFinite(expiry) || expiry - Date.now() < 120_000) {
    if (current.refresh_token) await refreshSession();
    else if (Number.isFinite(expiry) && expiry <= Date.now()) throw new Error('Session expired — sign in again.');
  }
  if (!state.session || epoch !== sessionEpoch) throw new Error('Session changed');
  return state.session;
}

export async function signOut() {
  const { url } = sbConfig();
  const token = state.session?.access_token;
  if (token) {
    try {
      await fetch(`${url}/auth/v1/logout`, {
        method: 'POST',
        headers: { ...authHeaders(), Authorization: `Bearer ${token}` },
      });
    } catch { /* best effort */ }
  }
  setSession(null);
}

/** PostgREST request. Returns parsed JSON (or null for empty bodies). */
export async function rest(table, { method = 'GET', query = '', body, prefer } = {}) {
  const { url, key } = sbConfig();
  const epoch = sessionEpoch;
  const session = await ensureFreshToken();
  const headers = {
    apikey: key,
    Authorization: `Bearer ${session.access_token}`,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${url}/rest/v1/${table}${query}`, {
    method, headers, body: body == null ? undefined : JSON.stringify(body),
  });
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return null;
  const text = await res.text();
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  return text ? JSON.parse(text) : null;
}

export async function upsertRows(table, rows) {
  if (!rows.length) return;
  await rest(table, {
    method: 'POST',
    query: '?on_conflict=id',
    body: rows,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export async function deleteRemote(table, id) {
  await rest(table, { method: 'DELETE', query: `?id=eq.${encodeURIComponent(id)}`, prefer: 'return=minimal' });
}

export async function fetchAll(table, order = 'updated_at.asc') {
  return (await rest(table, { query: `?select=*&user_id=eq.${encodeURIComponent(state.session?.user?.id || '')}&order=${order}&limit=10000` })) || [];
}

/* ---------- storage ---------- */

const BUCKET = 'studio-images';

export async function uploadImage(path, blob) {
  const { url, key } = sbConfig();
  const epoch = sessionEpoch;
  const session = await ensureFreshToken();
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': blob.type || 'image/jpeg',
      'x-upsert': 'true',
    },
    body: blob,
  });
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  if (!res.ok) throw await parseError(res);
  return path;
}

export async function deleteStoredImage(path) {
  const { url, key } = sbConfig();
  const epoch = sessionEpoch;
  const session = await ensureFreshToken();
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'DELETE',
    headers: { apikey: key, Authorization: `Bearer ${session.access_token}` },
  });
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  if (!res.ok && res.status !== 404) throw await parseError(res);
}

const signedCache = new Map(); // path -> {url, expires}
export async function signedImageUrl(path, expiresIn = 3600) {
  const cacheKey = `${state.session?.user?.id}:${sbConfig().url}:${path}`;
  const cached = signedCache.get(cacheKey);
  if (cached && cached.expires > Date.now() + 60_000) return cached.url;
  const { url, key } = sbConfig();
  const epoch = sessionEpoch;
  const session = await ensureFreshToken();
  const res = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn }),
  });
  if (!res.ok) throw await parseError(res);
  const j = await res.json();
  if (epoch !== sessionEpoch) throw new Error('Session changed');
  const full = `${url}/storage/v1${j.signedURL}`;
  signedCache.set(cacheKey, { url: full, expires: Date.now() + expiresIn * 1000 });
  return full;
}
