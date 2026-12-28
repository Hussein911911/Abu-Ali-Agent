// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:true});let ai=0,writes=0;
  await page.addInitScript(()=>{if(!localStorage.getItem('abu-ali-studio:session'))localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'clarification-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true,nvidia:true}}));
  await page.route('**/api/connectors/**',r=>{if(/prepare|confirm|execute|dispatch/.test(r.request().url()))writes++;return r.fulfill({json:{connected:false}});});
  await page.route('**/api/ai/**',r=>{ai++;return r.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"Proposed response only."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'});});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');await page.evaluate(async()=>{const s=await import('/js/store.js');s.setSettings({provider:'groq',model:'llama-3.3-70b-versatile'},{legacyConsent:true});});
  const send=async text=>{await page.locator('.composer-input').fill(text);await page.locator('.send-btn').click();};
  await send('صمم لي موقع');await page.getByRole('button',{name:'متجر بسيط',exact:true}).waitFor();assert.equal(ai,0);assert.equal(writes,0);assert.equal(await page.locator('.clarification-chip:not(:disabled)').count(),5);
  await page.getByRole('button',{name:'متجر بسيط',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('أولوية المتجر'));
  await page.getByRole('button',{name:'جواب مخصص',exact:true}).last().click();await send('أريد عرض منتجات للموبايل فقط، ghp_abcdefghijklmnop');await page.getByRole('button',{name:'داكن وأنيق',exact:true}).waitFor();assert.equal(ai,0);await page.getByRole('button',{name:'داكن وأنيق',exact:true}).click();await page.getByRole('button',{name:'متابعة بالخطة',exact:true}).waitFor();
  assert.ok(!(await page.locator('.messages').textContent()).includes('ghp_abcdefghijklmnop'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'متابعة بالخطة',exact:true}).click();assert.ok((await page.locator('.composer-input').inputValue()).startsWith('/plan '));assert.equal(ai,0);
  await page.locator('.clarification-more summary').last().click();await page.getByRole('button',{name:'مسودة أمر النشر',exact:true}).click();assert.equal(await page.locator('.composer-input').inputValue(),'/workflow');assert.equal(await page.locator('.closed-loop-card').count(),0);assert.equal(writes,0);assert.ok((await page.locator('.task-state-line').textContent()).includes('مسودة جاهزة'));assert.ok(!(await page.locator('.task-state-line').textContent()).includes('دُمج بتأكيد'));
  await send('/clarify system architecture');await page.getByRole('button',{name:'بساطة التشغيل',exact:true}).waitFor();await page.getByRole('button',{name:'Skip · تخطي',exact:true}).last().click();assert.ok((await page.locator('.composer-input').inputValue()).includes('بأفضل تقدير'));assert.equal(ai,0);assert.equal(writes,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:`/tmp/clarification-${width}.png`,animations:'disabled'});
  await page.locator('.send-btn').click();await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('Proposed response only.'));assert.ok(ai>0);assert.equal(writes,0);await page.waitForFunction(()=>!document.querySelector('.send-btn')?.classList.contains('stopping'));
  await send('/clarify bug in mobile app');await page.getByRole('button',{name:'واجهة الموبايل',exact:true}).waitFor();const before=ai;await page.evaluate(()=>window.AbuAliOAuth.createWorkspace('Other'));await page.waitForSelector('.composer-input');assert.equal(await page.locator('.clarification-chip').count(),0);assert.equal(ai,before);assert.equal(writes,0);
  console.log(` ✓ ${width}px: proactive contextual questions, custom/redacted answer, draft-only plan/workflow/skip, explicit-send continuation, workspace isolation, zero overflow`);await page.close();
 }
 console.log('CLARIFICATION BROWSER PASSED: 3 mobile viewports');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
