/** Pages-native signed approvals. Only spent JTIs require shared durable state. */
const encoder = new TextEncoder();
const failure = (code, status = 403) => Object.assign(new Error(code), { status });
const encode = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const digest = async value => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value)))));
const keyFor = async env => {
  if (typeof env.SESSION_SECRET !== 'string' || env.SESSION_SECRET.length < 32) throw failure('SESSION_SECRET_REQUIRED', 503);
  return crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
};
export async function issueConfirmation(env, uid, record, previous) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { v: 1, aud: 'abu-ali-connector-write', uid, jti: previous?.jti || crypto.randomUUID(), iat: previous?.iat || now, exp: previous?.exp || now + 300, stage: previous ? 'confirmed' : 'prepared', payloadHash: await digest(record), record };
  const payload = encode(encoder.encode(JSON.stringify(claims)));
  const signature = encode(new Uint8Array(await crypto.subtle.sign('HMAC', await keyFor(env), encoder.encode('connector-confirmation.v1.' + payload))));
  const id = payload + '.' + signature;
  if (id.length > 450000) throw failure('OPERATION_TOO_LARGE', 413);
  return { id, expiresAt: claims.exp * 1000 };
}
export async function verifyConfirmation(env, uid, token) {
  if (typeof token !== 'string' || token.length > 500000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw failure('CONFIRMATION_REQUIRED');
  const [payload, signature] = token.split('.');
  let claims;
  try {
    if (!await crypto.subtle.verify('HMAC', await keyFor(env), decode(signature), encoder.encode('connector-confirmation.v1.' + payload))) throw failure('CONFIRMATION_INVALID');
    claims = JSON.parse(new TextDecoder().decode(decode(payload)));
  } catch (error) { if (error.status === 503) throw error; throw failure('CONFIRMATION_INVALID'); }
  const now = Math.floor(Date.now() / 1000);
  if (claims.v !== 1 || claims.aud !== 'abu-ali-connector-write' || claims.uid !== uid || !/^[a-f0-9-]{36}$/.test(claims.jti || '') || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) || claims.iat > now || claims.exp <= now || claims.exp - claims.iat !== 300 || !['prepared', 'confirmed'].includes(claims.stage) || !claims.record || claims.payloadHash !== await digest(claims.record)) throw failure('CONFIRMATION_INVALID_OR_EXPIRED');
  return claims;
}

// Only the deployment's Studio origin receives the Studio JWT, never a selected
// connector project. No service-role key is required or accepted here.
export async function confirmationRPC(env, studioJWT, upstream, name, payload = {}) {
  let origin;
  try {
    const url = new URL(String(env.SUPABASE_URL || '').replace(/\/+$/, '').replace(/\/(?:rest|auth|storage)\/v1$/, ''));
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error();
    origin = url.origin;
  } catch { throw failure('CONFIRMATION_STORE_UNAVAILABLE', 503); }
  const key = env.SUPABASE_ANON_KEY;
  let role;
  try { role = JSON.parse(new TextDecoder().decode(decode(String(key).split('.')[1]))).role; } catch { /* Publishable keys are not JWTs. */ }
  if (!studioJWT || typeof key !== 'string' || !key || key.startsWith('sb_secret_') || role === 'service_role') throw failure('CONFIRMATION_STORE_UNAVAILABLE', 503);
  const res = await upstream(`${origin}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: key, Authorization: studioJWT, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 15000, 'CONFIRMATION');
  if (!res.ok) { await res.body?.cancel(); throw failure('CONFIRMATION_STORE_UNAVAILABLE', 503); }
  const result = await res.json();
  return result === true;
}
export async function consumeConfirmation(env, studioJWT, upstream, claims) {
  if (claims.stage !== 'confirmed') throw failure('CONFIRMATION_REQUIRED');
  if (!await confirmationRPC(env, studioJWT, upstream, 'studio_consume_confirmation', { p_jti: claims.jti, p_expires_at: new Date(claims.exp * 1000).toISOString() })) throw failure('CONFIRMATION_ALREADY_USED');
}
