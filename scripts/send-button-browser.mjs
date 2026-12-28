// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<760});let release=null,seen=null,calls=0;
  await page.addInitScript(()=>localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'send-state-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000})));
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
  await page.route('**/api/ai/**',async route=>{calls++;await new Promise(resolve=>{release=async outcome=>{try{await route.fulfill(outcome==='error'?{status:429,json:{error:'RATE_LIMITED'}}:{contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"Completed reply."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'});}catch{/* Cancelled client request. */}finally{resolve();}};seen?.();});});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');await page.evaluate(async theme=>{document.documentElement.dataset.theme=theme;const s=await import('/js/store.js');s.setSettings({provider:'groq',model:'llama-3.3-70b-versatile'},{legacyConsent:true});},theme);
  const color=async running=>{await page.mouse.move(0,0);await page.waitForFunction(running=>{const b=document.querySelector('.send-btn');return getComputedStyle(b).backgroundColor===(running?'rgb(185, 28, 28)':'rgb(21, 128, 61)');},running);assert.equal(await page.locator('.send-btn').getAttribute('aria-label'),running?'Stop response':'Send message');const box=await page.locator('.send-btn').boundingBox();assert.ok(box.width>=44&&box.height>=44);};
  await color(false);
  for(const outcome of ['success','error','cancel']){
   const arrived=new Promise(resolve=>{seen=resolve;});await page.locator('.composer-input').fill('شنو سبب المطر؟');await page.locator('.send-btn').click();await arrived;await color(true);
   if(outcome==='cancel'){await page.locator('.send-btn').click();await color(false);await release('success');}else{await release(outcome);await color(false);}
   assert.equal(await page.locator('.send-btn.stopping').count(),0);
  }
  assert.equal(calls,3);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  console.log(` ✓ ${width}px ${theme}: green idle, red execution/stop, green after success/error/cancel, 44px target, no overflow`);await page.close();
 }
 console.log('SEND BUTTON BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
