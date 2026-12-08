// Optional real-Chromium regression. Install playwright-core and
// @sparticuz/chromium without saving them before running this script.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';
import chromium,{inflate} from '@sparticuz/chromium';
import {PNG_BASE64} from './fixtures/image-data.mjs';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');
process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const csp=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];
const server=http.createServer((req,res)=>{
 if(req.url==='/image-decode-test'){res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':csp});res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main>');return;}
 const file=path.resolve('public','.'+new URL(req.url,'http://test').pathname);if(!file.startsWith(path.resolve('public')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/plain');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'0.0.0.0',resolve));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:chromium.args,headless:true});
 for(const width of [360,390,430,1440]){
  const page=await browser.newPage({viewport:{width,height:850}});
  await page.route('**/api/images/generate',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from(PNG_BASE64,'base64')}));
  await page.goto(`http://localhost:${server.address().port}/image-decode-test`);
  const output=await page.evaluate(async()=>{
   const {runtime}=await import('/js/security.js');const store=await import('/js/store.js');const {generateImage}=await import('/js/pollinations.js');const {renderMarkdown}=await import('/js/markdown.js');
   runtime.publicMode=true;store.setSession({user:{id:'browser-test'},access_token:'test-jwt',expires_at:Date.now()+3600000});
   const result=await generateImage({prompt:'golden gate'});document.querySelector('main').innerHTML=renderMarkdown(`![**gold** _gate_](${result.url})`);const image=document.querySelector('img');await image.decode();return {width:image.naturalWidth,height:image.naturalHeight,exact:image.getAttribute('src')===result.url,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert.deepEqual(output,{width:1,height:1,exact:true,overflow:false});console.log(`  ✓ Chromium ${width}px: exact src decodes under production CSP`);
  // Same production CSP: data: must be decoded locally, never fetched.
  const actions = await page.evaluate(async () => {
   const {imageSourceBlob,imageFilename,openImageViewer} = await import('/js/image-actions.js');
   const src = document.querySelector('img').src;
   const link = document.createElement('link');link.rel='stylesheet';link.href='/css/app.css';document.head.append(link);
   const style = document.createElement('style');style.textContent = "/* Generated media controls stay inside narrow chat/gallery cards. */\n.message-image-actions,.img-card-actions{flex-wrap:wrap;max-width:100%}\n.message-image-actions button,.img-card-actions button{min-height:44px;flex-shrink:0}\n.img-card-prompt{display:block;-webkit-line-clamp:unset;overflow:visible;white-space:pre-wrap;overflow-wrap:anywhere}\n.msg-content p{overflow-wrap:anywhere}\n.image-viewer{box-sizing:border-box;width:min(1100px,100%);max-width:100vw;height:94dvh;max-height:100dvh;margin:auto;padding:14px;background:#090f1c;color:#dce6f5;border:1px solid #304159;border-radius:16px;overflow:hidden}\n.image-viewer[open]{display:flex;flex-direction:column;gap:10px}\n.image-viewer::backdrop{background:#030710ed;backdrop-filter:blur(8px)}\n.image-viewer header,.image-viewer-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}\n.image-viewer button{background:#182536;color:#dce6f5;border:1px solid #3e516c;border-radius:9px;padding:9px 12px;min-height:44px;font:13px system-ui;cursor:pointer}\n.image-viewer button:focus-visible{outline:2px solid #80bbff;outline-offset:2px}\n.image-viewer-stage{flex:1;min-height:0;overflow:auto;display:grid;place-items:center;background:#0b1220;border-radius:12px;overscroll-behavior:contain}\n.image-viewer-stage img{max-width:100%;max-height:100%;object-fit:contain;transition:transform .18s ease}\n.image-viewer.is-zoomed .image-viewer-stage{display:block}\n.image-viewer.is-zoomed img{max-width:none;max-height:none}\n.image-viewer footer{flex-shrink:0;max-height:36%;overflow:auto}\n.image-viewer-prompt{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0;font:13px/1.5 system-ui}\n.image-viewer-file,.image-viewer-help{font:11px/1.5 system-ui;color:#a9b9d0;overflow-wrap:anywhere;margin:5px 0}\n@media(max-width:430px){.image-viewer{height:100dvh;border-radius:0;padding:10px}.image-viewer-actions{justify-content:flex-start}.image-viewer-actions button{flex:1 1 40%}}\n@media(prefers-reduced-motion:reduce){.image-viewer-stage img{transition:none}}\n";document.head.append(style);
   const bytes = await imageSourceBlob(src);
   for (const mime of ['image/jpeg','image/webp']) { const blob=await imageSourceBlob(src.replace('image/png',mime));if(blob.type!==mime)throw Error('MIME mismatch'); }
   let invalid=false;try{await imageSourceBlob('data:image/png;base64,');}catch{invalid=true;}
   window.regenerated=0;
   openImageViewer({src,prompt:'rose <script> خط عربي',regenerate:()=>window.regenerated++});
   await document.querySelector('dialog img').decode();
   return {type:bytes.type,size:bytes.size,filename:imageFilename('Rose / !','image/png'),invalid,dialog:document.querySelector('dialog').open,safe:!document.querySelector('dialog script')};
  });
  assert.equal(actions.type,'image/png');assert.ok(actions.size>0);assert.equal(actions.filename,'abu-ali-rose.png');assert.ok(actions.invalid&&actions.dialog&&actions.safe);
  await page.evaluate(()=>document.addEventListener('click',e=>{if(e.target.tagName==='A')window.lastDownload={name:e.target.download,href:e.target.href};},true));
  const downloadEvent=page.waitForEvent('download');
  await page.locator('[data-action="download"]').click();
  const download=await downloadEvent;assert.ok((await page.evaluate(()=>window.lastDownload.name)).endsWith('.png'));assert.equal(await download.failure(),null);
  await page.locator('[data-action="zoom"]').click();assert.ok(await page.locator('dialog').evaluate(el=>el.classList.contains('is-zoomed')));
  await page.locator('[data-action="zoom"]').click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('[data-action="regenerate"]').click();assert.equal(await page.evaluate(()=>window.regenerated),1);await page.locator('dialog').waitFor({state:'detached'});
  await page.evaluate(async()=>{const {openImageViewer}=await import('/js/image-actions.js');openImageViewer({src:document.querySelector('main img').src,prompt:'rose'});});
  await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});
  console.log(`  ✓ Chromium ${width}px: typed Blob, safe prompt, download event, zoom/fit, regenerate, Escape and no overflow`);
  await page.route('**/api/images/generate',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from([137,80,78,71,13,10,26,10])}));
  const failed=await page.evaluate(async()=>{const {generateImage}=await import('/js/pollinations.js');try{await generateImage({prompt:'truncated'});return 'unexpected-ready';}catch(e){return e.code;}});
  assert.equal(failed,'IMAGE_DECODE_FAILED');console.log(`  ✓ Chromium ${width}px: truncated PNG never reaches ready`);
  await page.route('**/api/images/generate',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from(PNG_BASE64,'base64')}));
  const policyFailure=await page.evaluate(async()=>{const policy=document.createElement('meta');policy.httpEquiv='Content-Security-Policy';policy.content="img-src 'self'";document.head.append(policy);const {generateImage}=await import('/js/pollinations.js');try{await generateImage({prompt:'policy test'});return 'unexpected-ready';}catch(e){return e.code;}});
  assert.equal(policyFailure,'IMAGE_CSP_BLOCKED');console.log(`  ✓ Chromium ${width}px: blocked data source reports CSP reason`);await page.close();
 }
 console.log('IMAGE BROWSER PASSED: 16 scenarios');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
