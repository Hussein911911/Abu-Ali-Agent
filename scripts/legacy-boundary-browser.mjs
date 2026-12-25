// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430]){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:true});let writes=0,reads=0;
  await page.addInitScript(()=>{localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'cleanup-browser',email:'owner@gmail.com',user_metadata:{full_name:'أبو علي'}},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true}}));
  await page.route('**/api/connectors/**',r=>{const u=new URL(r.request().url());if(/prepare|confirm|execute|dispatch/.test(u.pathname))writes++;return r.fulfill({json:u.pathname.includes('/github/')?{connected:true,repositories:['owner/current'],guardReady:true,selected:{repository:'owner/current'}}:u.pathname.includes('/supabase/')?{connected:true,guardReady:true,selected:{selected_project_ref:'current-db',status:'ACTIVE_HEALTHY'}}:{connected:true,guardReady:true,source:'server_env',selected:{name:'current-pages',kind:'pages'}}});});
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.composer-input');
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.locator('.sidebar-settings').click();await page.waitForSelector('.settings-view');assert.equal(await page.locator('.sb-url,.sb-key,.tg-keys,.sb-sync,.tg-sync,.migration-panel').count(),0);
  await page.locator('.settings-extras > summary').click();await page.locator('.gh-token').locator('xpath=ancestor::details[1]').locator('summary').click();const before=await page.evaluate(()=>window.studio.state.settings.github.token||'');
  await page.locator('.gh-token').fill('fixture-new-manual-token');await page.locator('.gh-owner').click();await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.evaluate(()=>window.studio.state.settings.github.token||''),before);
  await page.locator('.gh-token').fill('fixture-consented-manual-token');await page.locator('.gh-owner').click();await page.getByRole('button',{name:'أوافق على الحفظ بهذا الجهاز',exact:true}).click();await page.waitForFunction(()=>window.studio.state.settings.github.token==='fixture-consented-manual-token');assert.ok((await page.locator('.gh-token').inputValue()).startsWith('••••'));
  await page.locator('.gh-token').fill('fixture-stale-must-not-save');await page.locator('.gh-owner').click();await page.evaluate(()=>window.AbuAliOAuth.newChat());await page.getByRole('button',{name:'أوافق على الحفظ بهذا الجهاز',exact:true}).click();assert.equal(await page.evaluate(()=>window.studio.state.settings.github.token),'fixture-consented-manual-token');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(writes,0);
  console.log(` ✓ ${width}px: local secret cancellation/explicit consent/stale-scope rejection, retired key sync, preserved key, no writes or overflow`);await page.close();
 }
 console.log('LEGACY BOUNDARY BROWSER PASSED: 3 mobile viewports');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
