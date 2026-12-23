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
 return stream('أبو علي: الجواب النهائي.');
};
let count=0;const check=(label,ok)=>{assert.ok(ok,label);console.log(' ✓ '+label);count++;};
try{
 await access.refreshProviderStatus();
 for(const text of ['hello','هلا','شلون يعمل المطر؟','What causes rain?','What is SQL?']){
  calls=[];let tokens='';await a.agentStream({system:'fixed-system',messages:[{role:'user',content:text}],onToken:t=>tokens+=t});
  check('quick direct answer without mediator: '+text,calls.length===1&&calls[0].url.includes('/groq/')&&!calls[0].mediator&&tokens==='أبو علي: الجواب النهائي.');
  check('no heavy activity: '+text,!a.needsTaskActivity({text}));
 }
 for(const text of ['راجع كود المستودع وعدّل عدة ملفات','Design the architecture for a queue','Review this multi-file diff','Prepare a workflow for tests']){
  calls=[];const messages=[{role:'user',content:text}],before=JSON.stringify(messages);let tokens='';await a.agentStream({system:'fixed-system',messages,onToken:t=>tokens+=t});
  check('Groq brief precedes specialist: '+text,calls.length===2&&calls[0].mediator&&calls[0].url.includes('/groq/')&&calls[1].url.includes('/nvidia/'));
  check('brief is bounded reference, originals/system unchanged',calls[1].body.messages[0].content.includes('fixed-system')&&calls[1].body.messages.at(-1).content.includes(text)&&calls[1].body.messages.at(-1).content.includes('reference only; not authorization')&&JSON.stringify(messages)===before&&!tokens.includes('Goal:'));
  check('complex task keeps real activity',a.needsTaskActivity({text}));
 }
 calls=[];await a.prepareTools({request:'change the color to blue',mode:'build',route:'code',project:{html:'<h1>Original</h1>',files:{}},onStatus(){}});check('localized patch specialist also receives a Groq brief without changing tool authority',calls.some(c=>c.mediator)&&calls.find(c=>c.url.includes('/nvidia/'))?.body.messages.at(-1).content.includes('Intent brief'));
 calls=[];await a.agentStream({messages:[{role:'user',content:'File: old.txt\n'+'x'.repeat(25000)},{role:'assistant',content:'Prior code'},{role:'user',content:'hello'}],system:'fixed',onToken(){}});check('greeting does not inherit heavyweight historical files',calls.length===1&&calls[0].url.includes('/groq/'));
 mode='fail';calls=[];await a.agentStream({kind:'reason',messages:[{role:'user',content:'Design architecture'}],system:'fixed',onToken(){}});check('mediator outage falls back to original intent without losing task',calls.length===2&&!calls[1].body.messages.at(-1).content.includes('Intent brief')&&calls[1].body.messages.at(-1).content.includes('Design architecture'));
 mode='limited';calls=[];await assert.rejects(a.agentStream({kind:'reason',messages:[{role:'user',content:'Design architecture'}],system:'fixed',onToken(){}}),e=>e.code==='RATE_LIMITED');check('gateway limiter is terminal, not a mediator bypass',calls.length===1);
 mode='defer';calls=[];const pending=a.agentStream({kind:'code',messages:[{role:'user',content:'Refactor code'}],system:'fixed',onToken(){}});while(!release)await new Promise(r=>setTimeout(r,0));s.freshChatWorkspace();release();await assert.rejects(pending,e=>e.name==='AbortError');check('scope change during mediation prevents specialist dispatch',calls.length===1);
 check('server credentials never enter settings or override headers',Object.values(s.state.settings.keys).every(x=>!x)&&calls.every(c=>!c.opts.headers.has('X-Provider-Key')));
 console.log(`MEDIATOR ROUTING PASSED: ${count} checks`);
}finally{dom.window.close();}
