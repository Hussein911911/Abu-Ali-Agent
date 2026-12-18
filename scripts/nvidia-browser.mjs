// Optional full-app context/cache browser regression; build first.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';
import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');
process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'0.0.0.0',resolve));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<500});
  await page.addInitScript(()=>{
   localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'nim-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));
  });
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true,openrouter:true,nvidia:true}}));
  await page.route('**/api/connectors/*/status*',r=>r.fulfill({json:{connected:false}}));
  await page.route('https://auth.test/rest/v1/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
  await page.goto(`http://studio.test:${server.address().port}/`);
  await page.waitForSelector('.oauth-toolbar-ready',{state:'attached'});
  await page.evaluate(async()=>{
   const access=await import('/js/provider-access.js');await access.refreshProviderStatus();
   const {openModelPicker}=await import('/js/chat.js');
   const anchor=document.createElement('button');anchor.textContent='Models';document.body.append(anchor);
   openModelPicker(anchor,{provider:'auto',model:'auto'},choice=>window.nimChoice=choice);
  });
  await page.locator('.model-advanced > summary').click();
  await page.locator('.mp-tab[data-p="nvidia"]').click();
  assert.equal(await page.locator('.mp-item').count(),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.ok((await page.locator('.mp-list').textContent()).includes('DeepSeek R1'));
  await page.locator('.mp-item').filter({hasText:'Qwen 2.5 Coder'}).click();
  assert.equal(await page.evaluate(()=>window.nimChoice.provider),'nvidia');
  assert.equal(await page.evaluate(()=>window.nimChoice.model),'qwen/qwen2.5-coder-32b-instruct');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('nvapi-'));
  await page.waitForSelector('.model-picker',{state:'detached'});
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true,openrouter:true,nvidia:false}}));
  await page.evaluate(async()=>{
   const access=await import('/js/provider-access.js');await access.refreshProviderStatus();
   const {openModelPicker}=await import('/js/chat.js');openModelPicker(document.querySelector('button'),{provider:'auto',model:'auto'},()=>{});
  });
  assert.equal(await page.locator('.mp-tab[data-p="nvidia"]').count(),0);
  console.log(` ✓ ${width}px NVIDIA selector/presets/selection; no overflow or key persistence`);
  await page.close();
 }
 console.log('NVIDIA BROWSER PASSED: 4 viewports');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
