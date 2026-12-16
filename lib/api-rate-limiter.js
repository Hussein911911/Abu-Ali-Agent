/** No credentials/raw IPs retained. Native/service binding authoritative when present. */
const WINDOW=60000;
export const RATE_POLICIES={ai:{ip:30,user:12,weight:3},read:{ip:180,user:90,weight:1},write:{ip:60,user:20,weight:1},general:{ip:120,user:60,weight:1}};
export function rateTier(path,method){
 if(/^\/api\/(?:ai\/.*(?:chat\/completions|generateContent|streamGenerateContent)|images\/generate)/i.test(path))return 'ai';
 if(method==='GET'||/\/request$/.test(path))return 'read';
 if(/^\/api\/connectors\//.test(path))return 'write';
 return 'general';
}
export function limiterMode(env){return env.API_RATE_LIMITER?.limit?'native':env.API_RATE_LIMITER?.fetch?'service':env.API_RATE_LIMITER?'unavailable':'bounded-local';}
export function createApiRateLimiter({clock=()=>Date.now(),maxEntries=5000}={}){
 const counters=new Map();let sweepAt=0,salt;
 const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 return async function check(env,{subject,tier='general',scope='ip'}){
  const now=clock(),policy=RATE_POLICIES[tier]||RATE_POLICIES.general;
  salt||=crypto.randomUUID();
  const key=await hash(String(env.SESSION_SECRET||salt)+':abu-ali-api:v2:'+scope+':'+tier+':'+subject);
  const binding=env.API_RATE_LIMITER;
  if(binding){
   try{
    // Existing bindings have a configured fixed quota. Weight inference more heavily.
    for(let i=0;i<(scope==='user'?policy.weight:1);i++){
     let allowed;
     if(binding.limit){const result=await binding.limit({key});if(typeof result?.success!=='boolean')throw new Error();allowed=result.success;}
     else if(binding.fetch){const response=await binding.fetch('https://limiter.internal/',{method:'POST',body:key,signal:AbortSignal.timeout(3000)});if(!response.ok)throw new Error();const result=await response.json();if(typeof result?.success!=='boolean')throw new Error();allowed=result.success;}
     else throw new Error();
     if(!allowed)return {allowed:false,retryAfter:60};
    }
    return {allowed:true};
   }catch{throw new Error('LIMITER_UNAVAILABLE');}
  }
  // Per-isolate fixed windows; bounded best-effort fallback, NOT a global quota ledger.
  if(now>=sweepAt){for(const [id,row] of counters)if(row.until<=now)counters.delete(id);sweepAt=now+WINDOW;}
  let row=counters.get(key);
  if(!row||row.until<=now){
   if(!row&&counters.size>=maxEntries)return {allowed:false,retryAfter:60}; // do not evict active quotas
   row={count:0,until:now+WINDOW};counters.set(key,row);
  }
  const retryAfter=Math.max(1,Math.ceil((row.until-now)/1000));
  if(row.count>=policy[scope])return {allowed:false,retryAfter};
  row.count++;return {allowed:true};
 };
}
export const checkApiRateLimit=createApiRateLimiter();
