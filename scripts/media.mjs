import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {onRequest} from '../functions/api/[[path]].js';
const dom=new JSDOM('<div id="toasts"></div><div id="modal-root"></div><main></main>',{url:'https://studio.test',pretendToBeVisual:true});
for(const key of ['window','document','localStorage','location','CustomEvent','Event','HTMLElement','requestAnimationFrame','cancelAnimationFrame','getComputedStyle'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
globalThis.matchMedia=window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
const store=await import('../public/js/store.js');const {runtime}=await import('../public/js/security.js');
const {visionAnalyze}=await import('../public/js/ai.js');const {generateImage}=await import('../public/js/pollinations.js');
const {renderImagesView}=await import('../public/js/images.js');
const {prepareImageAttachment}=await import('../public/js/image-input.js');const {renderChatPanel}=await import('../public/js/chat.js');
const env={SUPABASE_URL:'https://auth.test',SUPABASE_ANON_KEY:'sb_publishable_test',GEMINI_API_KEY:'test-server-gemini-secret',POLLINATIONS_API_KEY:'test-server-image-secret',ALLOW_MISSING_API_RATE_LIMITER:'true'};
const png=Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3,4]);const data='data:image/png;base64,'+Buffer.from(png).toString('base64');
let mode='ok',upstreamCalls=[],browserCalls=[],checks=0;
const original=globalThis.fetch;
const check=(name,ok)=>{assert.ok(ok,name);checks++;console.log('  ✓ '+name);};const wait=()=>new Promise(r=>setTimeout(r,70));
async function request(body,settings=env,auth=true,origin='https://studio.test') {return onRequest({request:new Request('https://studio.test/api/images/generate',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...(auth?{Authorization:'Bearer user-jwt'}:{})},body:JSON.stringify(body)}),env:settings});}
globalThis.fetch=async(url,opts={})=>{
 const target=String(url);
 if(opts.signal?.aborted)throw new DOMException('aborted','AbortError');
 if(target.startsWith('/api/')){browserCalls.push({url:target,opts});return onRequest({request:new Request('https://studio.test'+target,opts),env});}
 upstreamCalls.push({url:target,opts});
 if(target.endsWith('/auth/v1/user'))return Response.json({id:'media-user'});
 if(target.includes('generativelanguage.googleapis.com'))return Response.json({candidates:[{content:{parts:[{text:mode==='empty-vision'?'':'The image contains a golden gate.'}]}}]});
 if(target.startsWith('https://gen.pollinations.ai/image/')){
  if(mode==='rate')return new Response('private upstream error',{status:429});
  if(mode==='html')return new Response('<html>not an image</html>',{headers:{'Content-Type':'text/html'}});
  if(mode==='spoof')return new Response('<html>not an image</html>',{headers:{'Content-Type':'image/png'}});
  if(mode==='oversize')return new Response(new Uint8Array(8*1024*1024+1),{headers:{'Content-Type':'image/png'}});
  if(mode==='timeout')throw new DOMException('provider stalled','TimeoutError');
  if(mode==='network')throw new Error('private diagnostic with secret');
  return new Response(png,{headers:{'Content-Type':'image/png'}});
 }
 throw new Error('Unexpected request '+target);
};
let panel;
try{
 runtime.publicMode=true;runtime.serverProviders=['gemini'];runtime.serverSupabase={url:'https://auth.test',key:'sb_publishable_test'};
 store.setSession({user:{id:'media-user'},access_token:'user-jwt',expires_at:Date.now()+3600000});
 const prompt={prompt:'A geometric golden gate',model:'flux',width:1024,height:1024};
 check('image generation requires authenticated identity',(await request(prompt,env,false)).status===401);
 check('image generation enforces same origin',(await request(prompt,env,true,'https://evil.test')).status===403);
 check('missing image provider setup is explicit',(await (await request(prompt,{...env,POLLINATIONS_API_KEY:''})).json()).error==='IMAGE_PROVIDER_NOT_CONFIGURED');
 check('invalid model/path cannot change upstream',(await request({...prompt,model:'../../escape'})).status===400);
 check('missing prompt rejected',(await request({...prompt,prompt:''})).status===400);
 check('attached limiter still protects generation',(await request(prompt,{...env,API_RATE_LIMITER:{limit:async()=>({success:false})}})).status===429);
 const generated=await generateImage(prompt);
 check('public image generation uses authenticated same-origin POST',browserCalls.at(-1).url==='/api/images/generate'&&new Headers(browserCalls.at(-1).opts.headers).get('Authorization')==='Bearer user-jwt');
 check('validated image bytes return a durable renderable URL',generated.url===data&&generated.blob.type==='image/png');
 const upstream=upstreamCalls.findLast(c=>c.url.startsWith('https://gen.pollinations.ai/image/'));
 check('provider credential stays in server Authorization not URL',upstream.opts.headers.Authorization==='Bearer '+env.POLLINATIONS_API_KEY&&!upstream.url.includes(env.POLLINATIONS_API_KEY)&&!generated.url.includes('secret'));
 for(const variant of ['html','spoof','oversize','network']){mode=variant;const result=await request(prompt);check(variant+' response fails closed',result.status>=400&&!(await result.text()).includes('private diagnostic'));}
 mode='rate';await assert.rejects(generateImage(prompt),e=>e.code==='RATE_LIMIT');check('rate limit produces actionable generation failure',true);
 mode='timeout';await assert.rejects(generateImage(prompt),/timed out/);check('provider timeout shows explicit feedback',true);
 mode='ok';const ctl=new AbortController();ctl.abort();await assert.rejects(generateImage(prompt,{signal:ctl.signal}));check('cancelled generation is not marked successful',true);
 const vision=await visionAnalyze({provider:'gemini',model:'gemini-2.5-flash',imageDataUrl:data,prompt:'What is in this image?',system:'Describe accurately.'});
 const visionRequest=upstreamCalls.findLast(c=>c.url.includes('generativelanguage.googleapis.com'));
 const body=JSON.parse(visionRequest.opts.body);
 check('vision bytes reach Gemini inline_data unchanged',body.contents[0].parts[1].inline_data.data===data.split(',')[1]&&body.contents[0].parts[1].inline_data.mime_type==='image/png');
 check('vision uses backend route not direct browser provider',browserCalls.at(-1).url.startsWith('/api/ai/gemini/'));
 check('vision response returned to caller',vision.includes('golden gate'));
 await assert.rejects(visionAnalyze({provider:'groq',model:'openai/gpt-oss-120b',imageDataUrl:data,prompt:'inspect'}),/does not support vision/);check('unsupported selected vision model fails explicitly',true);
 await assert.rejects(visionAnalyze({provider:'gemini',model:'gemini-2.5-flash',imageDataUrl:'data:image/svg+xml;base64,AAAA',prompt:'inspect'}),/Invalid image/);check('unsafe image MIME rejected before network',true);
 await assert.rejects(prepareImageAttachment({type:'image/png',size:6*1024*1024+1}),/too large/);check('oversized attachment fails with clear limit',true);
 await assert.rejects(prepareImageAttachment({type:'image/svg+xml',size:100}),/not supported|غير مدعومة/);check('unsupported attachment MIME fails clearly',true);
 // Browser decoding is mocked; actual canvas uses same bounded helper.
 const realCreate=URL.createObjectURL,realRevoke=URL.revokeObjectURL;
 URL.createObjectURL=()=> 'blob:test';URL.revokeObjectURL=()=>{};
 globalThis.Image=class{naturalWidth=640;naturalHeight=480;set src(v){queueMicrotask(()=>this.onload());}};
 dom.window.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage(){}});
 dom.window.HTMLCanvasElement.prototype.toDataURL=()=>data;
 store.setSettings({provider:'gemini',model:'gemini-2.5-flash'});store.setUI({conversationId:null});
 const root=document.querySelector('main');panel=renderChatPanel(root,{mode:'chat'});
 const input=root.querySelector('.attach-input');Object.defineProperty(input,'files',{configurable:true,value:[{type:'image/png',size:100,name:'gate.png'}]});input.dispatchEvent(new Event('change'));await wait();
 check('composer accepts image files and shows compact staged thumbnail',input.accept.includes('image/*')&&!root.querySelector('.attach-preview').hidden&&root.querySelector('.attach-thumb'));
 root.querySelector('.composer-input').value='What is this?';root.querySelector('.send-btn').click();await wait();await wait();
 check('outgoing user message retains image attachment',store.state.messages.some(m=>m.role==='user'&&m.content.includes(data)));
 check('user bubble renders safe thumbnail not raw image markup',root.querySelector('.message-attachment')?.getAttribute('src')===data);
 check('manual selected vision route answers from image',root.textContent.includes('golden gate')&&!root.textContent.includes('![Attached image]'));
 panel.cleanup();panel=null;
 store.setSettings({provider:'groq',model:'openai/gpt-oss-120b'});store.setUI({conversationId:null});panel=renderChatPanel(root,{mode:'chat'});
 const badInput=root.querySelector('.attach-input');Object.defineProperty(badInput,'files',{configurable:true,value:[{type:'image/png',size:100,name:'gate.png'}]});badInput.dispatchEvent(new Event('change'));await wait();root.querySelector('.composer-input').value='Inspect this';root.querySelector('.send-btn').click();await wait();
 check('manual text-only model shows vision support error instead of hallucinating',!root.querySelector('.chat-error').hidden&&root.querySelector('.chat-error').textContent.includes('does not support vision'));
 panel.cleanup();store.setSettings({provider:'auto',model:'auto'});store.setUI({conversationId:null});panel=renderChatPanel(root,{mode:'chat'});
 const autoInput=root.querySelector('.attach-input');Object.defineProperty(autoInput,'files',{configurable:true,value:[{type:'image/png',size:100,name:'gate.png'}]});autoInput.dispatchEvent(new Event('change'));await wait();root.querySelector('.send-btn').click();await wait();await wait();
 check('Auto handles image-only messages using a vision provider',root.textContent.includes('golden gate')&&root.querySelector('.message-attachment'));
 panel.cleanup();panel=null;
 const cleanupStudio=renderImagesView(root);root.querySelector('.img-prompt').value='Studio gate';root.querySelector('.img-generate').click();await wait();await wait();
 const studioRecord=store.state.images.find(i=>i.prompt==='Studio gate');
 check('Image Studio uses backend and saves real image payload',studioRecord?.status==='ready'&&studioRecord.url===data);
 check('generated gallery exposes open and download controls',!!root.querySelector('.img-open')&&!!root.querySelector('.img-download'));
 mode='html';root.querySelector('.img-prompt').value='Failure case';root.querySelector('.img-generate').click();await wait();await wait();
 check('Image Studio renders clear generation error instead of HTML',store.state.images.find(i=>i.prompt==='Failure case')?.status==='error'&&root.textContent.includes('failed'));
 cleanupStudio();
 URL.createObjectURL=realCreate;URL.revokeObjectURL=realRevoke;
 console.log(`MEDIA PASSED: ${checks} checks`);
}finally{panel?.cleanup();globalThis.fetch=original;dom.window.close();}
