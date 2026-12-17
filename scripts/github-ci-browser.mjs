// Actual unified Chat, real confirmation banners, mocked GitHub HTTP (no live dispatch).
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:true});let reads=0,prepared=0,confirmed=0,executed=0;
  await page.addInitScript(()=>{if(!localStorage.getItem('abu-ali-studio:session'))localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'ci-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true,nvidia:true}}));
  await page.route('**/api/connectors/**',r=>{
   const u=new URL(r.request().url()),action=u.pathname.split('/').pop();
   if(action==='ci'){assert.equal(r.request().method(),'GET');assert.match(u.searchParams.get('workspaceId')||'',/^[a-f0-9-]{36}$/);assert.equal(u.searchParams.get('repo'),'o/r');reads++;if(u.searchParams.has('runId'))return r.fulfill({json:{jobs:[{number:1,status:'completed',conclusion:'success',durationSeconds:82,steps:[{label:'TypeScript',status:'completed',conclusion:'success',durationSeconds:3},{label:'Build',status:'completed',conclusion:'success',durationSeconds:7},{label:'Unit tests',status:'completed',conclusion:'success',durationSeconds:70}]}]}});return r.fulfill({json:{runs:[{id:17,status:'completed',conclusion:'success',branch:'abu-ali/long-mobile-check-branch-name',commit:'a'.repeat(40),createdAt:'2026-12-03T10:00:00Z',durationSeconds:85},{id:16,status:'in_progress',conclusion:null,branch:'main',commit:'b'.repeat(40),durationSeconds:null}]}});}
   if(action==='prepare'){prepared++;const payload=r.request().postDataJSON();assert.equal(payload.action,'dispatch_checks');assert.equal(payload.params.workflow,'studio-check.yml');assert.equal(payload.params.ref,'main');return r.fulfill({json:{approvalId:'prepared',summary:{repository:'o/r',workflow:'studio-check.yml',ref:'main',sha:'a'.repeat(40),action:'Run manual CI checks on GitHub Actions; review branch code.'}}});}
   if(action==='confirm'){confirmed++;assert.equal(r.request().postDataJSON().approvalId,'prepared');return r.fulfill({json:{approvalId:'confirmed'}});}
   if(action==='execute'){executed++;assert.equal(r.request().postDataJSON().approvalId,'confirmed');return r.fulfill({json:{ok:true,data:{accepted:true,requestedSha:'a'.repeat(40)}}});}
   return r.fulfill({json:{connected:false}});
  });
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');await page.evaluate(async()=>{const c=await import('/js/connectors.js');c.saveProfile({type:'github',name:'CI workspace repo',config:{repo:'o/r',branch:'main',oauth:true,authMode:'oauth'}});});
  await page.locator('.composer-input').fill('/');await page.locator('[data-command="ci"]').click();assert.equal(await page.locator('.composer-input').inputValue(),'/ci ');assert.equal(reads,0);assert.equal(prepared,0);
  await page.locator('.send-btn').click();await page.waitForSelector('.ci-run');assert.equal(prepared,0);await page.locator('.ci-run summary').first().click();await page.waitForFunction(()=>document.querySelector('.ci-steps')?.textContent.includes('TypeScript'));await page.locator('.ci-steps details summary').first().click();assert.ok((await page.locator('.ci-card').textContent()).includes('1m 25s'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.ci-dispatch').click();await page.waitForSelector('.conn-confirm:not([hidden])');assert.equal(executed,0);assert.equal(confirmed,0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('.conn-confirm-no').click();await page.waitForFunction(()=>document.querySelector('.ci-feedback')?.textContent.includes('أُلغي الطلب'));assert.equal(executed,0);
  await page.locator('.ci-dispatch').click();await page.waitForSelector('.conn-confirm:not([hidden])');assert.equal(executed,0);await page.locator('.conn-confirm-yes').click();await page.waitForFunction(()=>document.querySelector('.ci-feedback')?.textContent.includes('قَبِل طلب التشغيل'));assert.equal(confirmed,1);assert.equal(executed,1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.ok(!(await page.locator('.ci-card').textContent()).includes('fixture-jwt'));await page.screenshot({path:`/tmp/github-ci-${width}.png`,animations:'disabled'});
  await page.evaluate(()=>window.AbuAliOAuth.createWorkspace('Other'));await page.waitForSelector('.composer-input');assert.equal(await page.locator('.ci-dispatch').count(),0);assert.equal(executed,1);
  console.log(` ✓ ${width}px: draft-first /ci, live metadata, collapsible safe steps, cancel/confirmed dispatch, isolated workspace, zero overflow`);await page.close();
 }
 console.log('GITHUB CI BROWSER PASSED: 3 mobile viewports');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
