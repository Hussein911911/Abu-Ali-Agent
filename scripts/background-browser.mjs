// Full Chat + actual provider streaming path with mocked HTTP, never live inference.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:true});let releases=[],nimCalls=0,writes=0;
  await page.addInitScript(()=>{if(!localStorage.getItem('abu-ali-studio:session'))localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'background-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,nvidia:true,gemini:true}}));
  await page.route('**/api/connectors/**',r=>{if(/prepare|confirm|execute/.test(r.request().url()))writes++;return r.fulfill({json:{connected:false}});});
  await page.route('**/api/ai/**',async r=>{let answer='Foreground answer.';if(r.request().url().includes('/nvidia/')){nimCalls++;await new Promise(resolve=>releases.push(resolve));answer='Background analysis result.';}try{await r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:answer},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'});}catch{/* Expected when cancel aborts an in-flight browser request. */}});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');await page.evaluate(async()=>{const s=await import('/js/store.js');s.setSettings({provider:'auto',model:'auto'},{legacyConsent:true});});
  await page.locator('.composer-input').fill('/plan architecture deeply');await page.locator('.composer-add').click();await page.locator('.composer-quick-menu').last().getByRole('button',{name:'مهمة بالخلفية',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.background-jobs')?.textContent.includes('جارٍ العمل'));assert.equal(nimCalls,1);
  assert.equal(await page.locator('.send-btn').getAttribute('aria-label'),'Send message');await page.locator('.composer-input').fill('Hello, how are you today?');await page.locator('.send-btn').click();await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('Foreground answer.'));
  assert.ok((await page.locator('.background-jobs').textContent()).includes('جارٍ العمل'));
  await page.locator('.messages .activity-steps > summary').first().click();const step=page.locator('.messages .activity-step').first();await step.locator('summary').click();assert.equal(await step.getAttribute('open'),'');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  releases.shift()();await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('تم — وهاي النتيجة'));assert.ok((await page.locator('.messages').textContent()).includes('Background analysis result.'));
  await page.waitForFunction(()=>!document.querySelector('.send-btn')?.classList.contains('stopping'));
  await page.locator('.composer-input').fill('/plan second background task');await page.locator('.composer-add').click();await page.locator('.composer-quick-menu').last().getByRole('button',{name:'مهمة بالخلفية',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.background-jobs')?.textContent.includes('جارٍ العمل'));
  await page.locator('.composer-input').fill('/plan queued task');await page.locator('.composer-add').click();await page.locator('.composer-quick-menu').last().getByRole('button',{name:'مهمة بالخلفية',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.background-jobs')?.textContent.includes('بالانتظار'));
  assert.equal(nimCalls,2);await page.locator('.task-job-drawer > summary').click();const chips=page.locator('.background-job');await chips.filter({hasText:'بالانتظار'}).getByRole('button').click();await chips.filter({hasText:'جارٍ العمل'}).getByRole('button').click();releases.shift()();await page.waitForFunction(()=>!document.querySelector('.background-jobs')?.textContent.includes('جارٍ العمل'));assert.equal(nimCalls,2);
  assert.ok((await page.locator('.messages').textContent()).includes('توقفت مهمة الخلفية'));
  assert.ok((await page.locator('.task-state-line').textContent()).includes('مسودة مكتملة — لا تطبيق أو نشر'));assert.ok(!(await page.locator('.task-state-line').textContent()).includes('نجاح مطابق'));
  assert.equal(writes,0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.ok(!(await page.locator('.activity-steps').allTextContents()).join('').includes('fixture-jwt'));
  assert.ok((await page.locator('.background-jobs').textContent()).includes('GitHub Actions'));
  await page.screenshot({path:`/tmp/background-${width}.png`,animations:'disabled'});console.log(` ✓ ${width}px: background Auto planning, concurrent foreground answer, collapsible steps, bounded queue, cancellation, no writes/overflow`);await page.close();
 }
 console.log('BACKGROUND BROWSER PASSED: 3 mobile viewports');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
