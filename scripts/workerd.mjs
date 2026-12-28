/** Real Workers runtime regression: no Node fetch replacement can detect this. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Miniflare } from 'miniflare';
const gateway = fs.readFileSync('functions/api/[[path]].js', 'utf8').replace("import {checkApiRateLimit,rateTier,limiterMode} from '../../lib/api-rate-limiter.js';","import {checkApiRateLimit,rateTier,limiterMode} from './api-rate-limiter.js';").replace("import {cloudflareConnector} from '../../lib/cloudflare-connector.js';","import {cloudflareConnector} from './cloudflare-connector.js';").replace("import { connectorOAuth } from '../../lib/connector-oauth.js';", "import { connectorOAuth } from './connector-oauth.js';");
const bindings = {
  SUPABASE_URL: 'https://auth.test', SUPABASE_ANON_KEY: 'sb_publishable_runtime-test',
  GROQ_API_KEY: 'test-runtime-server-secret', GEMINI_API_KEY: 'test-gemini-secret', OPENROUTER_API_KEY: 'test-router-secret',
  NVIDIA_API_KEY:'nvapi-runtime-server-fixture-secret',
  POLLINATIONS_API_KEY:'test-image-server-key',
  ALLOW_MISSING_API_RATE_LIMITER: 'true',
  SESSION_SECRET: 'runtime-confirmation-secret-more-than-32-characters',
  CLOUDFLARE_API_TOKEN:'CF_runtime_server_env_fixture_12345678901234567890',
  CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
};
let mode = 'ok', calls = [], checks = 0;
const check = (name, value) => { assert.ok(value, name); checks++; console.log(`  ✓ ${name}`); };
const mf = new Miniflare({
  // npm's workerd currently supports dates through 2026-08-06. Keep the
  // redirect-error opt-in absent, as in the production wrangler.toml.
  compatibilityDate: '2026-08-06',
  modules: [{type:'ESModule',path:'gateway.js',contents:`${gateway}\nimport {issueConfirmation,verifyConfirmation} from './connector-confirmations.js';\nexport default { async fetch(request, env) { if(new URL(request.url).pathname==='/api/__hmac_test'){const prepared=await issueConfirmation(env,'runtime-owner',{op:{action:'create_branch',branch:'abu-ali/runtime'},binding:'runtime'});const claims=await verifyConfirmation(env,'runtime-owner',prepared.id);const confirmed=await issueConfirmation(env,'runtime-owner',claims.record,claims);const checked=await verifyConfirmation(env,'runtime-owner',confirmed.id);return Response.json({valid:checked.stage==='confirmed'&&claims.jti===checked.jti&&claims.exp===checked.exp});} return onRequest({request, env}); } };`},{type:'ESModule',path:'database-plan.js',contents:fs.readFileSync('public/js/database-plan.js','utf8')},{type:'ESModule',path:'github-ci.js',contents:fs.readFileSync('lib/github-ci.js','utf8')},{type:'ESModule',path:'connector-oauth.js',contents:fs.readFileSync('lib/connector-oauth.js','utf8')},{type:'ESModule',path:'connector-operations.js',contents:fs.readFileSync('lib/connector-operations.js','utf8')},{type:'ESModule',path:'connector-confirmations.js',contents:fs.readFileSync('lib/connector-confirmations.js','utf8')},{type:'ESModule',path:'api-rate-limiter.js',contents:fs.readFileSync('lib/api-rate-limiter.js','utf8')},{type:'ESModule',path:'cloudflare-connector.js',contents:fs.readFileSync('lib/cloudflare-connector.js','utf8')}],
  bindings,
  outboundService: async request => {
    calls.push({url: request.url, apikey: request.headers.get('apikey'), auth: request.headers.get('Authorization')});
    if (mode === 'redirect') return new Response(null, {status:302,headers:{Location:'https://must-not-follow.test/stolen'}});
    if (request.url.endsWith('/auth/v1/health')) return Response.json({ok:true});
    if (request.url.endsWith('/auth/v1/user') && ['auth500','auth429'].includes(mode)) return Response.json({message:'private secret diagnostic'}, {status:mode==='auth500'?500:429});
    if (request.url.endsWith('/auth/v1/user')) return mode === 'expired' ? Response.json({error:'expired'}, {status:401}) : Response.json({id:'runtime-owner'});
    if(request.url.includes('/rest/v1/studio_cloudflare_connections'))return Response.json([]);
    if(request.url.includes('/rest/v1/rpc/studio_confirmation_ready'))return Response.json(true);
    if(request.url.startsWith('https://api.cloudflare.com/client/v4/'))return Response.json({success:true,result:[]});
    if (mode === 'provider-redirect') return new Response(null, {status:307,headers:{Location:'https://must-not-follow.test/stolen'}});
    if(request.url.startsWith('https://gen.pollinations.ai/image/'))return new Response(Uint8Array.from([137,80,78,71,13,10,26,10]),{headers:{'Content-Type':'image/png'}});
    return new Response('data: {"choices":[{"delta":{"content":"Runtime works"}}]}\n\ndata: [DONE]\n\n', {headers:{'Content-Type':'text/event-stream'}});
  },
});
const request = (path, options = {}) => mf.dispatchFetch(`https://studio.test/api/${path}`, options);
const auth = {Authorization:'Bearer runtime-user-jwt'};
try {
  check('Pages HMAC signing/verifying and confirmed-stage transition work in actual workerd',(await (await request('__hmac_test')).json()).valid===true);
  const health = await (await request('health')).json();
  check('actual workerd health reaches Supabase without redirect-error opt-in',health.supabaseReachable===true && health.supabaseStatus===200);
  check('health sends only configured apikey, not a user/provider token',calls[0].apikey===bindings.SUPABASE_ANON_KEY && calls[0].auth===null);
  check('actual workerd verifies session and discovers server keys',(await request('providers/status',{headers:auth})).status===200);
  check('verification uses exact user bearer and project apikey',calls.at(-1).auth===auth.Authorization && calls.at(-1).apikey===bindings.SUPABASE_ANON_KEY);
  for (const [provider,route] of [['groq','chat/completions'],['gemini','models/test:streamGenerateContent'],['openrouter','chat/completions']]) {
    const response=await request(`ai/${provider}/${route}`,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({model:'test',messages:[{role:'user',content:'hello'}],contents:[{role:'user',parts:[{text:'hello'}]}]})});
    const text=await response.text();
    check(`${provider} authenticated inference works in workerd without local key`,response.status===200 && text.includes('Runtime works') && !text.includes(bindings.GROQ_API_KEY));
  }
  const image=await request('images/generate',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({prompt:'Golden gate',model:'flux'})});
  check('actual workerd returns validated binary image',image.status===200&&image.headers.get('Content-Type')==='image/png'&&(await image.arrayBuffer()).byteLength===8);
  check('image key only reaches pinned provider in workerd',calls.at(-1).url.startsWith('https://gen.pollinations.ai/image/')&&calls.at(-1).auth==='Bearer '+bindings.POLLINATIONS_API_KEY);
  mode='redirect';calls=[];
  const redirectedHealth=await (await request('health')).json();
  check('health rejects redirects without following destination',redirectedHealth.supabaseReachable===false && calls.length===1 && !calls.some(c=>c.url.includes('must-not-follow')));
  calls=[];
  const redirect=await request('providers/status',{headers:auth});
  check('auth redirects fail closed and never forward credentials',redirect.status===502 && (await redirect.json()).error==='AUTH_REDIRECT_DENIED' && calls.length===1);
  mode='provider-redirect';calls=[];
  const providerRedirect=await request('ai/groq/models',{headers:auth});
  check('provider redirects fail closed without leaking key to another host',providerRedirect.status===502 && (await providerRedirect.json()).error==='PROVIDER_REDIRECT_DENIED' && calls.length===2);
  for (const [testMode,upstreamStatus,code,status] of [['auth500',500,'AUTH_UNAVAILABLE',503],['auth429',429,'AUTH_RATE_LIMITED',429]]) {
    mode=testMode;
    const healthWhileUserFails=await (await request('health')).json();
    check(`${testMode}: health can succeed while user verification fails`,healthWhileUserFails.supabaseReachable===true);
    const rejected=await request('providers/status',{headers:auth});
    const detail=await rejected.json();
    check(`${testMode}: safe diagnostic preserves real verification status`,rejected.status===status && detail.error===code && detail.upstreamStatus===upstreamStatus && detail.service==='supabase' && !JSON.stringify(detail).includes('private'));
    if (status===429) check('auth throttling supplies retry-after',rejected.headers.get('Retry-After')==='60');
  }
  mode='expired';
  const expired=await request('providers/status',{headers:auth});
  check('expired session still returns 401 in actual workerd',expired.status===401 && (await expired.json()).error==='SESSION_EXPIRED');
  check('anonymous inference still requires authentication',(await request('ai/groq/models')).status===401);
  mode='ok';
  const cloudflareStatus=await (await request('connectors/cloudflare/status?workspaceId=primary',{headers:auth})).json();
  check('actual Pages runtime detects server environment Cloudflare token without client credential',cloudflareStatus.connected===true&&cloudflareStatus.source==='server_env'&&!JSON.stringify(cloudflareStatus).includes(bindings.CLOUDFLARE_API_TOKEN));
  check('environment resources work in actual workerd',(await request('connectors/cloudflare/resources?workspaceId=primary',{headers:auth})).ok);
  check('runtime sends environment credential only to Cloudflare',calls.filter(c=>c.url.startsWith('https://api.cloudflare.com/')).every(c=>c.auth==='Bearer '+bindings.CLOUDFLARE_API_TOKEN));
  const nimStatus=await (await request('providers/status',{headers:auth})).json();
  check('workerd detects NVIDIA env key safely',nimStatus.nvidia===true&&!JSON.stringify(nimStatus).includes(bindings.NVIDIA_API_KEY));
  const nimResponse=await request('ai/nvidia/chat/completions',{method:'POST',headers:{...auth,Origin:'https://studio.test','Content-Type':'application/json'},body:JSON.stringify({model:'deepseek-ai/deepseek-r1',messages:[{role:'user',content:'reason'}],stream:true})});
  check('workerd NVIDIA route streams successfully',nimResponse.ok&&(await nimResponse.text()).includes('Runtime works'));
  check('workerd NVIDIA fixed upstream receives only server bearer',calls.some(c=>c.url==='https://integrate.api.nvidia.com/v1/chat/completions'&&c.auth==='Bearer '+bindings.NVIDIA_API_KEY));
  console.log(`WORKERD PASSED: ${checks} checks`);
} finally { await mf.dispose(); }
