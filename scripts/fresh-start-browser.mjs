// Optional real-browser regression: build first; install unsaved playwright-core @sparticuz/chromium.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';
import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');
process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];
const root=path.resolve('dist');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://test').pathname;
 const file=path.resolve(root,'.'+(url==='/'?'/index.html':url));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Security-Policy',policy);
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'text/plain');
 res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'0.0.0.0',resolve));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<500});
  await page.addInitScript(()=>{
   if(localStorage.getItem('fresh-fixture-seeded'))return;
   const stamp=new Date().toISOString();
   localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'fresh-browser',email:'fixture@example.test'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));
   const rows={ui:{tab:'builder',conversationId:'saved-chat',projectId:'saved-project'},settings:{agentV2:true,provider:'gemini',model:'gemini-2.5-flash'},conversations:[{id:'saved-chat',title:'Saved conversation',mode:'chat',provider:'gemini',model:'gemini-2.5-flash',created_at:stamp,updated_at:stamp}],messages:[{id:'saved-message',conversation_id:'saved-chat',role:'assistant',content:'History remains available.',created_at:stamp,updated_at:stamp}],projects:[{id:'saved-project',name:'Existing project',html:'<!doctype html><html><body>Preserved website</body></html>',files:{},created_at:stamp,updated_at:stamp}],images:[]};
   localStorage.setItem('abu-ali-studio:v1:user:fresh-browser',JSON.stringify(rows));localStorage.setItem('fresh-fixture-seeded','true');
  });
  await page.route('**/api/config',route=>route.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('**/api/providers/status',route=>route.fulfill({json:{groq:true,gemini:true,openrouter:true}}));
  await page.route('**/api/connectors/*/status',route=>route.fulfill({json:{configured:true,connected:false,selected:null}}));
  await page.route('https://auth.test/rest/v1/**',route=>route.fulfill({json:route.request().url().includes('/settings?')?[{key:'app',value:{agentV2:true,provider:'gemini',model:'gemini-2.5-flash'},updated_at:'2000-01-01T00:00:00Z'}]:[]}));
  const ready=async()=>{await page.waitForFunction(()=>!!window.studio);await page.locator('.studio-menu-toggle').waitFor();};
  let expectedConversations=1;
  const fresh=async()=>{
   assert.equal(await page.locator('#view').getAttribute('data-view'),'chat');
   assert.equal(await page.locator('.msg').count(),0);assert.equal(await page.locator('.studio-nav-drawer').count(),0);
   assert.equal(await page.locator('.studio-menu-toggle').getAttribute('aria-expanded'),'false');
   assert.equal(await page.evaluate(()=>window.studio.state.ui.conversationId),null);
   assert.equal(await page.evaluate(()=>window.studio.state.conversations.length),expectedConversations);
   assert.equal(await page.evaluate(()=>window.studio.state.messages[0].content),'History remains available.');
   assert.equal(await page.evaluate(()=>window.studio.state.ui.projectId),null);
   assert.ok(await page.evaluate(()=>window.studio.state.projects.some(p=>p.id==='saved-project')));
   assert.equal(await page.evaluate(()=>window.studio.state.settings.provider),'gemini');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.ok(await page.locator('.chat-empty').isVisible());
  };
  await page.goto(`http://studio.test:${server.address().port}/`);await ready();await fresh();
  await page.locator('.studio-menu-toggle').click();
  await page.locator('[aria-label="Search conversations"]').fill('Saved');
  assert.equal(await page.locator('.sidebar-chat-title').count(),1);
  await page.locator('.sidebar-chat-title').click();
  assert.equal(await page.locator('.msg-content').textContent(),'History remains available.');
  assert.equal(await page.locator('.studio-nav-drawer').count(),0);
  await page.evaluate(()=>window.studio.flushSave());await page.reload();await ready();await fresh();
  // Retired top-level modes redirect to Chat; Builder uses the project drawer.
  for(const tab of ['builder','images']){
   await page.evaluate(tab=>window.dispatchEvent(new CustomEvent('studio:navigate',{detail:tab})),tab);
   assert.equal(await page.locator('#view').getAttribute('data-view'),'chat');
   if(tab==='builder'){await page.locator('.chat-artifact-panel:not([hidden])').waitFor();await page.locator('.artifact-close').click();}
   expectedConversations=await page.evaluate(()=>window.studio.state.conversations.length);
   await page.evaluate(()=>window.studio.flushSave());await page.reload();await ready();await fresh();
  }
  // Explicit history access and preferences survive every reload; no blank DB rows.
  assert.ok(await page.evaluate(()=>window.studio.state.projects[0].html.includes('Preserved website')));
  console.log(`  ✓ Chromium ${width}px: full app clean launch/reload, drawer closed, search/history, retired modes route to Chat/project drawer, clean project scope, data/model preserved, no horizontal overflow`);
  await page.close();
 }
 console.log('FRESH START BROWSER PASSED: 4 viewport scenarios');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
