// Optional full-app context/cache browser regression; build first.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';
import chromium,{inflate} from '@sparticuz/chromium';
import {PNG_BASE64} from './fixtures/image-data.mjs';
const data='data:image/png;base64,'+PNG_BASE64;
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');
process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'0.0.0.0',resolve));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<500});
  await page.addInitScript(src=>{
   if(localStorage.getItem('context-fixture-seeded'))return;
   const stamp=new Date().toISOString(),settings={agentV2:true,provider:'groq',model:'llama-3.3-70b-versatile'};
   localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'context-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));
   const row=(id,role,content)=>({id,role,content,conversation_id:'thread',created_at:stamp,updated_at:stamp});
   localStorage.setItem('abu-ali-studio:v1:user:context-browser',JSON.stringify({settings,ui:{tab:'chat',conversationId:'thread'},conversations:[{id:'thread',mode:'chat',title:'Greeting and rose',provider:'groq',model:'llama-3.3-70b-versatile',created_at:stamp,updated_at:stamp}],messages:[row('u','user','Keep the navy/gold colors. Use an Iraqi greeting.'),row('a','assistant','Agreed: greeting أهلاً بيك; preserve navy/gold.'),row('image','assistant',`![Generated image](${src})\n\n*Golden rose in navy moonlight*`)],projects:[],images:[{id:'rose',prompt:'Golden rose in navy moonlight',url:src,width:1024,height:1024,model:'flux',status:'ready',created_at:stamp,updated_at:stamp}]}));
   localStorage.setItem('context-fixture-seeded','true');
  },data);
  await page.route('**/api/config',route=>route.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('**/api/providers/status',route=>route.fulfill({json:{groq:true,gemini:true,openrouter:true}}));
  await page.route('**/api/connectors/*/status*',route=>route.fulfill({json:{configured:true,connected:false,selected:null}}));
  await page.route('https://auth.test/rest/v1/**',route=>route.request().method()==='GET'?route.fulfill({json:route.request().url().includes('/settings?')?[{key:'app',value:{agentV2:true,provider:'groq',model:'llama-3.3-70b-versatile'},updated_at:'2000-01-01T00:00:00Z'}]:[]}):route.fulfill({status:204}));
  await page.route('**/api/ai/groq/chat/completions',route=>route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'أهلاً. أبقيت ألوان الكحلي والذهبي.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'}));
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio);
  await page.evaluate(()=>window.AbuAliOAuth.openChat('thread'));
  await page.locator('img.md-img').evaluate(image=>image.decode());
  await page.evaluate(()=>window.AbuAliOAuth.connectors());
  await page.locator('.conn-unified').first().waitFor();
  assert.ok((await page.locator('[data-type="github"] .conn-enable-state').textContent()).includes('متوقف'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.modal-close').click();await page.waitForSelector('.modal-overlay',{state:'detached'});
  await page.route('**/api/connectors/github/status*',route=>route.fulfill({json:{configured:true,connected:true,guardReady:true,repositories:['fixture/mobile-repo']}}));
  await page.evaluate(()=>{window.AbuAliOAuth.link('github',{repository:'fixture/mobile-repo',name:'Mobile repository'},'thread');window.AbuAliOAuth.connectors();});
  await page.locator('[data-type="github"]').waitFor();assert.equal(await page.locator('[data-type="github"]').getByRole('switch').isChecked(),true);
  assert.ok((await page.locator('[data-type="github"] .conn-linked-target').textContent()).includes('fixture/mobile-repo'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.modal-close').click();await page.waitForSelector('.modal-overlay',{state:'detached'});
  await page.route('**/api/connectors/github/status*',route=>route.fulfill({json:{configured:true,connected:true,guardReady:false,repositories:['fixture/mobile-repo']}}));
  await page.evaluate(()=>window.AbuAliOAuth.connectors());await page.locator('.conn-footnote').waitFor();
  // A local enable switch is not proof of authorization or readiness to write.
  assert.ok((await page.locator('.conn-footnote').textContent()).includes('بتأكيد مستقل'));
  assert.ok(!(await page.locator('.conn-drawer').textContent()).includes('متصل؛ الكتابة بعد تأكيد'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.modal-close').click();await page.waitForSelector('.modal-overlay',{state:'detached'});

  await page.waitForSelector('.modal-overlay',{state:'detached'});
  await page.evaluate(()=>window.AbuAliOAuth.unlink('github'));
  const request=page.waitForRequest('**/api/ai/groq/chat/completions');
  await page.locator('.composer-input').fill('Make that greeting shorter, keep the same colors.');await page.locator('.send-btn').click();
  const payload=(await request).postDataJSON();
  assert.equal(payload.model,'llama-3.3-70b-versatile');
  assert.ok(payload.messages.some(turn=>turn.role==='user'&&turn.content.includes('Use an Iraqi greeting')));
  assert.ok(payload.messages.some(turn=>turn.role==='assistant'&&turn.content.includes('Agreed: greeting')));
  assert.ok(JSON.stringify(payload.messages).includes('Golden rose in navy moonlight'));
  assert.ok(!JSON.stringify(payload.messages).includes(PNG_BASE64));
  assert.ok(payload.messages.slice(1).reduce((sum,turn)=>sum+turn.content.length,0)<=40000);
  assert.ok(payload.messages[0].content.includes('Conversation continuity'));
  await page.waitForFunction(()=>document.querySelector('.send-btn')?.getAttribute('aria-label')==='Send message');
  await page.evaluate(()=>window.studio.flushSave());
  const snapshot=await page.evaluate(()=>JSON.parse(localStorage.getItem('abu-ali-studio:v1:user:context-browser')));
  assert.equal(snapshot.mediaCache.items.length,1);assert.equal(snapshot.mediaCache.items[0],data);
  await page.reload();await page.waitForFunction(()=>!!window.studio);
  assert.equal(await page.evaluate(()=>window.studio.state.ui.conversationId),null);
  assert.equal(await page.locator('.studio-nav-drawer').count(),0);
  await page.evaluate(()=>window.AbuAliOAuth.openChat('thread'));
  await page.locator('img.md-img').evaluate(image=>image.decode());
  assert.equal(await page.locator('img.md-img').getAttribute('src'),data);
  assert.ok(await page.evaluate(()=>window.studio.state.messages.some(turn=>turn.content.includes('أهلاً. أبقيت'))));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  console.log(`  ✓ Chromium ${width}px: contextual follow-up payload, unchanged manual model, media dedup/reload/decode, fresh landing and no horizontal overflow`);
  await page.close();
 }
 console.log('CONTEXT BROWSER PASSED: 4 viewport scenarios');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
