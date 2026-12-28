// Real unified Chat discovery UI; all provider/connector HTTP is mocked.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium as playwright} from 'playwright-core';import chromium,{inflate} from '@sparticuz/chromium';
const libs=await inflate('node_modules/@sparticuz/chromium/bin/al2023.tar.br');process.env.LD_LIBRARY_PATH=path.join(libs,'lib')+':'+(process.env.LD_LIBRARY_PATH||'');
const root=path.resolve('dist'),policy=fs.readFileSync('public/_headers','utf8').match(/Content-Security-Policy: (.+)/)[1];const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://test').pathname,file=path.resolve(root,'.'+(url==='/'?'/index.html':url));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Security-Policy',policy);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
await new Promise(r=>server.listen(0,'0.0.0.0',r));let browser;
try{
 browser=await playwright.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--host-resolver-rules=MAP studio.test 127.0.0.1','--no-proxy-server'],headless:true});
 for(const width of [360,390,430,1440])for(const theme of ['dark','light']){
 const page=await browser.newPage({viewport:{width,height:900}});let ai=0,writes=0,finishReason='stop';const payloads=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{if(window.top!==window)return;localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'intent-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));});
 await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
 await page.route('https://auth.test/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
 await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true}}));
 await page.route('**/api/connectors/**',r=>{if(/prepare|confirm|execute|dispatch/.test(r.request().url()))writes++;return r.fulfill({json:{connected:false}});});
 await page.route('**/api/ai/**',r=>{ai++;payloads.push(r.request().postDataJSON());return r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'شرح بسيط من النموذج.'},finish_reason:finishReason}]})+'\n\ndata: [DONE]\n\n'});});
 await page.goto(`http://studio.test:${server.address().port}/`);await page.locator('.composer-input').waitFor();await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
 await page.locator('.prompt-more summary').click();
 for(let i=0;i<4;i++){const button=page.locator('.suggestion').nth(i),text=await button.getAttribute('data-prompt');await button.click();assert.equal(await page.locator('.composer-input').inputValue(),text);assert.equal(await page.locator('.composer-input').evaluate(e=>e===document.activeElement),true);assert.equal(ai,0);assert.equal(await page.locator('.msg-user').count(),0);}
 await page.locator('.composer-input').fill('');
 const send=async text=>{await page.locator('.composer-input').fill(text);await page.locator('.send-btn').click();};
 for(const greeting of ['هاباشا','السلام عليكم']){await send(greeting);assert.equal(ai,0);assert.equal(await page.locator('.send-btn.stopping').count(),0);assert.ok((await page.locator('.messages').textContent()).includes(greeting==='هاباشا'?'هلا بيك':'وعليكم السلام'));}
 assert.equal(await page.locator('.clarification-chip').count(),0);
 await send('شنو صلاحيتتك');assert.equal(ai,0);assert.ok((await page.locator('.messages').textContent()).includes('ماكو كنِكتر مفعّل'));
 await page.evaluate(async()=>{const s=await import('/js/store.js'),c=await import('/js/connectors.js');c.saveProfile({type:'github',name:'Enabled repo',config:{oauth:true,authMode:'oauth',repo:'owner/demo'},secrets:{},bindTo:s.state.ui.conversationId});});
 await send('شنو صلاحياتك؟');assert.equal(ai,0);assert.ok((await page.locator('.messages').textContent()).includes('يحتاج نتيجة فحص'));await page.evaluate(async()=>{const s=await import('/js/store.js'),c=await import('/js/connectors.js');c.setConnectorEnabled(s.state.ui.conversationId,'github',false);});
 await send('شنو يعني API؟');await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('شرح بسيط'));await page.waitForFunction(()=>!document.querySelector('.send-btn.stopping'));assert.equal(ai,1);assert.equal(payloads[0].max_tokens,768);assert.equal(await page.evaluate(()=>window.studio.state.projects.length),0);
 finishReason='length';await send('ليش الرد قصير؟');await page.waitForFunction(()=>document.querySelector('.messages')?.textContent.includes('الرد غير مكتمل'));await page.waitForFunction(()=>!document.querySelector('.send-btn.stopping'));assert.equal(ai,2);finishReason='stop';
 await send('سويلي متجر بيه دفع وتسجيل دخول وقاعدة بيانات');await page.getByRole('button',{name:'نظام ببيانات حقيقية',exact:true}).waitFor();assert.equal(ai,2);assert.ok((await page.locator('.messages').textContent()).includes('اقتراحي'));assert.equal(await page.locator('.clarification-chip[aria-pressed=true]').count(),0);assert.equal(await page.locator('.clarification-option-card[data-recommended=true]').count(),1);
 await page.getByRole('button',{name:'نظام ببيانات حقيقية',exact:true}).click();await page.getByRole('button',{name:'أحتاج مقارنة الخدمات',exact:true}).waitFor();assert.equal(ai,2);await page.getByRole('button',{name:'أحتاج مقارنة الخدمات',exact:true}).click();await page.getByRole('button',{name:'مقارنة بديلين',exact:true}).click();await page.getByRole('button',{name:'متابعة بالخطة',exact:true}).waitFor();assert.equal(ai,2);assert.equal(writes,0);await page.getByRole('button',{name:'متابعة بالخطة',exact:true}).click();assert.ok((await page.locator('.composer-input').inputValue()).startsWith('/plan '));assert.equal(ai,2);assert.equal(await page.evaluate(()=>window.studio.state.projects.length),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);await page.screenshot({path:`/tmp/intent-dialogue-${width}-${theme}.png`,animations:'disabled'});
 console.log(` ✓ ${width}px ${theme}: grounded capabilities without tool execution, visible truncation without retry, complex scope + suggestions, draft-only choices, no writes/errors/overflow`);await page.close();
 }
 console.log('CONVERSATION INTENT BROWSER PASSED: 8 viewport/theme cases');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
