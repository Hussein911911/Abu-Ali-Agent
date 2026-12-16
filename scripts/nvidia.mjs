import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/[[path]].js';
const secret='nvapi-fixture-server-secret-never-client-12345';
const env={SUPABASE_URL:'https://auth.test',SUPABASE_ANON_KEY:'sb_publishable_test',NVIDIA_API_KEY:secret,ALLOW_MISSING_API_RATE_LIMITER:'true'};
const original=globalThis.fetch;let seen=[],mode='json',checks=0;
const check=(name,value)=>{assert.ok(value,name);checks++;console.log(' ✓ '+name);};
globalThis.fetch=async(url,options)=>{
 seen.push({url:String(url),options});
 if(String(url).endsWith('/auth/v1/user'))return Response.json({id:'nvidia-owner'});
 if(mode==='error')return Response.json({error:secret},{status:429});
 if(mode==='redirect')return new Response(null,{status:307,headers:{Location:'https://attacker.test'}});
 if(mode==='sse')return new Response('data: '+JSON.stringify({choices:[{delta:{content:secret}}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
 return Response.json({data:[{id:'deepseek-ai/deepseek-r1'}],choices:[{message:{content:'answer '+secret}}]});
};
const req=(path,body,custom=env,auth=true)=>onRequest({env:custom,request:new Request('https://studio.test/api/'+path,{method:body?'POST':'GET',headers:{...(auth?{Authorization:'Bearer studio-session'}:{}),...(body?{Origin:'https://studio.test','Content-Type':'application/json','X-Provider-Key':'untrusted-browser-override'}:{})},...(body?{body:JSON.stringify(body)}:{})})});
const body={model:'deepseek-ai/deepseek-r1',messages:[{role:'user',content:'reason'}],stream:false,max_tokens:90000};
try{
 check('anonymous NIM access rejected',(await req('ai/nvidia/chat/completions',body,env,false)).status===401);
 const status=await req('providers/status');const flags=await status.json();check('safe status detects server secret',flags.nvidia===true&&!JSON.stringify(flags).includes(secret));
 check('public config does not export NVIDIA secret',!(await (await req('config')).text()).includes(secret));
 let res=await req('ai/nvidia/chat/completions',body);let call=seen.at(-1);
 check('NIM fixed upstream with env bearer, never user JWT or override',call.url==='https://integrate.api.nvidia.com/v1/chat/completions'&&call.options.headers.Authorization==='Bearer '+secret);
 const payload=JSON.parse(call.options.body);check('standard OpenAI body retains model/messages and enforces cap',payload.model===body.model&&payload.messages[0].role==='user'&&payload.max_tokens===4096&&payload.n===1);
 check('NIM JSON responses scrub server key',!(await res.text()).includes(secret));
 mode='sse';res=await req('ai/nvidia/chat/completions',{...body,stream:true});const text=await res.text();check('NIM SSE scrubbed with DONE preserved',!text.includes(secret)&&text.includes('[DONE]'));
 mode='error';res=await req('ai/nvidia/chat/completions',body);check('NIM throttling is sanitized for fallback',res.status===429&&!(await res.text()).includes(secret));
 mode='redirect';res=await req('ai/nvidia/chat/completions',body);check('NIM redirects not followed',res.status===502&&seen.at(-1).options.redirect==='manual');mode='json';
 check('NIM arbitrary paths denied',(await req('ai/nvidia/auth/key')).status===400&&(await req('ai/nvidia/../../evil')).status===404);
 check('absent server key cannot be supplied by browser override',(await req('ai/nvidia/chat/completions',body,{...env,NVIDIA_API_KEY:''})).status===503);
 check('NIM models endpoint authenticated at fixed upstream',(await req('ai/nvidia/models')).ok&&seen.at(-1).url==='https://integrate.api.nvidia.com/v1/models');
 const before=seen.length;check('existing limiter binding still enforced',(await req('ai/nvidia/chat/completions',body,{...env,API_RATE_LIMITER:{limit:async()=>({success:false})}})).status===429&&seen.length===before);
 console.log(`NVIDIA GATEWAY PASSED: ${checks} checks`);
}finally{globalThis.fetch=original;}
