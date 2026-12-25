// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<600});const errors=[];let logins=0,writes=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
  await page.route('**/api/connectors/**',r=>{if(/prepare|confirm|execute|dispatch/.test(r.request().url()))writes++;return r.fulfill({json:{connected:false}});});
  await page.route('https://auth.test/**',r=>{
   if(r.request().url().includes('grant_type=password')){logins++;return r.fulfill({json:{access_token:'fixture-jwt',refresh_token:'fixture-refresh',expires_in:3600,user:{id:'settings-owner',email:'owner@example.test'}}});}
   return r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204});
  });
  const navigate=async destination=>{await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.locator(destination==='settings'?'.sidebar-settings':'.sidebar-account').click();};
  const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForSelector('.composer-input');
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  assert.equal(await page.locator('.sidebar-account-menu').count(),0);
  assert.equal(await page.locator('.sidebar-settings').getAttribute('aria-label'),'Settings / الإعدادات');
  assert.equal(await page.locator('.sidebar-settings').textContent(),'');
  const settingsTarget=await page.locator('.sidebar-settings').boundingBox();assert.ok(settingsTarget.width>=44&&settingsTarget.height>=44);
  await page.locator('.sidebar-settings').focus();await page.keyboard.press('Enter');await page.waitForSelector('.settings-view:not(.account-view)');
  assert.equal(await page.locator('.auth-card,.sb-signin,.sb-url,.sb-key,.tg-keys,.tg-sync,.sb-sync,.migration-panel').count(),0);
  assert.equal(await page.locator('.default-provider').isVisible(),false);
  await page.locator(`[data-theme-choice="${theme}"]`).click();assert.equal(await page.locator(`[data-theme-choice="${theme}"]`).getAttribute('aria-pressed'),'true');
  const oldFix=await page.locator('.tg-autofix').isChecked();await page.locator('.tg-autofix').locator('xpath=..').click();assert.equal(await page.evaluate(()=>window.studio.state.settings.agent.autoFixPreview),!oldFix);
  await page.locator('.img-default-size').selectOption('1280x720');assert.equal(await page.evaluate(()=>window.studio.state.settings.image.width),1280);
  assert.equal(await page.locator('.data-clear').isVisible(),false);await page.locator('.settings-danger > summary').click();assert.equal(await page.locator('.data-clear').isVisible(),true);await page.locator('.settings-danger > summary').click();
  assert.equal(await page.locator('.migration-panel').count(),0);await page.locator('.settings-page-heading').scrollIntoViewIfNeeded();await noOverflow();await page.screenshot({path:`/tmp/settings-polish-${width}-${theme}.png`,fullPage:true});
  await navigate('account');await page.waitForSelector('.account-view');assert.equal(await page.locator('.appearance-card').count(),0);assert.equal(await page.locator('.sb-url,.sb-key,.sb-sync,.tg-sync,.tg-keys,.advanced-connection').count(),0);assert.ok(!(await page.locator('#view').textContent()).includes('sb_publishable_fixture'));assert.equal(await page.locator('.sb-signin').isVisible(),true);
  await page.locator('.sb-signin').click();assert.ok((await page.locator('.auth-feedback').textContent()).includes('أدخل'));assert.equal(logins,0);
  await page.locator('.sb-email').fill('owner@example.test');await page.locator('.sb-pass').fill('fixture-password');await page.locator('.password-toggle').click();assert.equal(await page.locator('.sb-pass').getAttribute('type'),'text');await page.locator('.password-toggle').click();
  await page.locator('.sb-signin').click();await page.waitForSelector('.sb-signout:not([hidden])');assert.equal(logins,1);assert.equal(await page.locator('.sb-signin').isVisible(),false);
  assert.equal(await page.locator('.sb-sync,.tg-sync,.sb-url,.sb-key').count(),0);await noOverflow();await page.screenshot({path:`/tmp/account-minimal-${width}-${theme}.png`});
  await page.locator('.account-back').click();await page.waitForSelector('.composer-input');await page.getByRole('button',{name:'Open navigation',exact:true}).click();assert.ok((await page.locator('.sidebar-account').textContent()).includes('owner@example.test'));await page.screenshot({path:`/tmp/sidebar-account-${width}-${theme}.png`});await page.locator('.sidebar-account').click();
  await page.locator('.sb-signout').click();await page.waitForSelector('.sb-signin:not([hidden])');assert.equal(await page.evaluate(()=>window.studio.state.session),null);assert.equal(writes,0);await noOverflow();assert.deepEqual(errors,[]);
  console.log(` ✓ ${width}px ${theme}: settings/account split, direct settings icon + keyboard, no sync/credential DOM, preferences, mocked login/logout, no overflow or external writes`);await page.close();
 }
 console.log('SETTINGS ACCOUNT BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
