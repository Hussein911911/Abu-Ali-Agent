// Optional Chromium full-chat regression; npm run build first.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist');const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:true});let prepared='',writes=[],confirmations=0;let reads=0;
  await page.addInitScript(()=>{localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'loop-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
  await page.route('**/api/connectors/**',r=>{
   const u=new URL(r.request().url()),action=u.pathname.split('/').pop();if(action!=='status')assert.match(u.searchParams.get('workspaceId')||'',/^[a-f0-9-]{36}$/);
   if(u.pathname.includes('/cloudflare/')){
    if(action==='status')return r.fulfill({json:{connected:true,selected:{kind:'pages',name:'loop-pages',revision:'v1'}}});
    if(action==='read'){reads++;return r.fulfill({json:{data:u.searchParams.get('commit')==='0'.repeat(40)?[]:[{id:'d'.repeat(36),status:'failure',stage:'build',commit:'b'.repeat(40)}]}});}
   }
   if(action==='request'){const body=r.request().postDataJSON();assert.equal(body.method,'GET');return r.fulfill({json:body.path.endsWith('/pulls/7')?{head:{sha:'a'.repeat(40)}}:{default_branch:'main'}});}
   if(action==='prepare'){prepared=r.request().postDataJSON().action;return r.fulfill({json:{approvalId:'prepared-'+prepared,summary:{action:prepared,repo:'o/r',files:['index.html'],warning:'Merge may trigger Pages deployment'}}});}
   if(action==='confirm'){assert.equal(r.request().postDataJSON().approvalId,'prepared-'+prepared);confirmations++;return r.fulfill({json:{approvalId:'confirmed-'+prepared}});}
   if(action==='execute'){assert.equal(r.request().postDataJSON().approvalId,'confirmed-'+prepared);writes.push(prepared);return r.fulfill({json:{ok:true,summary:'Confirmed operation complete',data:prepared==='push'?{number:7,url:'https://github.com/o/r/pull/7'}:{commit:'b'.repeat(40),number:7,branch:'main'}}});}
   return r.fulfill({json:{connected:false}});
  });
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');
  await page.locator('.composer-input').fill('/workflow');await page.locator('.send-btn').click();await page.waitForSelector('.closed-loop-card');
  await page.evaluate(async()=>{const s=await import('/js/store.js'),c=await import('/js/connectors.js');c.saveProfile({legacyConsent:true,type:'github',name:'Workflow repo',config:{oauth:true,authMode:'oauth',repo:'o/r'}});const p=s.createProject('Workflow artifact','<h1>Mobile change</h1>');for(const chat of s.workspaceRows('conversations'))s.patchRow('conversations',chat.id,{project_id:p.id});});
  assert.equal(writes.length,0);assert.ok((await page.locator('.task-state-line').textContent()).includes('محلي فقط'));await page.getByRole('button',{name:'فحص ثم طلب تأكيد إنشاء PR',exact:true}).click();await page.waitForSelector('.conn-confirm:not([hidden])');assert.equal(writes.length,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.conn-confirm-yes').click();await page.waitForSelector('.closed-loop-host[hidden]',{state:'attached'});await page.locator('.task-reopen-workflow').click();await page.getByRole('button',{name:'مراجعة وتأكيد دمج PR',exact:true}).waitFor();assert.deepEqual(writes,['push']);assert.ok((await page.locator('.task-state-line').textContent()).includes('مفتوح للمراجعة'));assert.ok(!(await page.locator('.task-state-line').textContent()).includes('دُمج بتأكيد'));
  await page.getByRole('button',{name:'مراجعة وتأكيد دمج PR',exact:true}).click();await page.waitForSelector('.conn-confirm:not([hidden])');assert.deepEqual(writes,['push']);await page.locator('.conn-confirm-yes').click();
  await page.getByRole('button',{name:'متابعة النشر — قراءة فقط',exact:true}).click();await page.waitForSelector('.closed-loop-host[hidden]',{state:'attached'});await page.locator('.task-reopen-workflow').click();await page.getByRole('button',{name:'مسودة طلب تشخيص وإصلاح',exact:true}).waitFor();assert.deepEqual(writes,['push','merge_pull_request']);assert.equal(confirmations,2);assert.equal(reads,2);
  await page.getByRole('button',{name:'مسودة طلب تشخيص وإصلاح',exact:true}).click();assert.ok((await page.locator('.composer-input').inputValue()).includes('PR #7'));assert.equal(writes.length,2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.ok(!(await page.locator('.closed-loop-card').textContent()).includes('fixture-jwt'));
  const task=await page.evaluate(async()=>{const t=await import('/js/task-state.js');return t.taskSnapshot(window.studio.state.ui.conversationId);});assert.equal(task.steps.pr,'merged');assert.equal(task.steps.deploy,'failed');assert.equal(task.steps.checks,'pending');assert.ok((await page.locator('.task-state-line').textContent()).includes('دُمج بتأكيد'));
  await page.screenshot({path:`/tmp/closed-loop-${width}.png`,animations:'disabled'});console.log(` ✓ ${width}px actual chat: two explicit gates, exact-commit polling, failure recovery draft, zero overflow`);await page.close();
 }
 console.log('CLOSED LOOP BROWSER PASSED: 3 mobile viewports');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
