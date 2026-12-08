import { connectorOAuth } from '../../lib/connector-oauth.js';
// Pages Functions: fixed upstreams, verified Supabase identity, no shared-secret anonymous access.
const BASES = { groq: 'https://api.groq.com/openai/v1', openrouter: 'https://openrouter.ai/api/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta' };
const KEYS = { groq: 'GROQ_API_KEY', openrouter: 'OPENROUTER_API_KEY', gemini: 'GEMINI_API_KEY' };
// One resolver for discovery and every inference route. No client cache is trusted.
function providerKey(env, provider, request) {
  const own = request?.headers.get('X-Provider-Key')?.trim();
  const configured = env[KEYS[provider]];
  return own || (typeof configured === 'string' ? configured.trim() : '');
}
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
export const json = (value, status = 200, extra = {}) => new Response(JSON.stringify(value), { status, headers: { ...headers, 'Content-Type': 'application/json', ...extra } });
const failure = (status, code) => json({ error: code }, status);
async function digest(value) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function limited(env, key) {
  // Temporary opt-in only for an absent binding. Existing bindings still enforce quotas
  // and failures stay closed. Never replace this with an isolate-local counter.
  const binding = env.API_RATE_LIMITER;
  if (!binding && env.ALLOW_MISSING_API_RATE_LIMITER === 'true') return true;
  const hashed = await digest(key);
  if (binding?.limit) {
    try { return (await binding.limit({ key: hashed })).success === true; }
    catch { throw new Error('LIMITER_UNAVAILABLE'); }
  }
  if (binding?.fetch) {
    try {
      const res = await binding.fetch('https://limiter.internal/', { method: 'POST', body: hashed, signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error('LIMITER_UNAVAILABLE');
      return (await res.json()).success === true;
    } catch { throw new Error('LIMITER_UNAVAILABLE'); }
  }
  throw new Error('RATE_LIMITER_REQUIRED');
}
class GatewayError extends Error {
  constructor(code, status = 503, upstreamStatus = null) { super(code); this.code = code; this.status = status; this.upstreamStatus = upstreamStatus; }
}
async function upstream(url, options = {}, ms = 30000, scope = 'UPSTREAM') {
  let response;
  // Workers rejects redirect:'error' unless fetch_redirect_error is enabled.
  // Use universally supported manual mode, then reject redirects explicitly:
  // neither Supabase bearer tokens nor provider keys may follow Location.
  try { response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(ms) }); }
  catch (error) { throw new GatewayError(`${scope}_${['AbortError', 'TimeoutError'].includes(error?.name) ? 'TIMEOUT' : 'UNAVAILABLE'}`, 503); }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new GatewayError(`${scope}_REDIRECT_DENIED`, 502);
  }
  return response;
}
// Shared by identity and diagnostics; never derive an auth destination from
// client headers, request payloads, or unverified JWT claims.
function authConfig(env) {
  const authURL = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '').replace(/\/(?:rest|auth|storage)\/v1$/, '');
  const apikey = String(env.SUPABASE_ANON_KEY || '').trim();
  let parsed;
  try { parsed = new URL(authURL); } catch { throw new GatewayError('AUTH_NOT_CONFIGURED'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/' || !apikey) throw new GatewayError('AUTH_NOT_CONFIGURED');
  // Both sb_publishable_* and legacy JWT anon keys are opaque apikey values.
  // Neither belongs in Authorization: that header contains the user's JWT.
  return { origin: parsed.origin, apikey };
}
async function health(env) {
  let supabaseReachable = false, supabaseStatus = null;
  let supabaseCheck = 'AUTH_NOT_CONFIGURED';
  try {
    const config = authConfig(env);
    const res = await upstream(`${config.origin}/auth/v1/health`, { headers: { apikey: config.apikey } }, 3000, 'AUTH');
    supabaseStatus = res.status;
    supabaseReachable = res.ok;
    supabaseCheck = res.ok ? 'OK' : 'AUTH_HEALTH_FAILED';
    await res.body?.cancel();
  } catch (error) {
    supabaseCheck = error instanceof GatewayError ? error.code : 'AUTH_UNAVAILABLE';
  }
  const binding = !!(env.API_RATE_LIMITER?.limit || env.API_RATE_LIMITER?.fetch);
  const bypass = !env.API_RATE_LIMITER && env.ALLOW_MISSING_API_RATE_LIMITER === 'true';
  return json({
    ok: supabaseReachable && (binding || bypass),
    supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY),
    supabaseReachable, supabaseStatus, supabaseCheck,
    providers: { groq: Boolean(env.GROQ_API_KEY), gemini: Boolean(env.GEMINI_API_KEY), openrouter: Boolean(env.OPENROUTER_API_KEY) },
    githubOAuthConfigured: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
    rateLimiterMode: bypass ? 'bypass' : 'binding',
    rateLimiterReady: binding || bypass,
  });
}
async function identity(request, env) {
  const authorization = request.headers.get('Authorization')?.trim();
  // Bearer scheme is case-insensitive. Validate remotely, never trust JWT claims.
  const bearer = /^Bearer\s+([A-Za-z0-9._~-]+={0,2})$/i.exec(authorization || '');
  if (!bearer) throw new GatewayError('AUTH_REQUIRED', 401);
  const config = authConfig(env);
  const res = await upstream(`${config.origin}/auth/v1/user`, { headers: { apikey: config.apikey, Authorization: `Bearer ${bearer[1]}` } }, 8000, 'AUTH');
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 429) throw new GatewayError('AUTH_RATE_LIMITED', 429, res.status);
    if ([401, 403].includes(res.status)) throw new GatewayError('SESSION_EXPIRED', 401);
    if (res.status === 400) throw new GatewayError('AUTH_REQUEST_INVALID', 401);
    if (res.status === 404) throw new GatewayError('AUTH_ENDPOINT_NOT_FOUND', 503);
    throw new GatewayError('AUTH_UNAVAILABLE', 503, res.status);
  }
  let user;
  try { user = await res.json(); } catch { throw new GatewayError('AUTH_INVALID_RESPONSE', 502); }
  return typeof user?.id === 'string' && user.id ? user.id : null;
}
async function bodyJSON(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error('BAD_BODY');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('BAD_BODY');
  let size = 0; const chunks = [];
  let expired = false;
  const deadline = setTimeout(() => { expired = true; void reader.cancel().catch(() => {}); }, 10000);
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 512000) { await reader.cancel(); throw new Error('TOO_LARGE'); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.length; }
    if (expired) throw new GatewayError('REQUEST_BODY_TIMEOUT', 408);
    let value;
    try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new GatewayError('INVALID_JSON', 400); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new GatewayError('INVALID_PAYLOAD', 400);
    return value;
  } finally { clearTimeout(deadline); }
}
const cookie = (request, name) => (request.headers.get('Cookie') || '').split('; ').find(s => s.startsWith(name + '='))?.slice(name.length + 1);
async function seal(env, value, decrypt = false) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET_REQUIRED');
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SESSION_SECRET)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  if (decrypt) {
    const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    const data = JSON.parse(new TextDecoder().decode(plain));
    if (data.exp < Date.now()) throw new Error('EXPIRED');
    return data;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))));
  return btoa(String.fromCharCode(...iv, ...enc));
}
const setCookie = (name, value, age) => `${name}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=${age}`;
// Scrub before bytes leave the gateway, including error events inside HTTP-200 SSE.
function cleanPayload(value, secret) {
  if (typeof value === 'string') {
    for (const key of (Array.isArray(secret) ? secret : [secret])) if (key) value = value.split(key).join('[REDACTED]');
    return value;
  }
  if (Array.isArray(value)) return value.map(v => cleanPayload(v, secret));
  if (value && typeof value === 'object') {
    if (value.error) return { error: { message: 'Provider request failed' } };
    return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, cleanPayload(v, secret)]));
  }
  return value;
}
async function safeProviderResponse(res, key) {
  if (!res.headers.get('Content-Type')?.includes('event-stream')) {
    let payload;
    try { payload = await res.json(); } catch { throw new GatewayError('PROVIDER_INVALID_RESPONSE', 502); }
    return json(cleanPayload(payload, key));
  }
  const reader = res.body.getReader(); const decoder = new TextDecoder(); const encoder = new TextEncoder();
  let pending = '';
  return new Response(new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        pending += decoder.decode(value, { stream: !done });
        if (pending.length > 1000000) throw new Error('STREAM_LIMIT');
        const lines = pending.split('\n'); pending = done ? '' : lines.pop();
        for (const line of lines) {
          if (line.startsWith('data:') && line.slice(5).trim() !== '[DONE]') {
            try { controller.enqueue(encoder.encode('data: ' + JSON.stringify(cleanPayload(JSON.parse(line.slice(5)), key)) + '\n')); } catch { /* discard malformed events */ }
          } else if (!line || line.startsWith('data: [DONE]')) controller.enqueue(encoder.encode(line + '\n'));
        }
        if (done) controller.close();
      } catch { await reader.cancel().catch(() => {}); controller.error(new Error('Provider stream ended')); }
    }, cancel() { return reader.cancel(); },
  }), { headers: { ...headers, 'Content-Type': 'text/event-stream' } });
}
function publicKey(key = '') {
  if (key.startsWith('sb_publishable_')) return key;
  try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon' ? key : ''; } catch { return ''; }
}
export async function onRequest({ request, env }) {
  try {
    const url = new URL(request.url); const path = url.pathname;
    if (request.method === 'GET' && path === '/api/health') return await health(env);
    if (request.method === 'GET' && path === '/api/config') return json({
      publicMode: true, supabaseUrl: env.SUPABASE_URL || '', supabaseKey: publicKey(String(env.SUPABASE_ANON_KEY || '').trim()),
      githubOAuth: !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.SESSION_SECRET),
    });
    if (Number(request.headers.get('Content-Length')) > 512000) return failure(413, 'REQUEST_TOO_LARGE');
    if (request.method !== 'GET' && request.method !== 'POST') return failure(405, 'METHOD_NOT_ALLOWED');
    if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return failure(403, 'ORIGIN_DENIED');
    if (!await limited(env, `ip:${request.headers.get('CF-Connecting-IP') || 'unknown'}`)) return json({ error: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
    const connectorContext = { request, env, helpers: { json, seal, cookie, setCookie, upstream, publicKey, bodyJSON } };
    if (request.method === 'GET' && /^\/api\/connectors\/(supabase|github)\/(authorize|callback)$/.test(path)) {
      return await connectorOAuth(connectorContext);
    }
    // Callback is protected by expiring encrypted state cookie, not a browser-visible access token.
    if (path === '/api/github/callback' && request.method === 'GET') {
      const state = await seal(env, cookie(request, 'studio_oauth'), true);
      if (!state.nonce || url.searchParams.get('state') !== state.nonce || !url.searchParams.get('code')) return failure(403, 'INVALID_OAUTH_STATE');
      const res = await upstream('https://github.com/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: url.searchParams.get('code'), redirect_uri: `${url.origin}/api/github/callback` }) });
      const token = await res.json();
      if (!res.ok || !token.access_token) return failure(502, 'OAUTH_FAILED');
      const value = await seal(env, { uid: state.uid, token: token.access_token, exp: Date.now() + 3600000 });
      const h = new Headers({ ...headers, Location: '/?github=connected' });
      h.append('Set-Cookie', setCookie('studio_github', value, 3600)); h.append('Set-Cookie', setCookie('studio_oauth', '', 0));
      return new Response(null, { status: 303, headers: h });
    }
    const uid = await identity(request, env);
    if (!uid) return failure(401, 'SIGN_IN_REQUIRED');
    if (!await limited(env, `user:${uid}`)) return json({ error: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
    if (path.startsWith('/api/connectors/')) {
      return await connectorOAuth({ ...connectorContext, uid }) || failure(404, 'NOT_FOUND');
    }
    if (path === '/api/providers/status' && request.method === 'GET') {
      return json(Object.fromEntries(Object.keys(KEYS).map(provider => [provider, !!providerKey(env, provider)])));
    }
    // Temporary opt-in owner gate. Never returns server environment secrets.
    if (path === '/api/migration/authorize' && request.method === 'POST') {
      const expires = Date.parse(env.MIGRATION_EXPORT_UNTIL || '');
      if (env.MIGRATION_EXPORT_ENABLED !== 'true' || !env.OWNER_USER_ID ||
          uid !== env.OWNER_USER_ID || !Number.isFinite(expires) || expires <= Date.now()) {
        return failure(403, 'MIGRATION_EXPORT_DISABLED');
      }
      return json({ authorized: true, userId: uid, expiresAt: new Date(expires).toISOString() });
    }
    if (path === '/api/github/start' && request.method === 'POST') {
      // Compatibility alias: old clients must launch the same PKCE flow and
      // registered callback as the connector toolbar, not /api/github/callback.
      const authorizeURL = new URL('/api/connectors/github/authorize', url.origin);
      return await connectorOAuth({ ...connectorContext, request: new Request(authorizeURL, request), uid });
    }
    if (path === '/api/github/request' && request.method === 'POST') {
      const session = await seal(env, cookie(request, 'studio_github'), true);
      if (session.uid !== uid) return failure(403, 'ACCOUNT_MISMATCH');
      const b = await bodyJSON(request);
      const ghURL = new URL(b.path, 'https://api.github.com');
      if ([...ghURL.searchParams.keys()].some(k => !['ref', 'recursive'].includes(k))) return failure(400, 'INVALID_GITHUB_REQUEST');
      const cleanPath = ghURL.pathname;
      if (!['GET', 'POST', 'PUT'].includes(b.method) || !/^\/(?:user(?:\/repos)?|repos\/[\w.-]+\/[\w.-]+(?:\/(?:contents(?:\/[\w./-]+)?|git\/trees\/[\w.-]+|pages))?)$/.test(cleanPath) || !b.path.startsWith('/') || b.path.startsWith('//') || b.path.includes('..')) return failure(400, 'INVALID_GITHUB_REQUEST');
      const res = await upstream(`https://api.github.com${b.path}`, { method: b.method, headers: { Authorization: `Bearer ${session.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'Abu-Ali-Studio', 'Content-Type': 'application/json' }, body: b.method === 'GET' ? undefined : JSON.stringify(b.body) });
      if (!res.ok) return failure(res.status === 404 ? 404 : 502, 'GITHUB_REQUEST_FAILED');
      return new Response(res.body, { headers: { ...headers, 'Content-Type': 'application/json' } });
    }
    if (path === '/api/images/generate' && request.method === 'POST') {
      const b=await bodyJSON(request);
      if(typeof b.prompt!=='string'||!b.prompt.trim()||b.prompt.length>4000||!(/^[a-z0-9-]{1,64}$/i.test(b.model||'flux')))return failure(400,'INVALID_IMAGE_REQUEST');
      const key=String(request.headers.get('X-Image-Key')||env.POLLINATIONS_API_KEY||'').trim();
      // Current generation API requires a configured provider credential. Never
      // treat an HTML/free-service landing page as a successful image.
      if(!key)return failure(503,'IMAGE_PROVIDER_NOT_CONFIGURED');
      const target=new URL('https://gen.pollinations.ai/image/'+encodeURIComponent(b.prompt.trim()));
      for(const field of ['width','height'])target.searchParams.set(field,String(Math.max(256,Math.min(Number(b[field])||1024,2048))));
      target.searchParams.set('model',b.model||'flux');target.searchParams.set('nologo','true');
      if(Number.isSafeInteger(b.seed))target.searchParams.set('seed',String(b.seed));
      if(b.enhance)target.searchParams.set('enhance','true');
      const result=await upstream(target.href,{headers:{Authorization:'Bearer '+key,Accept:'image/*'}},60000,'IMAGE');
      if(!result.ok){await result.body?.cancel();return json({error:result.status===429||result.status===402?'IMAGE_RATE_LIMITED':'IMAGE_GENERATION_FAILED'},result.status===429||result.status===402?429:502);}
      const type=(result.headers.get('Content-Type')||'').split(';')[0].toLowerCase();
      if(!['image/png','image/jpeg','image/webp','image/gif'].includes(type)){await result.body?.cancel();return failure(502,'INVALID_IMAGE_RESPONSE');}
      const reader=result.body?.getReader();if(!reader)return failure(502,'INVALID_IMAGE_RESPONSE');
      let size=0,expired=false;const chunks=[];const timer=setTimeout(()=>{expired=true;void reader.cancel().catch(()=>{});},60000);
      try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8*1024*1024){await reader.cancel();return failure(502,'IMAGE_TOO_LARGE');}chunks.push(value);}}finally{clearTimeout(timer);}
      if(expired)return failure(504,'IMAGE_TIMEOUT');
      const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
      if(!size)return failure(502,'IMAGE_PAYLOAD_EMPTY');
      const valid=type==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:type==='image/gif'?String.fromCharCode(...bytes.slice(0,6)).match(/^GIF8[79]a$/):String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
      if(!valid)return failure(502,'INVALID_IMAGE_RESPONSE');
      return new Response(bytes,{headers:{...headers,'Content-Type':type}});
    }
    const match = path.match(/^\/api\/ai\/(groq|gemini|openrouter)\/(.+)$/);
    if (!match) return failure(404, 'NOT_FOUND');
    const [, provider, route] = match;
    const allowed = provider === 'gemini' ? /^(?:models|models\/[\w.%-]+:(?:streamGenerateContent|generateContent))$/ : /^(?:models|chat\/completions|auth\/key)$/;
    if (!allowed.test(route) || (request.method === 'GET') !== ['models', 'auth/key'].includes(route)) return failure(400, 'INVALID_AI_ROUTE');
    const key = providerKey(env, provider, request);
    if (!key) return failure(503, 'PROVIDER_NOT_CONFIGURED');
    const b = request.method === 'POST' ? await bodyJSON(request) : null;
    if (b) {
      if (provider === 'gemini') { b.generationConfig = { ...b.generationConfig, maxOutputTokens: 4096, candidateCount: 1 }; }
      else { b.max_tokens = 4096; b.n = 1; delete b.max_completion_tokens; }
    }
    const target = `${BASES[provider]}/${route}${provider === 'gemini' && route.includes('streamGenerateContent') ? '?alt=sse' : ''}`;
    const res = await upstream(target, { method: request.method, headers: { 'Content-Type': 'application/json', ...(provider === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }) }, body: b ? JSON.stringify(b) : undefined }, 60000, 'PROVIDER');
    if (!res.ok) {
      await res.body?.cancel();
      // Forward useful structured diagnostics, never raw upstream errors/headers.
      return json({ error: 'PROVIDER_REQUEST_FAILED', provider, upstreamStatus: res.status }, res.status === 429 ? 429 : 502);
    }
    // No upstream headers, token metadata or raw errors forwarded.
    if (route === 'auth/key') { await res.body?.cancel(); return json({ ok: true }); }
    return await safeProviderResponse(res, [key, ...Object.values(KEYS).map(name => env[name]).filter(Boolean)]);
  } catch (e) {
    if (e?.message === 'RATE_LIMITER_REQUIRED' || e?.message === 'LIMITER_UNAVAILABLE') return failure(503, e.message);
    if (e instanceof GatewayError) return json({ error: e.code,
      ...(e.code.startsWith('AUTH_') ? { service: 'supabase', upstreamStatus: e.upstreamStatus } : {}),
    }, e.status, e.code === 'AUTH_RATE_LIMITED' ? { 'Retry-After': '60' } : {});
    if (e?.message === 'TOO_LARGE') return failure(413, 'REQUEST_TOO_LARGE');
    if (e?.message === 'BAD_BODY') return failure(400, 'INVALID_CONTENT_TYPE');
    // Last-resort sanitized error: no raw exception messages or credentials.
    return failure(503, 'INTERNAL_GATEWAY_ERROR');
  }
}
