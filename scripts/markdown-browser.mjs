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
  const page=await browser.newPage({viewport:{width,height:920},hasTouch:width<500});
  await page.addInitScript(()=>localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'markdown-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000})));
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true,openrouter:true,nvidia:true}}));
  await page.route('**/api/connectors/*/status*',r=>r.fulfill({json:{connected:false}}));
  await page.route('https://auth.test/rest/v1/**',r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fulfill({status:204}));
  await page.goto(`http://studio.test:${server.address().port}/`);
  await page.waitForSelector('.oauth-toolbar-ready',{state:'attached'});
  const result=await page.evaluate(async()=>{
   const {renderMarkdown}=await import('/js/markdown.js');
   const prose='## نتيجة المراجعة (Front-end)\n\nالعربية أولاً (Cache-Control: no-cache)، ثم English terms. <br>سطر ثانٍ واضح.\n\nEnglish first (واجهة المستخدم): Cache-Control is preserved.\n\n- العنصر الأول (Front-end)<br/>شرح Cache-Control: no-store\n- English item (العربية)<br />Second line\n\n';
   const table='| الخاصية | Front-end configuration | Cache-Control header | الملاحظات |\n| --- | --- | --- | --- |\n| التخزين المؤقت | CacheControlHeader | no-cache, no-store | أول<br>ثاني<br/>ثالث<br />رابع |\n| التوافق | ResponsiveLayoutConfiguration | max-age=3600 | واجهة (Front-end) عربية وإنكليزية |';
   const messages=document.querySelector('.messages');messages.classList.remove('is-new-chat');
   messages.innerHTML='<article class="msg msg-assistant"><div class="msg-avatar">AI</div><div class="msg-body"><div class="msg-content">'+renderMarkdown(prose+table)+'</div></div></article>';
   const wrap=messages.querySelector('.md-table-wrap'),grid=wrap.querySelector('table'),cell=grid.querySelector('tbody tr td:nth-child(2)'),p=messages.querySelectorAll('p');
   const range=document.createRange();range.selectNodeContents(cell);const wordRects=[...range.getClientRects()];
   const css=getComputedStyle(cell),li=messages.querySelector('li');
   return {tableWidth:grid.getBoundingClientRect().width,wrapWidth:wrap.clientWidth,scrollWidth:wrap.scrollWidth,overflow:document.documentElement.scrollWidth>innerWidth,wordLines:new Set(wordRects.map(r=>Math.round(r.top))).size,wordBreak:css.wordBreak,overflowWrap:css.overflowWrap,headersNowrap:[...grid.querySelectorAll('th')].every(h=>getComputedStyle(h).whiteSpace==='nowrap'),bidi:[...messages.querySelectorAll('p,li,th,td')].every(el=>el.dir==='auto'&&getComputedStyle(el).unicodeBidi==='plaintext'),paragraphDirections:[getComputedStyle(p[0]).direction,getComputedStyle(p[1]).direction],lineHeight:parseFloat(getComputedStyle(li).lineHeight)/parseFloat(getComputedStyle(li).fontSize),breaks:grid.querySelectorAll('tbody tr:first-child td:last-child br').length,rawBreaks:messages.textContent.includes('<br'),rows:grid.querySelectorAll('tbody tr').length};
  });
  assert.equal(result.overflow,false);assert.equal(result.wordLines,1);
  assert.equal(result.wordBreak,'normal');assert.equal(result.overflowWrap,'normal');
  assert.equal(result.headersNowrap,true);assert.equal(result.bidi,true);
  assert.deepEqual(result.paragraphDirections,['rtl','ltr']);assert.ok(result.lineHeight>=1.6);
  assert.equal(result.breaks,3);assert.equal(result.rawBreaks,false);assert.equal(result.rows,2);
  if(width<640){assert.ok(result.tableWidth>=560);assert.ok(result.scrollWidth>result.wrapWidth);}
  const wrap=page.locator('.md-table-wrap');await wrap.scrollIntoViewIfNeeded();await wrap.focus();
  if(width<640){
   await page.keyboard.press('ArrowRight');
   await page.waitForFunction(()=>document.querySelector('.md-table-wrap').scrollLeft>0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  await page.screenshot({path:`/tmp/markdown-${width}.png`,fullPage:true});
  console.log(` ✓ ${width}px table geometry/word integrity/keyboard scroll; br normalization, RTL+LTR, line-height, no document overflow`);
  await page.close();
 }
 console.log('MARKDOWN BROWSER PASSED: 4 viewports');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
