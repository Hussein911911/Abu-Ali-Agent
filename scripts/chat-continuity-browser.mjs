// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<760});let ai=0,connectors=0;
  await page.addInitScript(()=>localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'continuity-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000})));
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
  await page.route('**/api/connectors/**',r=>{connectors++;return r.fulfill({json:{connected:false}});});
  await page.route('**/api/ai/**',r=>{ai++;return r.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"Follow-up."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'});});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');
  await page.evaluate(async theme=>{document.documentElement.dataset.theme=theme;const s=await import('/js/store.js');const project=s.createProject('Waha','<!doctype html><html lang="ar" dir="rtl"><body><h1>واحة</h1></body></html>');const chat=s.createConversation({title:'Waha',projectId:project.id});s.openChatWorkspace(chat.id);},theme);
  await page.waitForSelector('.composer-input');const send=async text=>{await page.locator('.composer-input').fill(text);await page.locator('.send-btn').click();};
  await send('انت مو سويت الموقع لو لا');await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('ملفات موقع محفوظة'));assert.equal(await page.locator('.clarification-chip').count(),0);assert.equal(ai,0);
  const before=connectors;await send('سوي دمج');await page.getByRole('button',{name:'فحص PR موجود — قراءة فقط',exact:true}).waitFor();assert.equal(ai,0);assert.equal(connectors,before);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('studio:workspace-panel',{detail:'preview'})));const panel=page.locator('.chat-artifact-panel');await panel.waitFor({state:'visible'});
  const frame=panel.locator('iframe');assert.equal(await frame.getAttribute('sandbox'),'allow-scripts');assert.ok((await frame.getAttribute('srcdoc')).includes('واحة'));
  assert.equal(await panel.locator('.artifact-files-section').isVisible(),false);
  await panel.locator('.artifact-device').click();assert.equal(await panel.getAttribute('data-viewport'),'mobile');await panel.locator('.artifact-reload').click();assert.equal(connectors,before);
  await panel.locator('[data-artifact="code"]').click();assert.equal(await panel.locator('.artifact-files-section').isVisible(),true);assert.ok((await panel.locator('.artifact-source').textContent()).includes('واحة'));
  await panel.locator('[data-artifact="preview"]').click();
  if(width>=1000){const bounds=await page.evaluate(()=>{const a=document.querySelector('.chat-main').getBoundingClientRect(),b=document.querySelector('.chat-artifact-panel').getBoundingClientRect();return {chatRight:a.right,panelLeft:b.left};});assert.ok(bounds.chatRight<=bounds.panelLeft+2,JSON.stringify(bounds));}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await panel.locator('.artifact-close').click();assert.equal(await panel.isVisible(),false);
  console.log(` ✓ ${width}px ${theme}: saved-site continuity, merge review without writes, sandboxed preview/device/reload, scoped code, no overlap/overflow`);await page.close();
 }
 console.log('CHAT CONTINUITY BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
