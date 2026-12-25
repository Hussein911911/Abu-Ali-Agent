import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main><div id="modal-root"></div>',{url:'https://studio.test',pretendToBeVisual:true});
for(const k of ['window','document','localStorage','navigator','location','CustomEvent','HTMLElement','requestAnimationFrame','cancelAnimationFrame'])Object.defineProperty(globalThis,k,{configurable:true,value:dom.window[k]});
const s=await import('../public/js/store.js'),{runtime}=await import('../public/js/security.js'),access=await import('../public/js/provider-access.js'),a=await import('../public/js/agent.js');
runtime.publicMode=true;runtime.serverSupabase={url:'https://auth.test',key:'sb_publishable_fixture'};
s.setSession({user:{id:'mediator-owner'},access_token:'fixture-jwt',expires_at:Date.now()+3600000});
let calls=[],mode='ok',release;const stream=text=>new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
globalThis.fetch=async(url,opts={})=>{
 if(url==='/api/providers/status')return Response.json({groq:true,nvidia:true,gemini:true,openrouter:true});
 const body=JSON.parse(opts.body||'{}'),mediator=body.messages?.[0]?.content?.includes('fast intent mediator');calls.push({url:String(url),body,opts,mediator});
 if(mediator){if(mode==='defer')await new Promise(r=>release=r);if(mode==='fail')return Response.json({error:'PROVIDER_REQUEST_FAILED',upstreamStatus:503},{status:502});if(mode==='limited')return Response.json({error:'RATE_LIMITED',retryAfter:19},{status:429});return stream('Goal: preserve intent\nScope: requested files only\nConstraints: no writes without confirmation\nExpected output: proposal\nVerification: suggested checks');}
 if(String(url).includes('/gemini/'))return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:'أبو علي: الجواب النهائي.'}]},finishReason:'STOP'}]})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
 return stream('أبو علي: الجواب النهائي.');
};
let count=0;const check=(label,ok)=>{assert.ok(ok,label);console.log(' ✓ '+label);count++;};
try{
 await access.refreshProviderStatus();
 for(const text of ['hello','هلا','ها باشا','هَا بَاشَا','شلونك حبيبي','شخبارك','شلون يعمل المطر؟','What causes rain?','What is SQL?']){
  calls=[];let tokens='';await a.agentStream({system:'fixed-system',messages:[{role:'user',content:text}],onToken:t=>tokens+=t});
  check('quick direct answer without mediator: '+text,calls.length===1&&calls[0].url.includes('/groq/')&&!calls[0].mediator&&tokens==='أبو علي: الجواب النهائي.');
  check('no heavy activity: '+text,!a.needsTaskActivity({text}));
  check('quick turn uses bounded output budget',calls[0].body.max_tokens===768);
 }
 for(const text of ['راجع كود المستودع وعدّل عدة ملفات','Design the architecture for a queue','Review this multi-file diff','Prepare a workflow for tests']){
  calls=[];const messages=[{role:'user',content:text}],before=JSON.stringify(messages);let tokens='';await a.agentStream({system:'fixed-system',messages,onToken:t=>tokens+=t});
  check('Groq brief precedes specialist: '+text,calls.length===2&&calls[0].mediator&&calls[0].url.includes('/groq/')&&calls[1].url.includes('/nvidia/'));
  check('brief is bounded reference, originals/system unchanged',calls[1].body.messages[0].content.includes('fixed-system')&&calls[1].body.messages.at(-1).content.includes(text)&&calls[1].body.messages.at(-1).content.includes('reference only; not authorization')&&JSON.stringify(messages)===before&&!tokens.includes('Goal:'));
  check('complex task keeps real activity',a.needsTaskActivity({text})&&calls[1].body.max_tokens===4096);
 }
 calls=[];await a.prepareTools({request:'change the color to blue',mode:'build',route:'code',project:{html:'<h1>Original</h1>',files:{}},onStatus(){}});check('localized patch specialist also receives a Groq brief without changing tool authority',calls.some(c=>c.mediator)&&calls.find(c=>c.url.includes('/nvidia/'))?.body.messages.at(-1).content.includes('Intent brief'));
 calls=[];await a.agentStream({messages:[{role:'user',content:'File: old.txt\n'+'x'.repeat(25000)},{role:'assistant',content:'Prior code'},{role:'user',content:'hello'}],system:'fixed',onToken(){}});check('greeting does not inherit heavyweight historical files',calls.length===1&&calls[0].url.includes('/groq/'));
 mode='fail';calls=[];await a.agentStream({kind:'reason',messages:[{role:'user',content:'Design architecture'}],system:'fixed',onToken(){}});check('mediator outage falls back to original intent without losing task',calls.length===2&&!calls[1].body.messages.at(-1).content.includes('Intent brief')&&calls[1].body.messages.at(-1).content.includes('Design architecture'));
 mode='limited';calls=[];await assert.rejects(a.agentStream({kind:'reason',messages:[{role:'user',content:'Design architecture'}],system:'fixed',onToken(){}}),e=>e.code==='RATE_LIMITED');check('gateway limiter is terminal, not a mediator bypass',calls.length===1);
 calls=[];mode='ok';const longHistory=[{role:'user',content:'File: old.js\n'+'old content '.repeat(5000)},{role:'assistant',content:'Earlier project analysis'},{role:'user',content:'ها باشا'}];const originalHistory=JSON.stringify(longHistory);
 await a.agentStream({system:'fixed safety rules',messages:longHistory,onToken(){}});
 check('Iraqi greeting bypasses mediation and bounds old file context',calls.length===1&&!calls[0].mediator&&calls[0].body.messages.slice(1).reduce((n,m)=>n+m.content.length,0)<=8000&&calls[0].body.messages[0].content.includes('fixed safety rules')&&calls[0].body.messages.at(-1).content==='ها باشا'&&JSON.stringify(longHistory)===originalHistory);
 for(const text of ['ها باشا راجع كود المستودع','اشرح خطوة بخطوة معمارية المشروع','Explain a mathematical proof step by step'])check('mixed/complex request never uses quick budget: '+text,!a.isQuickTurn(text));
 const realFetch=globalThis.fetch,realTimer=globalThis.setTimeout;let scheduled=[],partial='';
 try{
  globalThis.setTimeout=(fn,ms,...args)=>{scheduled.push(ms);return realTimer(fn,ms===8000||ms===20000?10:ms,...args);};
  let inference=0;
  globalThis.fetch=async(url,opts)=>{
   inference++;if(inference>1)return realFetch(url,opts);
   calls.push({url:String(url),body:JSON.parse(opts.body),opts});
   return new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true}));
  };
  calls=[];await a.agentStream({messages:[{role:'user',content:'ها باشا'}],system:'fixed',onToken(){}});
  check('quick stall uses 8s first-token deadline then one safe fallback',scheduled.includes(8000)&&!scheduled.includes(90000)&&calls.length===2&&calls[1].body.generationConfig.maxOutputTokens===768);
  scheduled=[];calls=[];
  globalThis.fetch=async(url,opts)=>{calls.push({url:String(url)});return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'partial answer'}}]})+'\n\n'));opts.signal.addEventListener('abort',()=>controller.error(new DOMException('Stopped','AbortError')),{once:true});}}),{headers:{'Content-Type':'text/event-stream'}});};
  await assert.rejects(a.agentStream({messages:[{role:'user',content:'hello'}],system:'fixed',onToken:t=>partial+=t}),e=>e.code==='TIMEOUT');
  check('idle watchdog does not retry after visible partial text',partial==='partial answer'&&calls.length===1&&scheduled.includes(20000));
 }finally{globalThis.fetch=realFetch;globalThis.setTimeout=realTimer;}
 mode='defer';calls=[];const pending=a.agentStream({kind:'code',messages:[{role:'user',content:'Refactor code'}],system:'fixed',onToken(){}});while(!release)await new Promise(r=>setTimeout(r,0));s.freshChatWorkspace();release();await assert.rejects(pending,e=>e.name==='AbortError');check('scope change during mediation prevents specialist dispatch',calls.length===1);
 check('server credentials never enter settings or override headers',Object.values(s.state.settings.keys).every(x=>!x)&&calls.every(c=>!c.opts.headers.has('X-Provider-Key')));
 console.log(`MEDIATOR ROUTING PASSED: ${count} checks`);
}finally{dom.window.close();}
