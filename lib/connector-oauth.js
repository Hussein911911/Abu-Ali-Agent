import {inspectCI} from './github-ci.js';
import {confirmationRPC} from './connector-confirmations.js';
import { connectorOperation } from './connector-operations.js';
/** Native OAuth connectors: encrypted HttpOnly server sessions, no management tokens in JS. */
const PROVIDERS = {
  supabase: { id: 'SUPABASE_OAUTH_CLIENT_ID', secret: 'SUPABASE_OAUTH_CLIENT_SECRET', authorize: 'https://api.supabase.com/v1/oauth/authorize', token: 'https://api.supabase.com/v1/oauth/token' },
  github: { id: 'GITHUB_CLIENT_ID', secret: 'GITHUB_CLIENT_SECRET', authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token' },
};
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const cookieName = (provider, kind) => `studio_connector_${provider}_${kind}`;
// One callback for both authorization and token exchange. Resolve against the
// request origin, never a forwarded host, referrer, or caller-supplied redirect.
const callbackURL = (origin, provider) => new URL(`/api/connectors/${provider}/callback`, origin).href;

export async function connectorOAuth({ request, env, uid, helpers }) {
  const { json, seal, cookie, setCookie, upstream, publicKey } = helpers;
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/api\/connectors\/(supabase|github)\/(authorize|callback|status|projects|select|repositories|disconnect|request|ci|prepare|confirm|execute)$/);
  if (!match) return null;
  const [, provider, action] = match;
  const workspaceId=url.searchParams.get('workspaceId')||'primary';
  if(!/^(?:primary|[a-f0-9-]{36})$/.test(workspaceId))return json({error:'INVALID_WORKSPACE'},400);
  const cfg = PROVIDERS[provider];
  const fail = (status, error) => {
    if (action !== 'callback') return json({ error }, status);
    const nonce = random();
    const message = JSON.stringify({type:'CONNECTOR_OAUTH_ERROR',provider,error});
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connection not completed</title><style>body{font:16px system-ui;background:#f8fafc;color:#1e293b;padding:48px 20px;text-align:center}button{padding:14px 20px;border:0;border-radius:12px;background:#111827;color:white}</style><h1>Connection not completed</h1><p>Please return to Abu Ali Studio and try again.</p><button id="return">Return to Studio</button><script nonce="${nonce}">if(window.opener)window.opener.postMessage(${message},window.location.origin);document.getElementById('return').onclick=function(){if(window.opener)window.close();else window.location.replace('/')};</script></html>`;
    return new Response(html,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'`}});
  };
  const stateName = cookieName(provider, 'state');
  const sessionCookie=ws=>cookieName(provider,ws==='primary'?'session':'session_'+ws);
  let sessionName=sessionCookie(workspaceId);
  const ready = () => env[cfg.id] && env[cfg.secret] && env.SESSION_SECRET?.length >= 32;
  const put = async (name, value, age) => {
    const encrypted = await seal(env, value);
    if (encrypted.length > 3600) throw new Error('CONNECTOR_SESSION_TOO_LARGE');
    return setCookie(name, encrypted, age);
  };
  const read = async name => {
    try { return await seal(env, cookie(request, name), true); } catch { return null; }
  };
  async function tokenRequest(params) {
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
    if (provider === 'supabase') headers.Authorization = `Basic ${btoa(`${env[cfg.id]}:${env[cfg.secret]}`)}`;
    else { params.client_id = env[cfg.id]; params.client_secret = env[cfg.secret]; }
    const res = await upstream(cfg.token, { method: 'POST', headers, body: new URLSearchParams(params).toString() }, 15000, 'CONNECTOR');
    if (!res.ok) { await res.body?.cancel(); throw new Error('CONNECTOR_EXCHANGE_FAILED'); }
    const token = await res.json();
    if (typeof token.access_token !== 'string' || !token.access_token) throw new Error('CONNECTOR_EXCHANGE_FAILED');
    return token;
  }
  try {
    // POST creates an expiring, browser-bound launch ticket; GET redirects the popup.
    if (action === 'authorize' && request.method === 'POST') {
      if (!uid) return fail(401, 'AUTH_REQUIRED');
      if (!ready()) return fail(503, 'CONNECTOR_OAUTH_NOT_CONFIGURED');
      const nonce = random(), verifier = random();
      const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      const state = { uid, workspaceId, nonce, verifier, challenge, exp: Date.now() + 600000 };
      return json({ url: `${url.origin}${url.pathname}?state=${nonce}` }, 200, { 'Set-Cookie': await put(stateName, state, 600) });
    }
    if (action === 'authorize' && request.method === 'GET') {
      if (!ready()) return fail(503, 'CONNECTOR_OAUTH_NOT_CONFIGURED');
      const state = await read(stateName);
      if (!state?.uid || state.nonce !== url.searchParams.get('state')) return fail(403, 'INVALID_OAUTH_STATE');
      const target = new URL(cfg.authorize);
      target.search = new URLSearchParams({ client_id: env[cfg.id], redirect_uri: callbackURL(url.origin, provider), response_type: 'code', state: state.nonce, code_challenge: state.challenge, code_challenge_method: 'S256', ...(provider === 'github' ? { scope: 'repo' } : {}) });
      return new Response(null, { status: 302, headers: { Location: target.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    }
    if (action === 'callback' && request.method === 'GET') {
      if (!ready()) return fail(503, 'CONNECTOR_OAUTH_NOT_CONFIGURED');
      const state = await read(stateName);
      if (!state?.uid || !state.verifier || state.nonce !== url.searchParams.get('state')) return fail(403, 'INVALID_OAUTH_STATE');
      if (url.searchParams.get('error') || !url.searchParams.get('code')) {const response = fail(400,'CONNECTOR_AUTHORIZATION_CANCELLED');response.headers.append('Set-Cookie',setCookie(stateName,'',0));return response;}
      const token = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code'), code_verifier: state.verifier, redirect_uri: callbackURL(url.origin, provider) });
      const seconds = Math.max(60, Math.min(Number(token.expires_in) || 3600, 86400));
      sessionName=sessionCookie(state.workspaceId||'primary');
      const session = { workspaceId:state.workspaceId||'primary', uid: state.uid, access: token.access_token, refresh: token.refresh_token || '', tokenExp: Date.now() + seconds * 1000, exp: Date.now() + 7 * 86400000 };
      const nonce = random();
      const message = JSON.stringify({ type: 'CONNECTOR_OAUTH_SUCCESS', provider });
      const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connected · Abu Ali Studio</title><style>body{font:16px system-ui;background:#f8fafc;color:#0b0f17;display:grid;place-content:center;min-height:90vh;text-align:center}button{padding:14px 24px;border:0;border-radius:12px;background:#10b981;color:#fff;cursor:pointer}</style><main><h1>Connected ✓</h1><p>You can return to Abu Ali Studio.</p><button id="close">Return to Studio</button></main><script nonce="${nonce}">function finish(){if(window.opener){window.opener.postMessage(${message},window.location.origin);window.close()}}document.getElementById('close').onclick=function(){finish();if(!window.opener)window.location.replace('/')};finish();</script></html>`;
      const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` });
      headers.append('Set-Cookie', await put(sessionName, session, 7 * 86400));
      if (provider === 'github') headers.append('Set-Cookie', await put('studio_github', { uid: state.uid, token: session.access, exp: session.tokenExp }, seconds));
      headers.append('Set-Cookie', setCookie(stateName, '', 0));
      return new Response(html, { headers });
    }
    if (!uid) return fail(401, 'AUTH_REQUIRED');
    if (action === 'disconnect' && request.method === 'POST') {
      const response = json({ connected: false });
      response.headers.append('Set-Cookie', setCookie(sessionName, '', 0));
      response.headers.append('Set-Cookie', setCookie(stateName, '', 0));
      if (provider === 'github') response.headers.append('Set-Cookie', setCookie('studio_github', '', 0));
      return response;
    }
    let session = await read(sessionName);
    const bound = session?.uid === uid && (session.workspaceId||'primary')===workspaceId;
    if (action === 'status' && request.method === 'GET') {
      let guardReady=false;
      if(bound&&env.SESSION_SECRET?.length>=32){try{guardReady=await confirmationRPC(env,request.headers.get('Authorization'),upstream,'studio_confirmation_ready');}catch{/* Reads remain available while migration/store is unavailable. */}}
      return json({ configured: !!ready(), connected: !!(bound && (session.tokenExp > Date.now() || session.refresh)), selected: bound ? session.selected || null : null, guardReady, guardMode:'pages-hmac-studio-replay', repositories: bound ? session.repositories || [] : [] });
    }
    if (!bound) return fail(401, 'CONNECTOR_SIGN_IN_REQUIRED');
    let changed = false;
    if (session.tokenExp < Date.now() + 60000) {
      if (!session.refresh) return fail(401, 'CONNECTOR_SESSION_EXPIRED');
      const token = await tokenRequest({ grant_type: 'refresh_token', refresh_token: session.refresh });
      session = { ...session, access: token.access_token, refresh: token.refresh_token || session.refresh, tokenExp: Date.now() + Math.max(60, Math.min(Number(token.expires_in) || 3600, 86400)) * 1000 };
      changed = true;
    }
    async function get(path) {
      const base = provider === 'supabase' ? 'https://api.supabase.com/v1' : 'https://api.github.com';
      const response = await upstream(`${base}${path}`, { headers: { Authorization: `Bearer ${session.access}`, Accept: 'application/json', 'User-Agent': 'Abu-Ali-Studio' } }, 15000, 'CONNECTOR');
      if (!response.ok) { await response.body?.cancel(); throw new Error(response.status === 401 ? 'CONNECTOR_SESSION_EXPIRED' : response.status === 429 ? 'CONNECTOR_RATE_LIMITED' : 'CONNECTOR_API_FAILED'); }
      return response.json();
    }
    const reply = async value => {
      const response = json(value);
      if (changed) {
        response.headers.append('Set-Cookie', await put(sessionName, session, 7 * 86400));
        if (provider === 'github') response.headers.append('Set-Cookie', await put('studio_github', {uid,token:session.access,exp:session.tokenExp}, Math.max(1,Math.floor((session.tokenExp-Date.now())/1000))));
      }
      return response;
    };
    if(provider==='github'&&action==='ci'&&request.method==='GET'){
      try{return reply(await inspectCI({session,repo:url.searchParams.get('repo'),runId:url.searchParams.get('runId'),upstream}));}
      catch(error){return json({error:/^CI_[A-Z_]+$/.test(error.message)?error.message:'CI_UNAVAILABLE',...(Number.isInteger(error.upstreamStatus)?{upstreamStatus:error.upstreamStatus}:{})},error.status||502);}
    }
    if (['prepare','confirm','execute'].includes(action) && request.method === 'POST') {
      if(request.headers.get('Origin')!==url.origin)return fail(403,'ORIGIN_DENIED');
      const body=await helpers.bodyJSON(request);
      const response=await connectorOperation({provider,action,body,session,uid,env,upstream,json,publicKey,studioJWT:request.headers.get('Authorization')});
      if(changed)response.headers.append('Set-Cookie',await put(sessionName,session,7*86400));
      return response;
    }
    if (provider === 'supabase' && action === 'projects' && request.method === 'GET') {
      const [orgs, projects] = await Promise.all([get('/organizations'), get('/projects')]);
      return reply({ organizations: orgs.map(o => ({ id: o.id, name: o.name, slug: o.slug })), projects: projects.map(p => ({ ref: p.id, name: p.name, organization_id: p.organization_id, status: p.status })) });
    }
    if (provider === 'github' && action === 'repositories' && request.method === 'GET') {
      const page = Math.max(1, Math.min(Number(url.searchParams.get('page')) || 1, 100));
      const repos = await get(`/user/repos?per_page=100&sort=updated&page=${page}`);
      return reply({ repositories: repos.map(r => ({ id: r.id, name: r.full_name, private: !!r.private, default_branch: r.default_branch })), nextPage: repos.length === 100 ? page + 1 : null });
    }
    if (provider === 'github' && action === 'request' && request.method === 'POST') {
      const body = await helpers.bodyJSON(request);
      if (typeof body.path !== 'string') return fail(400, 'INVALID_GITHUB_REQUEST');
      if(body.method && body.method!=='GET')return fail(403,'WRITE_REQUIRES_CONFIRMATION');
      if(body.path==='/user')return reply(await get('/user'));
      const authorizedRepos = session.repositories || (session.selected?.repository ? [session.selected.repository] : []);
      const repo = authorizedRepos.find(name => body.path === `/repos/${name}` || body.path?.startsWith(`/repos/${name}/`) || body.path?.startsWith(`/repos/${name}?`));
      const prefix = `/repos/${repo}`;
      if (!repo) return fail(403, 'REPOSITORY_ACCESS_DENIED');
      if (typeof body.path !== 'string' || body.path.includes('..') || body.path.includes('\\') || /%2f|%5c|%2e/i.test(body.path)) return fail(400, 'INVALID_GITHUB_REQUEST');
      const target = new URL(body.path, 'https://api.github.com');
      if (target.origin !== 'https://api.github.com' || !(target.pathname === prefix || target.pathname.startsWith(`${prefix}/`)) ||
        (body.method && body.method !== 'GET') ||
        [...target.searchParams.keys()].some(k => !['ref','recursive','per_page','state'].includes(k)) ||
        !/^(?:|\/contents(?:\/[\w./%-]+)?|\/git\/trees\/[\w.-]+|\/commits|\/pulls(?:\/[1-9][0-9]*)?)$/.test(target.pathname.slice(prefix.length))) return fail(403, 'REPOSITORY_ACCESS_DENIED');
      const response = await upstream(target.href, { method: 'GET', headers: { Authorization: `Bearer ${session.access}`, Accept:'application/vnd.github+json', 'User-Agent':'Abu-Ali-Studio', 'Content-Type':'application/json' } }, 20000, 'CONNECTOR');
      if (!response.ok) { await response.body?.cancel(); return fail(response.status===404?404:502,'CONNECTOR_API_FAILED'); }
      return reply(await response.json());
    }
    if (action === 'select' && request.method === 'POST') {
      const length = Number(request.headers.get('Content-Length'));
      if (length > 4096) return fail(413, 'REQUEST_TOO_LARGE');
      const body = await helpers.bodyJSON(request);
      if (provider === 'supabase') {
        if (!/^[a-z0-9]{8,64}$/.test(body.project_ref || '')) return fail(400, 'INVALID_PROJECT');
        const projects = await get('/projects');
        const project = projects.find(p => p.id === body.project_ref && p.organization_id === body.org_id);
        if (!project) return fail(403, 'PROJECT_ACCESS_DENIED');
        const keys = await get(`/projects/${project.id}/api-keys`);
        const key = keys.map(k => publicKey(String(k.api_key || k.key || ''))).find(Boolean);
        if (!key) return fail(503, 'PROJECT_PUBLIC_KEY_UNAVAILABLE');
        session.selected = { selected_org_id: project.organization_id, selected_project_ref: project.id, project_url: `https://${project.id}.supabase.co`, anon_key: key, name: project.name, status: project.status || 'UNKNOWN' };
      } else {
        if (!/^[\w.-]+\/[\w.-]+$/.test(body.repository || '')) return fail(400, 'INVALID_REPOSITORY');
        const repo = await get(`/repos/${body.repository}`);
        session.selected = { repository: repo.full_name, name: repo.full_name, default_branch: repo.default_branch };
        session.repositories = [...new Set([...(session.repositories || []), repo.full_name])].slice(-12);
      }
      changed = true;
      return reply({ connected: true, selected: session.selected });
    }
    return fail(405, 'METHOD_NOT_ALLOWED');
  } catch (error) {
    // Preserve safe request-validation failures rather than disguising client
    // errors as a provider outage. Never return upstream response bodies.
    const invalid = {BAD_BODY:[415,'INVALID_CONTENT_TYPE'],TOO_LARGE:[413,'REQUEST_TOO_LARGE'],INVALID_JSON:[400,'INVALID_JSON'],INVALID_PAYLOAD:[400,'INVALID_PAYLOAD'],REQUEST_BODY_TIMEOUT:[408,'REQUEST_BODY_TIMEOUT']};
    if (Object.hasOwn(invalid, error?.message)) return fail(...invalid[error.message]);
    const known = ['CONNECTOR_SESSION_TOO_LARGE','CONNECTOR_EXCHANGE_FAILED','CONNECTOR_SESSION_EXPIRED','CONNECTOR_RATE_LIMITED','CONNECTOR_API_FAILED'];
    const code = known.includes(error?.message) ? error.message : 'CONNECTOR_UNAVAILABLE';
    return fail(code === 'CONNECTOR_SESSION_EXPIRED' ? 401 : code === 'CONNECTOR_RATE_LIMITED' ? 429 : 503, code);
  }
}
