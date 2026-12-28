// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<760});let prepares=0,confirms=0,executes=0;
  await page.addInitScript(()=>localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'database-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000})));
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
  await page.route('**/api/connectors/supabase/prepare?*',r=>{prepares++;assert.equal(r.request().postDataJSON().action,'create_tables');return r.fulfill({json:{approvalId:'fixture-prepared',summary:{project:'abcdefgh',tables:['app_notes'],sql:'BEGIN; CREATE TABLE app_notes; COMMIT;'}}});});
  await page.route('**/api/connectors/supabase/confirm?*',r=>{confirms++;return r.fulfill({json:{approvalId:'fixture-confirmed'}});});
  await page.route('**/api/connectors/supabase/execute?*',r=>{executes++;return r.fulfill({json:{ok:true,data:{tables:['app_notes']}}});});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');
  await page.evaluate(async theme=>{document.documentElement.dataset.theme=theme;const s=await import('/js/store.js'),c=await import('/js/connectors.js');const project=s.createProject('Waha','<!doctype html><html lang="ar" dir="rtl"><body><h1>واحة</h1></body></html>');const chat=s.createConversation({title:'Waha',projectId:project.id});s.openChatWorkspace(chat.id);c.saveProfile({legacyConsent:true,type:'supabase',name:'DB',config:{oauth:true,projectRef:'abcdefgh',orgId:'org',url:'https://abcdefgh.supabase.co'},secrets:{anonKey:'sb_publishable_fixture'},bindTo:chat.id});},theme);
  await page.locator('.composer-input').fill('/database');await page.locator('.send-btn').click();await page.locator('.database-plan-input').waitFor();assert.equal(prepares,0);
  await page.getByRole('button',{name:'مثال توضيحي محلي',exact:true}).click();await page.getByRole('button',{name:'حفظ مخطط المشروع محلياً',exact:true}).click();assert.equal(prepares,0);
  const saved=await page.evaluate(()=>{const s=window.studio.state;return s.projects.find(p=>p.id===s.conversations.find(c=>c.id===s.ui.conversationId)?.project_id)?.files;});assert.ok(saved['supabase/schema.json'].includes('app_notes'));assert.ok(saved['supabase/schema.sql'].includes('FORCE ROW LEVEL SECURITY'));
  await page.getByRole('button',{name:'مراجعة وتأكيد إنشاء الجداول',exact:true}).click();await page.getByRole('button',{name:'أؤكد إنشاء الجداول المعروضة',exact:true}).waitFor();assert.equal(prepares,1);assert.equal(executes,0);await page.getByRole('button',{name:'إلغاء',exact:true}).click();assert.equal(confirms,0);assert.equal(executes,0);
  await page.getByRole('button',{name:'مراجعة وتأكيد إنشاء الجداول',exact:true}).click();await page.getByRole('button',{name:'أؤكد إنشاء الجداول المعروضة',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.database-setup')?.textContent.includes('الخدمة أكدت'));assert.equal(confirms,1);assert.equal(executes,1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.modal-overlay.show .modal-close').click();await page.evaluate(()=>window.dispatchEvent(new CustomEvent('studio:workspace-panel',{detail:'code'})));await page.locator('.chat-artifact-panel').waitFor({state:'visible'});assert.ok((await page.locator('.artifact-folder summary').allTextContents()).includes('supabase'));assert.ok((await page.locator('.artifact-files').textContent()).includes('schema.sql'));
  await page.locator('.artifact-close').click();console.log(` ✓ ${width}px ${theme}: local schema+SQL, visible independent cancel/confirm, one execution, grouped files, no overflow`);await page.close();
 }
 console.log('DATABASE DELIVERY BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
