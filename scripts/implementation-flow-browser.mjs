// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<760});let ai=0,writes=0,variant='alpha';
  await page.addInitScript(()=>{if(!localStorage.getItem('abu-ali-studio:session'))localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'build-flow-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
  await page.route('**/api/connectors/**',r=>{if(/prepare|confirm|execute|dispatch/.test(r.request().url()))writes++;return r.fulfill({json:{connected:false}});});
  await page.route('**/api/ai/**',r=>{ai++;const payload=r.request().postDataJSON();if(!payload.stream)return r.fulfill({json:{choices:[{message:{content:'Implement the previously agreed static restaurant website. No external writes.'}}]}});const text='```html\n<!doctype html><html dir="rtl"><head><title>'+variant+'</title></head><body><h1>'+variant+'</h1></body></html>\n```';return r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'});});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');
  const first=await page.evaluate(async theme=>{document.documentElement.dataset.theme=theme;const s=await import('/js/store.js');const chat=s.createConversation({title:'Waha alpha',provider:'auto'});s.addMessage(chat.id,'user','سويلي موقع مطعم واحة هادئ وعملي');s.addMessage(chat.id,'assistant','خطة صفحة هبوط لمطعم واحة. Planning only; do not edit files.');s.openChatWorkspace(chat.id);return chat.id;},theme);
  const send=async text=>{await page.locator('.composer-input').fill(text);await page.locator('.send-btn').click();};
  await send('ابني');await page.waitForFunction(()=>window.studio.state.projects.some(p=>p.html.includes('<h1>alpha</h1>')));await page.waitForSelector('.send-btn:not(.stopping)');assert.equal(await page.locator('.chat-error').isVisible(),false);
  const show=async pane=>{await page.evaluate(pane=>window.dispatchEvent(new CustomEvent('studio:workspace-panel',{detail:pane})),pane);await page.locator('.chat-artifact-panel').waitFor({state:'visible'});};
  await show('preview');assert.equal(await page.frameLocator('.chat-artifact-panel iframe').locator('h1').textContent(),'alpha');
  await page.locator('[data-artifact="code"]').click();assert.ok((await page.locator('.artifact-source').textContent()).includes('<h1>alpha</h1>'));await page.locator('[data-artifact="changes"]').click();assert.ok((await page.locator('.artifact-diffs').textContent()).includes('index.html'));await page.locator('.artifact-close').click();
  await page.evaluate(async()=>{const s=await import('/js/store.js');const c=s.getRow('conversations',s.state.ui.conversationId);s.patchRow('projects',c.project_id,{html:'<h1>Newer local edit</h1>'});});
  await page.locator('.artifact-code').first().click();await page.locator('.modal-body pre').waitFor({state:'visible'});
  assert.ok((await page.locator('.modal-body pre').textContent()).includes('alpha'));
  assert.ok(await page.evaluate(()=>window.studio.state.projects.some(p=>p.html==='<h1>Newer local edit</h1>')));
  await page.getByRole('button',{name:'تطبيق هذا الملف محلياً',exact:true}).click();
  await page.waitForFunction(()=>window.studio.state.projects.some(p=>p.html.includes('<h1>alpha</h1>')));
  await page.locator('.modal-overlay').waitFor({state:'hidden'});
  if(await page.locator('.artifact-close').isVisible())await page.locator('.artifact-close').click();
  const before=ai;await send('طيب هل الكود حاليا موجود بكيتهب حفظته لو لا');await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('الحفظ المحلي مو رفع'));assert.equal(ai,before);assert.equal(writes,0);assert.equal(await page.locator('.chat-error').isVisible(),false);
  await page.evaluate(async()=>{const s=await import('/js/store.js');const b=s.createConversation({title:'Waha beta',provider:'groq',model:'llama-3.3-70b-versatile'});s.addMessage(b.id,'user','سويلي صفحة موقع مطعم ثاني');s.addMessage(b.id,'assistant','خطة موقع المطعم الثاني');s.openChatWorkspace(b.id);});
  await show('preview');assert.equal(await page.locator('.artifact-empty').isVisible(),true);assert.ok(!(await page.locator('.chat-artifact-panel iframe').getAttribute('srcdoc')||'').includes('alpha'));await page.locator('.artifact-close').click();
  variant='beta';await send('ابني');await page.waitForFunction(()=>window.studio.state.projects.some(p=>p.html.includes('<h1>beta</h1>')));await page.waitForSelector('.send-btn:not(.stopping)');await show('preview');assert.equal(await page.frameLocator('.chat-artifact-panel iframe').locator('h1').textContent(),'beta');await page.locator('.artifact-close').click();
  await page.evaluate(async first=>{const s=await import('/js/store.js');s.openChatWorkspace(first);},first);await show('preview');assert.equal(await page.frameLocator('.chat-artifact-panel iframe').locator('h1').textContent(),'alpha');assert.equal(writes,0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.artifact-close').click();await page.reload();await page.waitForSelector('.composer-input');await page.evaluate(async first=>{const s=await import('/js/store.js');if(!s.openChatWorkspace(first))throw Error('Saved conversation missing');},first);await show('code');assert.ok((await page.locator('.artifact-source').textContent()).includes('<h1>alpha</h1>'));assert.equal(writes,0);
  console.log(` ✓ ${width}px ${theme}: plan → ابني → saved HTML → rendered preview/code/changes; GitHub inquiry without AI/write; separate manual-model chat; original restored after switch/reload`);await page.close();
 }
 console.log('IMPLEMENTATION FLOW BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
