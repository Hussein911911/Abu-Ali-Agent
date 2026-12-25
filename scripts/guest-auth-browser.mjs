// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
 const page=await browser.newPage({viewport:{width,height:900}});let ai=0,auth=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
 await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
 await page.route('**/api/ai/**',r=>{ai++;return r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'أبو علي: جاهز.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'});});
 await page.route('**/api/connectors/**',r=>r.fulfill({json:{connected:false}}));
 await page.route('https://auth.test/**',r=>{
 if(r.request().url().includes('grant_type=password')||r.request().url().endsWith('/signup')){auth++;if(auth===1)return r.fulfill({status:400,json:{error_description:'Invalid login credentials'}});return r.fulfill({json:{access_token:'fixture-jwt',refresh_token:'fixture-refresh',expires_in:3600,user:{id:'guest-auth-owner',email:'guest@example.test'}}});}
 return r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204});
 });
 await page.goto(`http://studio.test:${server.address().port}/`);await page.locator('.guest-auth-actions').waitFor();await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
 assert.equal(await page.locator('.guest-login').isVisible(),true);assert.equal(await page.locator('.guest-signup').isVisible(),true);
 await page.locator('.guest-login').click();await page.locator('.guest-auth-sheet').waitFor();assert.equal(await page.locator('.guest-draft-notice').isVisible(),false);assert.equal(await page.locator('.sb-email').evaluate(el=>el===document.activeElement),true);
 await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('.guest-auth-close').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('.sb-signup').evaluate(el=>el===document.activeElement),true);
 await page.keyboard.press('Escape');assert.equal(await page.locator('.guest-auth-sheet').count(),0);assert.equal(await page.locator('.guest-login').evaluate(el=>el===document.activeElement),true);
 await page.locator('.guest-signup').click();assert.equal(await page.locator('.sb-pass').getAttribute('autocomplete'),'new-password');await page.locator('.guest-auth-close').click();
 await page.locator('.composer-input').fill('هاي رسالة مسودة للمتابعة');await page.locator('.send-btn').click();await page.locator('.guest-auth-sheet').waitFor();assert.equal(await page.locator('.guest-draft-notice').isVisible(),true);assert.equal(ai,0);assert.equal(await page.evaluate(()=>window.studio.state.messages.length),0);assert.equal(await page.evaluate(()=>window.studio.state.conversations.length),0);
 assert.equal(await page.evaluate(()=>Object.values(localStorage).some(value=>value.includes('هاي رسالة مسودة للمتابعة'))),false);
 await page.keyboard.press('Escape');assert.equal(await page.locator('.composer-input').inputValue(),'هاي رسالة مسودة للمتابعة');
 await page.locator('.composer-input').fill('/bg افحص المشروع');await page.locator('.send-btn').click();assert.equal(await page.locator('.guest-auth-sheet').count(),1);assert.equal(await page.evaluate(()=>window.studio.state.messages.length),0);assert.equal(ai,0);
 await page.keyboard.press('Escape');await page.locator('.composer-input').fill('هاي رسالة مسودة للمتابعة');await page.locator('.send-btn').click();assert.equal(await page.locator('.guest-auth-sheet').count(),1);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('.guest-auth-sheet').evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));});await page.screenshot({path:`/tmp/guest-auth-${width}-${theme}.png`});
 await page.locator('.sb-signin').click();assert.ok((await page.locator('.auth-feedback').textContent()).includes('أدخل'));assert.equal(auth,0);
 await page.locator('.sb-email').fill('guest@example.test');await page.locator('.sb-pass').fill('fixture-password');await page.locator('.sb-signin').click();await page.waitForFunction(()=>document.querySelector('.auth-feedback')?.textContent.includes('Invalid login'));assert.equal(ai,0);assert.equal(await page.locator('.guest-draft-notice').isVisible(),true);
 await page.locator('.sb-signin').click();await page.locator('.guest-auth-sheet').waitFor({state:'detached'});await page.locator('.composer-input').waitFor();assert.equal(await page.locator('.composer-input').inputValue(),'هاي رسالة مسودة للمتابعة');assert.equal(await page.locator('.guest-auth-actions').count(),0);assert.equal(ai,0);assert.equal(await page.evaluate(()=>window.studio.state.messages.length),0);assert.equal(await page.evaluate(()=>window.studio.state.ui.projectId),null);assert.equal(await page.locator('[inert]').filter({has:page.locator('.composer-input')}).count(),0);
 await page.locator('.send-btn').click();await page.waitForFunction(()=>document.querySelector('.msg-assistant .msg-content')?.textContent.includes('جاهز')||document.querySelector('.msg.assistant')?.textContent.includes('جاهز'));assert.ok(ai>0);assert.deepEqual(errors,[]);console.log(` ✓ ${width}px ${theme}: header login/signup, sheet focus/Escape, pre-send gate, retry, draft-only resume, explicit resend, no overflow`);await page.close();
 }
 console.log('GUEST AUTH BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
