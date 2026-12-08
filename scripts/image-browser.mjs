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
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':'text/plain');res.end(fs.readFileSync(file));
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
  await page.route('**/api/images/generate',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from([137,80,78,71,13,10,26,10])}));
  const failed=await page.evaluate(async()=>{const {generateImage}=await import('/js/pollinations.js');try{await generateImage({prompt:'truncated'});return 'unexpected-ready';}catch(e){return e.code;}});
  assert.equal(failed,'IMAGE_DECODE_FAILED');console.log(`  ✓ Chromium ${width}px: truncated PNG never reaches ready`);
  await page.route('**/api/images/generate',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from(PNG_BASE64,'base64')}));
  const policyFailure=await page.evaluate(async()=>{const policy=document.createElement('meta');policy.httpEquiv='Content-Security-Policy';policy.content="img-src 'self'";document.head.append(policy);const {generateImage}=await import('/js/pollinations.js');try{await generateImage({prompt:'policy test'});return 'unexpected-ready';}catch(e){return e.code;}});
  assert.equal(policyFailure,'IMAGE_CSP_BLOCKED');console.log(`  ✓ Chromium ${width}px: blocked data source reports CSP reason`);await page.close();
 }
 console.log('IMAGE BROWSER PASSED: 12 checks');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
