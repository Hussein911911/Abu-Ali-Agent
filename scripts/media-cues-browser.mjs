// Optional: npm install --no-save --package-lock=false playwright-core @sparticuz/chromium
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';
import chromium,{inflate} from '@sparticuz/chromium';
import {PNG_BASE64} from './fixtures/image-data.mjs';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');
process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://test').pathname;
 if(url==='/cues-test') {res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':policy});res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/cues-polish.css"><body class="has-oauth"><main style="height:100dvh;width:100%;min-width:0"></main><div id="toasts"></div><div id="modal-root"></div>');return;}
 if(url==='/cues-polish.css'){res.setHeader('Content-Type','text/css');res.end(fs.readFileSync('src/connector-ui.css','utf8')+'\n'+fs.readFileSync('src/workspace-polish.css','utf8'));return;}
 if(url==='/assets/connector-ui.js'){res.setHeader('Content-Type','text/javascript');res.end(fs.readFileSync('dist/assets/connector-ui.js'));return;}
 const file=path.resolve('public','.'+url);if(!file.startsWith(path.resolve('public')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/plain');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'0.0.0.0',resolve));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:chromium.args,headless:true});
 for(const width of [360,390,430,1440]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<500});
  await page.goto(`http://localhost:${server.address().port}/cues-test`);
  await page.evaluate(async src=>{
   const store=await import('/js/store.js');const {renderChatPanel}=await import('/js/chat.js');
   const {runtime}=await import('/js/security.js');runtime.publicMode=true;store.setSession({user:{id:'compact-test'},access_token:'fixture-token',expires_at:Date.now()+3600000});
   const conv=store.createConversation({mode:'chat'});store.setUI({conversationId:conv.id});
   store.addMessage(conv.id,'user','ارسم وردة / rose');
   store.addMessage(conv.id,'assistant',`أبو علي\n\n![Generated image](${src})\n\nA rose in moonlight`);
   window.expectedPrompt='A golden rose in moonlight, cinematic detailed petals. '.repeat(20)+'وصف عربي <script>not executable</script>';
   store.putRow('images',{id:'cue-image',prompt:window.expectedPrompt,url:src,width:1024,height:1024,model:'flux',status:'ready',created_at:new Date().toISOString()});
   window.panel=renderChatPanel(document.querySelector('main'));
  },'data:image/png;base64,'+PNG_BASE64);
  await page.locator('img.md-img').evaluate(image=>image.decode());
  const overflow=()=>page.evaluate(()=>({page:document.documentElement.scrollWidth>innerWidth,controls:[...document.querySelectorAll('.message-image-actions,.img-card-actions,.image-size-cue')].some(el=>el.scrollWidth>el.clientWidth+1),buttons:[...document.querySelectorAll('.message-image-actions button,.img-card-actions button')].some(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return r.left<p.left-1||r.right>p.right+1;})}));
  assert.deepEqual(await overflow(),{page:false,controls:false,buttons:false});
  assert.equal(await page.locator('.message-image-actions button svg').count(),4);
  assert.equal(await page.locator('.image-size-cue').textContent(),'1024×1024');
  assert.equal(await page.locator('.generated-image-prompt').getAttribute('open'),null);
  assert.equal(await page.locator('.generated-image-prompt p').isVisible(),false);
  assert.equal(await page.locator('.generated-image-prompt p').textContent(),await page.evaluate(()=>window.expectedPrompt));
  assert.equal(await page.locator('.generated-image-prompt script').count(),0);
  if(width<=430){
   assert.equal(await page.locator('.message-image-actions button>span').first().isVisible(),false);
   assert.ok(await page.locator('.message-image-actions button').evaluateAll(buttons=>buttons.every(b=>b.getBoundingClientRect().width>=44&&b.getBoundingClientRect().height>=44&&b.getAttribute('aria-label')&&b.title)));
   assert.equal(await page.locator('.message-image-actions').evaluate(el=>new Set([...el.children].map(b=>Math.round(b.getBoundingClientRect().top))).size),1);
  }
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedPrompt=text;}}}));
  await page.locator('.generated-image-copy').click();assert.equal(await page.evaluate(()=>window.copiedPrompt),await page.evaluate(()=>window.expectedPrompt));
  await page.locator('.generated-image-prompt summary').focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('.generated-image-prompt p').isVisible(),true);
  assert.deepEqual(await overflow(),{page:false,controls:false,buttons:false});
  await page.locator('.generated-image-prompt summary').click();assert.equal(await page.locator('.generated-image-prompt p').isVisible(),false);
  // Decorative icon markup must not change the surrounding skin/spacing tokens.
  const skin=()=>page.evaluate(()=>[...document.querySelectorAll('.chat-head,.messages,.msg,.msg-content,.message-image-actions,.message-image-actions button,.msg-meta')].map(el=>{const s=getComputedStyle(el);return [s.color,s.backgroundColor,s.padding,s.margin,s.gap,s.borderRadius,s.fontSize];}));
  const before=await skin();
  await page.evaluate(()=>{window.cueCopies=[...document.querySelectorAll('.ui-cue')].map(el=>[el,el.parentElement,el.nextSibling]);window.cueCopies.forEach(([el])=>el.remove());});
  assert.deepEqual(await skin(),before);
  await page.evaluate(()=>window.cueCopies.forEach(([el,parent,next])=>parent.insertBefore(el,next)));
  await page.locator('.generated-image-open svg').dispatchEvent('click');
  assert.equal(await page.locator('dialog[open]').count(),1);
  assert.equal(await page.locator('dialog button svg').count(),5);
  await page.locator('[data-action="zoom"] span').click();assert.equal(await page.locator('[data-action="zoom"]').textContent(),'Fit image');
  await page.locator('[data-action="zoom"] svg').dispatchEvent('click');assert.equal(await page.locator('[data-action="zoom"]').textContent(),'Zoom 100%');
  const downloadEvent=page.waitForEvent('download');await page.locator('[data-action="download"] svg').dispatchEvent('click');const download=await downloadEvent;assert.equal(await download.failure(),null);
  await page.locator('[data-action="close"] svg').dispatchEvent('click');await page.locator('dialog').waitFor({state:'detached'});
  await page.route('**/api/images/generate',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from(PNG_BASE64,'base64')}));
  const regeneration=page.waitForRequest('**/api/images/generate');
  await page.locator('.generated-image-regen').click();
  const request=await regeneration;assert.equal(request.postDataJSON().prompt,await page.evaluate(()=>window.expectedPrompt));
  await page.waitForFunction(()=>document.querySelectorAll('.msg-generated-image').length===2);
  assert.ok(await page.locator('.generated-image-prompt').evaluateAll(items=>items.every(el=>!el.open)));
  await page.evaluate(async()=>{window.panel.cleanup();const store=await import('/js/store.js');store.state.images=store.state.images.filter(image=>image.id==='cue-image');const {renderImagesView}=await import('/js/images.js');window.cleanupGallery=renderImagesView(document.querySelector('main'));});
  await page.locator('.img-el').evaluate(image=>image.decode());
  assert.deepEqual(await overflow(),{page:false,controls:false,buttons:false});
  assert.equal(await page.locator('.img-card').count(),1);
  assert.equal(await page.locator('.img-card-actions button[aria-label]').count(),6);
  assert.equal(await page.locator('.image-size-cue').getAttribute('title'),'1024×1024 · 1:1');
  await page.locator('.img-open svg').dispatchEvent('click');assert.equal(await page.locator('dialog[open]').count(),1);
  await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});
  await page.evaluate(async()=>{
   document.querySelector('main').style.height='calc(100dvh - 52px)';
   const header=document.createElement('header');header.id='topbar';header.innerHTML='<div class="top-actions"></div>';document.body.prepend(header);
   window.AbuAliOAuth={context:()=>({signedIn:true,email:'test@example.test',publicMode:true,epoch:1,conversationId:null}),subscribe:()=>()=>{},subscribeHistory:()=>()=>{},history:()=>[],workspace:()=>({title:'Abu Ali Studio',mode:'chat',projects:[]}),request:async()=>({configured:true,connected:false,selected:null}),workspaceAction:action=>window.chromeAction=action,link(){},unlink(){},logout:async()=>{}};
   window.addEventListener('studio:navigate',event=>window.chromeNavigate=event.detail);
   await import('/assets/connector-ui.js');
  });
  await page.locator('.workspace-panel-toggle svg').waitFor();
  await page.locator('.workspace-panel-toggle').click();assert.equal(await page.evaluate(()=>window.chromeAction),'panel');
  await page.locator('.studio-menu-toggle').click();
  assert.equal(await page.locator('.sidebar-views').count(),0);assert.equal(await page.locator('.sidebar-new svg').count(),1);assert.equal(await page.locator('.sidebar-account svg').count(),1);
  assert.equal(await page.locator('.studio-nav-drawer').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  await page.locator('.sidebar-account svg').dispatchEvent('click');await page.locator('.sidebar-account-menu button').nth(1).click();
  assert.equal(await page.evaluate(()=>window.chromeNavigate),'settings');await page.locator('.studio-nav-drawer').waitFor({state:'detached'});
  console.log(`  ✓ Chromium ${width}px: real Chat/Gallery icons, compact badge, unchanged skin/spacing, no control overflow, nested clicks, collapsed/expanded prompt, exact prompt copy/regeneration, single-row mobile actions, viewer download and React navigation`);
  await page.close();
 }
 console.log('MEDIA CUES BROWSER PASSED: 4 viewport scenarios');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
