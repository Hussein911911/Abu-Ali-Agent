import {deepMerge} from './util.js';
// Pure settings projections. Server credentials never belong in a settings row.
// Legacy data is retained locally; projections never mutate the original object.
const secretKey=/^(?:key|keys|secrets|token|access_token|refresh_token|api[_-]?key|apiToken|anonKey|password|secret|api_token|api_key|client_secret|clientSecret|headerValue|deployHookUrl|webhookUrl|.*(?:_TOKEN|_SECRET|_API_KEY|_PASSWORD)|service_role)$/i;
const clone=x=>JSON.parse(JSON.stringify(x));
export function safeSettings(settings){
 const known=[];
 function collect(value,key=''){if(!value||typeof value!=='object')return;for(const [k,v]of Object.entries(value)){if(secretKey.test(k)){const visit=x=>{if(typeof x==='string'&&x)known.push(x);else if(x&&typeof x==='object')Object.values(x).forEach(visit);};visit(v);}else collect(v,k);}}
 collect(settings);
 function clean(value){if(Array.isArray(value))return value.map(clean);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>!secretKey.test(k)&&!['supabase','legacySecretConsent'].includes(k)).map(([k,v])=>[k,clean(v)]));if(typeof value==='string'){let text=value;for(const key of known)if(key.length>=4)text=text.split(key).join('[REDACTED]');return text.replace(/(?:gh[pousr]_[\w-]+|github_pat_[\w-]+|gsk_[\w-]+|sk-[\w-]{10,}|sb_secret_[\w-]+)/g,'[REDACTED]').replace(/https?:\/\/[^\s<>"']+/g,raw=>{try{const u=new URL(raw);if(u.username||u.password||/webhook|deploy_hook/i.test(u.pathname))return '[PRIVATE URL]';return u.origin+u.pathname;}catch{return '[URL]';}});}return value;}
 const result=clean(clone(settings));for(const p of result.connectors?.profiles||[])p.secrets={};result.keys={};result.sync={...result.sync,syncKeys:false};return result;
}
export function mergeSafeSettings(local,incoming){
 const remote=safeSettings(incoming),out=deepMerge(clone(local),remote);
 out.keys=clone(local.keys||{});out.supabase=clone(local.supabase||{});
 out.github={...local.github,...remote.github,token:local.github?.token||''};out.image={...local.image,...remote.image,key:local.image?.key||''};
 out.sync={...local.sync,...remote.sync,syncKeys:local.sync?.syncKeys||false};
 const prior=local.connectors?.profiles||[],profiles=(remote.connectors?.profiles||[]).map(p=>{const old=prior.find(x=>x.id===p.id);if(old&&(old.workspace_id||'primary')!==(p.workspace_id||'primary'))return clone(old);return {...p,config:{...old?.config,...p.config},secrets:clone(old?.secrets||{})};});
 for(const p of prior)if(!profiles.some(x=>x.id===p.id))profiles.push(clone(p));
 out.connectors={...local.connectors,...remote.connectors,profiles};return out;
}
export function legacySecretValues(settings){
 const values={};for(const [k,v]of Object.entries(settings.keys||{}))if(v)values['keys.'+k]=v;
 if(settings.github?.token)values.github=settings.github.token;if(settings.image?.key)values.image=settings.image.key;
 for(const p of settings.connectors?.profiles||[]){for(const [k,v]of Object.entries(p.secrets||{}))if(v&&!(p.type==='supabase'&&k==='anonKey'))values[p.id+'.'+k]=v;for(const [k,v]of Object.entries(p.config||{}))if(v&&(secretKey.test(k)||typeof v==='string'&&/^https?:\/\/.*(?:@|[?&#](?:token|key|secret|auth)=)/i.test(v)))values[p.id+'.config.'+k]=v;}
 function scan(obj,path){if(!obj||typeof obj!=='object')return;for(const[k,v]of Object.entries(obj)){if(secretKey.test(k)&&v)values[path+'.'+k]=JSON.stringify(v);else scan(v,path+'.'+k);}}
 for(const[k,v]of Object.entries(settings))if(!['keys','github','image','supabase','connectors'].includes(k))scan({[k]:v},'settings');
 return values;
}
export function newLegacySecrets(previous,next){const old=legacySecretValues(previous);const current=legacySecretValues(next);return [...new Set([...Object.keys(old),...Object.keys(current)])].some(k=>old[k]!==current[k]);}
export function addsServerManagedSecret(previous,next){
 for(const p of next.connectors?.profiles||[]){if(p.type!=='cloudflare'&&!p.config?.oauth&&!p.config?.serverSide)continue;const old=(previous.connectors?.profiles||[]).find(x=>x.id===p.id);for(const[k,v]of Object.entries(p.secrets||{}))if(v&&!(p.type==='supabase'&&k==='anonKey')&&v!==old?.secrets?.[k])return true;for(const k of ['deployHookUrl','apiToken','token'])if(p.config?.[k]&&p.config[k]!==old?.config?.[k])return true;}
 const key=next.supabase?.anonKey;if(key&&key!==previous.supabase?.anonKey){if(/^sb_secret_/i.test(key))return true;try{if(JSON.parse(atob(key.split('.')[1])).role==='service_role')return true;}catch{}}
 return false;
}
