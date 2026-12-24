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
 for(const mode of (process.env.CF_TEST_MODE?[process.env.CF_TEST_MODE]:['personal','server_env','server_env_account']))for(const width of (process.env.CF_TEST_WIDTH?[Number(process.env.CF_TEST_WIDTH)]:[360,390,430,1440])){
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<500});
  const connections=new Map();let executions=0,submittedToken='',resourceFailure=false;
  await page.addInitScript(()=>{
   // Exercise real controls without compositor/transition timing in headless Chromium.
   document.addEventListener('DOMContentLoaded',()=>{const style=document.createElement('style');style.textContent='*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}';document.head.append(style);},{once:true});
   if(localStorage.getItem('ws-fixture'))return;
   const settings={agentV2:true,provider:'groq',model:'llama-3.3-70b-versatile'};
   localStorage.setItem('abu-ali-studio:session',JSON.stringify({user:{id:'workspace-browser'},access_token:'fixture-jwt',expires_at:Date.now()+3600000}));
   localStorage.setItem('abu-ali-studio:v1:user:workspace-browser',JSON.stringify({settings,ui:{tab:'chat'},conversations:[],projects:[],messages:[],images:[]}));localStorage.setItem('ws-fixture','yes');
  });
  await page.route('**/api/config',r=>r.fulfill({json:{publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'}}));
  await page.route('**/api/providers/status',r=>r.fulfill({json:{groq:true,gemini:true,openrouter:true}}));
  await page.route('**/api/connectors/*/status*',r=>r.fulfill({json:{configured:true,connected:false,selected:null}}));
  await page.route('https://auth.test/rest/v1/**',r=>r.request().method()==='GET'?r.fulfill({json:r.request().url().includes('/settings?')?[{key:'app',value:{agentV2:true},updated_at:'2000-01-01T00:00:00Z'}]:[]}):r.fulfill({status:204}));
  await page.route('**/api/connectors/cloudflare/**',r=>{
   const url=new URL(r.request().url()),action=url.pathname.split('/').pop(),ws=url.searchParams.get('workspaceId');let connection=connections.get(ws)||{connected:mode!=='personal',source:mode==='personal'?null:'server_env',accountRequired:mode==='server_env_account',selected:null};
   if(action==='accounts')return r.fulfill({json:{accounts:[{id:'a'.repeat(32),name:'Account A'},{id:'b'.repeat(32),name:'Account B'}]}});
   if(action==='connect'){submittedToken=r.request().postDataJSON().token||'';connection={connected:true,source:submittedToken?'user_token':'server_env',accountRequired:false,selected:null};connections.set(ws,connection);return r.fulfill({json:connection});}
   if(action==='status')return r.fulfill({json:{...connection,configured:true,guardReady:true,workspaceId:ws}});
   if(action==='resources'&&resourceFailure)return r.fulfill({status:502,json:{error:'CLOUDFLARE_RESOURCES_FAILED',resourceErrors:[{resource:'pages',code:'CLOUDFLARE_API_FAILED',httpStatus:502,upstreamStatus:500},{resource:'workers',code:'CLOUDFLARE_TOKEN_PERMISSIONS_REQUIRED',httpStatus:403,upstreamStatus:403}]}});
   if(action==='resources'&&url.searchParams.get('page')==='2')return r.fulfill({json:{resources:[{kind:'pages',name:'later-pages'}],warnings:[]}});
   if(action==='resources')return r.fulfill({json:{resources:[{kind:'pages',name:'mobile-pages'},{kind:'worker',name:'mobile-worker'}],warnings:[]}});
   if(action==='select'){connection.selected={...r.request().postDataJSON(),workspaceId:ws};connections.set(ws,connection);return r.fulfill({json:connection});}
   if(action==='read')return r.fulfill({json:{data:url.searchParams.get('action')==='env_names'?[{name:'API_SECRET',value:'••••'}]:[{status:'success',branch:'main',commit:'abc',created_at:'2026-12-03'}]}});
   if(action==='prepare')return r.fulfill({json:{approvalId:'prepared',summary:{project:'later-pages',branch:'main',action:'trigger_deployment'}}});
   if(action==='confirm')return r.fulfill({json:{confirmed:true,approvalId:'confirmed'}});
   if(action==='execute'){assert.equal(r.request().postDataJSON().approvalId,'confirmed');executions++;return r.fulfill({json:{ok:true,summary:'أبو علي أرسل طلب النشر؛ تابع النشرات.'}});}
   return r.fulfill({status:404,json:{error:'unexpected'}});
  });
  await page.goto(`http://studio.test:${server.address().port}/`);await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.oauth-toolbar-ready',{state:'attached'});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(()=>window.studio.state.ui.conversationId),null);
  await page.evaluate(()=>window.AbuAliOAuth.switchWorkspace('primary'));
  await page.evaluate(async()=>{const s=await import('/js/store.js');s.createConversation({title:'Primary only'});s.createProject('Primary project');});
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  await page.evaluate(()=>window.AbuAliOAuth.createWorkspace('Mobile workspace'));
  await page.waitForFunction(()=>window.AbuAliOAuth.workspaces().activeId!=='primary');
  let second=await page.evaluate(()=>window.AbuAliOAuth.workspaces().activeId);
  assert.deepEqual(await page.evaluate(()=>window.studio.state.conversations.filter(c=>(c.workspace_id||'primary')===window.AbuAliOAuth.workspaces().activeId)),[]);
  assert.equal(await page.evaluate(()=>window.studio.state.ui.projectId),null);
  await page.evaluate(async()=>{const s=await import('/js/store.js');const c=s.createConversation({title:'Secondary only'});s.setUI({conversationId:c.id});s.createProject('Secondary project');});
  second=await page.evaluate(()=>window.AbuAliOAuth.workspaces().activeId);
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  await page.evaluate(()=>window.AbuAliOAuth.renameWorkspace(window.AbuAliOAuth.workspaces().activeId,'Renamed mobile workspace'));
  await page.getByRole('button',{name:'Collapse sidebar'}).click();
  assert.ok((await page.evaluate(()=>window.AbuAliOAuth.workspaces().items.find(w=>w.id===window.AbuAliOAuth.workspaces().activeId)?.name))==='Renamed mobile workspace');
  await page.evaluate(()=>window.AbuAliOAuth.renameWorkspace(window.AbuAliOAuth.workspaces().activeId,'مساحة تصميم واجهة Front-end طويلة جداً لاختبار عرض اسم المساحة على الهاتف'));
  await page.waitForFunction(()=>window.AbuAliOAuth.workspaces().items.find(w=>w.id===window.AbuAliOAuth.workspaces().activeId)?.name.includes('Front-end'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.evaluate(()=>window.AbuAliOAuth.renameWorkspace(window.AbuAliOAuth.workspaces().activeId,'Renamed mobile workspace'));
  await page.waitForFunction(()=>window.AbuAliOAuth.workspaces().items.find(w=>w.id===window.AbuAliOAuth.workspaces().activeId)?.name.includes('Renamed mobile workspace'));
  await page.locator('.composer-add').click();
  const menu=page.locator('.composer-quick-menu');assert.deepEqual(await menu.locator('button').allTextContents(),['إرفاق صورة أو ملف','توضيح المهمة','مهمة بالخلفية','نشر المشروع','ربط السياق']);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.keyboard.press('Escape');await page.locator('.workspace-connectors-toggle').click();await page.locator('[data-type="cloudflare"] .conn-select').click();await page.locator('.conn-picker-advanced > summary').click();await page.locator('.conn-setup').click();
  await page.waitForSelector('.cf-connection-dialog .cf-primary:not(:disabled)');
  assert.ok((await page.locator('.oauth-eyebrow').textContent()).includes('ABU ALI STUDIO · SECURE CONNECTION'));
  assert.equal(await page.locator('.cf-connection-dialog .oauth-brands .oauth-mark.cloudflare').count(),1);
  assert.equal(await page.locator('.cf-token').count(),0);
  assert.equal(await page.locator('.cf-dashboard').getAttribute('href'),'https://dash.cloudflare.com/');
  assert.equal(await page.locator('.cf-dashboard').getAttribute('rel'),'noopener noreferrer');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const card=await page.locator('.cf-connection-dialog').boundingBox();assert.ok(card.x>=0&&card.x+card.width<=width);
  await page.locator('.cf-dashboard').focus();await page.keyboard.press('Tab');assert.equal(await page.locator('.cf-connection-dialog .modal-close').evaluate(el=>el===document.activeElement),true);
  await page.screenshot({path:`/tmp/cloudflare-card-${mode}-${width}.png`});
  if(mode!=='personal')assert.ok((await page.locator('.cf-feedback').textContent()).includes('بيئة السيرفر'));
  await page.locator(width===390||mode==='server_env_account'?'.cf-continue':'.cf-primary').click();
  if(mode==='personal'){
   await page.locator('.cf-manual summary').click();
   await page.waitForSelector('.cf-token');
   await page.locator('.cf-account').fill('a'.repeat(32));await page.locator('.cf-token').fill('CF_browser_fixture_secret_12345678901234567890');await page.locator('.cf-connect').click();
   await page.waitForSelector('.cf-target option',{state:'attached'});assert.ok(submittedToken.startsWith('CF_browser_'));
   assert.equal(await page.locator('.cf-token').count(),0);
  }else{
   await page.waitForSelector('.cf-refresh');assert.equal(await page.locator('.cf-token').count(),0);
   assert.ok((await page.locator('.cf-feedback').textContent()).includes('بيئة السيرفر'));
   if(mode==='server_env_account'){
    await page.waitForSelector('.cf-env-accounts option[value="'+ 'a'.repeat(32)+'"]',{state:'attached'});
    await page.locator('.cf-env-accounts').selectOption('a'.repeat(32));await page.locator('.cf-use-account').click();
   }
   await page.waitForSelector('.cf-target option',{state:'attached'});assert.equal(submittedToken,'');
  }
  await page.locator('.cf-advanced > summary').click();await page.locator('.cf-more').click();await page.waitForSelector('.cf-target option[value="2"]',{state:'attached'});await page.locator('.cf-target').selectOption('2');
  await page.locator('.cf-select').click();await page.waitForFunction(()=>document.querySelector('.cf-feedback')?.textContent.includes('تم حفظ'));
  await page.waitForSelector('.binding-success');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('.binding-stay').click();
  assert.ok((await page.locator('.cf-target option:checked').textContent()).includes('later-pages'));
  await page.locator('.cf-refresh').click();await page.waitForFunction(()=>document.querySelector('.cf-target option:checked')?.textContent.includes('later-pages'));
  assert.ok((await page.locator('.cf-workspace-scope').textContent()).includes('Renamed mobile workspace'));
  assert.equal(await page.locator('.cf-deploy').isVisible(),false);
  await page.locator('.cf-advanced > summary').click();
  assert.ok(await page.evaluate(async()=>{const c=await import('/js/connectors.js');return c.activeProfiles(window.studio.state.ui.conversationId).some(p=>p.type==='cloudflare');}));
  await page.screenshot({path:`/tmp/workspace-target-${mode}-${width}.png`});
  await page.locator('.cf-env').click();await page.waitForFunction(()=>document.querySelector('.cf-output')?.textContent.includes('API_SECRET'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.cf-deploy').click();await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.modal-overlay').length===1);assert.equal(executions,0);
  await page.locator('.cf-deploy').click();await page.getByRole('button',{name:'تأكيد النشر',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.cf-output')?.textContent.includes('أرسل طلب النشر'));assert.equal(executions,1);
  await page.evaluate(()=>window.studio.flushSave());
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('CF_browser_fixture_secret_12345678901234567890'));
  await page.evaluate(()=>window.AbuAliOAuth.switchWorkspace('primary'));await page.waitForSelector('.modal-overlay',{state:'detached'});
  assert.ok((await page.evaluate(()=>window.studio.state.conversations.filter(c=>(c.workspace_id||'primary')===window.AbuAliOAuth.workspaces().activeId))).every(c=>c.title!=='Secondary only'));
  assert.ok(!(await page.evaluate(()=>window.AbuAliOAuth.workspace().projects)).some(p=>p.name==='Secondary project'));
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.evaluate(id=>window.AbuAliOAuth.switchWorkspace(id),second);
  await page.waitForFunction(()=>window.AbuAliOAuth.workspaces().activeId!=='primary');
  assert.ok((await page.evaluate(()=>window.studio.state.conversations.filter(c=>(c.workspace_id||'primary')===window.AbuAliOAuth.workspaces().activeId))).some(c=>c.id===second));
  assert.ok(!(await page.evaluate(()=>window.studio.state.conversations.filter(c=>(c.workspace_id||'primary')===window.AbuAliOAuth.workspaces().activeId))).some(c=>c.title==='Primary only'));
  await page.evaluate(()=>window.studio.flushSave());await page.reload();await page.waitForFunction(()=>!!window.studio&&!!window.AbuAliOAuth);await page.waitForSelector('.oauth-toolbar-ready',{state:'attached'});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(()=>window.studio.state.ui.conversationId),null);
  assert.notEqual(await page.evaluate(()=>window.AbuAliOAuth.workspaces().activeId),second,'reload starts a fresh isolated chat');
  await page.evaluate(id=>window.AbuAliOAuth.switchWorkspace(id),second);
  assert.ok((await page.evaluate(()=>window.AbuAliOAuth.workspaces().items.find(w=>w.id===window.AbuAliOAuth.workspaces().activeId)?.name))==='Renamed mobile workspace');
  assert.ok((await page.evaluate(()=>window.AbuAliOAuth.workspaces().items)).some(w=>w.name==='Renamed mobile workspace'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.workspace-connectors-toggle').click();await page.locator('[data-type="cloudflare"] .conn-select').click();await page.locator('.conn-picker-advanced > summary').click();await page.locator('.conn-setup').click();await page.waitForSelector('.cf-continue:not(:disabled)');await page.locator('.cf-continue').click({noWaitAfter:true});
  await page.waitForFunction(()=>document.querySelector('.cf-target option:checked')?.textContent.includes('later-pages'));
  if(width<640){
   resourceFailure=true;await page.locator('.cf-refresh').click();await page.waitForFunction(()=>document.querySelector('.cf-feedback')?.textContent.includes('Cloudflare HTTP 500'));
   assert.equal(await page.locator('.cf-select').isDisabled(),true);assert.ok((await page.locator('.cf-feedback').textContent()).includes('Workers:'));assert.ok(!(await page.locator('.cf-feedback').textContent()).includes('Pages read permission required'));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(mode==='server_env'&&width===390)await page.screenshot({path:'/tmp/cf-binding-error-mobile.png',animations:'disabled'});
   resourceFailure=false;await page.locator('.cf-refresh').click();await page.waitForFunction(()=>document.querySelector('.cf-target option:checked')?.textContent.includes('later-pages'));
  }
  if(width<640){await page.locator('.cf-select').click();await page.waitForSelector('.binding-chat-note');await page.waitForSelector('.cf-connection-overlay',{state:'detached'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  console.log(`  ✓ ${width}px ${mode} workspace create/rename/switch/reload/history/project isolation; Cloudflare secure form, target, masked names, cancel/confirmed deploy, no token persistence or overflow`);
  if(width<640){
  if(await page.locator('.cf-connection-overlay').count()){await page.keyboard.press('Escape');await page.waitForSelector('.cf-connection-overlay',{state:'detached'});}
  // Unified shell: themes, continuation and sandboxed artifacts without mode navigation.
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'settings'})));
  await page.locator('[data-theme-choice="light"]').click();
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.back-to-chat').click();
  await page.evaluate(async()=>{const {openCloudflare}=await import('/js/cloudflare-ui.js');openCloudflare();});await page.waitForSelector('.cf-primary');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.cf-connection-dialog')).backgroundImage),'none');
  await page.keyboard.press('Escape');await page.waitForSelector('.cf-connection-overlay',{state:'detached'});
  assert.equal(await page.locator('.composer-mode').count(),0);
  const artifactId=await page.evaluate(async()=>{const s=await import('/js/store.js');return s.createProject('Unified continuation','<!doctype html><html><body>Unified preview content</body></html>').id;});
  await page.evaluate(()=>window.AbuAliOAuth.workspaceAction('panel'));
  await page.locator('.artifact-project').selectOption(artifactId);
  assert.ok((await page.locator('.chat-artifact-panel iframe').getAttribute('srcdoc')).includes('Unified preview content'));
  assert.equal(await page.locator('.chat-artifact-panel iframe').getAttribute('sandbox'),'allow-scripts');
  assert.equal(await page.evaluate(()=>window.studio.state.ui.tab),'chat');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(mode==='server_env'&&width===390)await page.screenshot({path:'/tmp/unified-chat-light-preview.png',animations:'disabled'});
  await page.locator('.artifact-continue').click();
  assert.ok(await page.evaluate(()=>{const c=window.studio.state.conversations.find(c=>c.id===window.studio.state.ui.conversationId);return c?.workspace_id===c?.id&&window.studio.state.projects.find(p=>p.id===c?.project_id)?.html.includes('Unified preview content');}));
  if(width>=760)await page.locator('.artifact-close').click();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'settings'})));
  await page.locator('[data-theme-choice="dark"]').click();
  await page.locator('.back-to-chat').click();
  await page.reload();await page.waitForSelector('.composer-input');
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
  await page.locator('.workspace-title').click();await page.getByRole('button',{name:'قواعد المشروع / Workspace Rules',exact:true}).click();
  await page.locator('.rules-text').fill('MOBILE_WORKSPACE_GUIDELINE');await page.locator('.rules-save').click();
  await page.waitForFunction(()=>document.querySelector('.rules-feedback')?.textContent.includes('محفوظة')||document.querySelector('.rules-feedback')?.textContent.includes('تم حفظ'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.rules-presets button').first().click();await page.locator('.rules-save').click();
  if(mode==='server_env'&&width===390)await page.screenshot({path:'/tmp/workspace-rules-mobile.png',animations:'disabled'});
  await page.locator('.rules-close').click();await page.waitForSelector('.workspace-rules-editor',{state:'detached'});
  const rulesWorkspace=await page.evaluate(()=>window.AbuAliOAuth.workspaces().activeId);
  await page.evaluate(()=>window.studio.flushSave());await page.reload();await page.waitForSelector('.composer-input');
  assert.ok(await page.evaluate(id=>window.studio.state.settings.workspaces[id].rules.includes('MOBILE_WORKSPACE_GUIDELINE'),rulesWorkspace));
  await page.evaluate(id=>window.AbuAliOAuth.switchWorkspace(id),rulesWorkspace);
  await page.locator('.composer-input').fill('/');await page.locator('.composer-input').dispatchEvent('input');
  await page.waitForSelector('.quick-command-menu:not([hidden])');
  assert.equal(await page.locator('.quick-command-menu [data-command]').count(),5);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(mode==='server_env'&&width===390)await page.screenshot({path:'/tmp/quick-commands-mobile.png',animations:'disabled'});
  await page.locator('[data-command="review"]').click();assert.equal(await page.locator('.composer-input').inputValue(),'/review ');
  await page.locator('.quick-command-trigger').click();await page.locator('[data-command="plan"]').click();
  assert.equal(await page.locator('.composer-input').inputValue(),'/plan ');
  let autoRequests=[],gatewayLimited=false;
  await page.route('**/api/ai/**',r=>{
   autoRequests.push(r.request().url());assert.ok(!r.request().headers()['x-provider-key']);
   if(gatewayLimited)return r.fulfill({status:429,headers:{'Retry-After':'37'},json:{error:'RATE_LIMITED',retryAfter:37}});
   const aiBody=r.request().postDataJSON();const system=aiBody.systemInstruction?.parts?.[0]?.text||aiBody.messages?.[0]?.content;assert.ok(system.includes('MOBILE_WORKSPACE_GUIDELINE'));
   if(r.request().url().includes('/ai/groq/'))return r.fulfill({status:429,json:{error:'PROVIDER_REQUEST_FAILED',upstreamStatus:429}});
   return r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({candidates:[{content:{parts:[{text:'Fallback fulfilled safely.'}]},finishReason:'STOP'}]})+'\n\n'});
  });
  await page.evaluate(async()=>{const s=await import('/js/store.js');s.setSettings({provider:'auto',model:'auto'},{legacyConsent:true});});
  await page.locator('.composer-input').fill('Hello, how are you today?');await page.locator('.send-btn').click();
  await page.waitForSelector('.response-provider');
  assert.ok((await page.locator('.response-provider').last().textContent()).includes('أبو علي'));
  assert.ok(autoRequests.some(u=>u.includes('/ai/groq/'))&&autoRequests.some(u=>u.includes('/ai/gemini/')));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.waitForFunction(()=>!document.querySelector('.send-btn')?.classList.contains('stopping'));
  const noteCount=await page.locator('.response-provider').count();const projectCount=await page.evaluate(()=>window.studio.state.projects.length);
  await page.locator('.composer-input').fill('/plan architecture before edits');await page.locator('.send-btn').click();
  await page.waitForFunction(n=>document.querySelectorAll('.response-provider').length>n,noteCount);
  assert.equal(await page.evaluate(()=>window.studio.state.projects.length),projectCount);
  await page.waitForFunction(()=>!document.querySelector('.send-btn')?.classList.contains('stopping'));
  if(await page.locator('.task-mode-toggle').getAttribute('aria-pressed')==='true')await page.locator('.task-mode-toggle').click();
  gatewayLimited=true;const beforeQuota=autoRequests.length;await page.locator('.composer-input').fill('/plan quota test');await page.locator('.send-btn').click();
  await page.waitForFunction(()=>document.querySelector('.chat-error')?.textContent.includes('37'));
  assert.equal(autoRequests.length,beforeQuota+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.evaluate(()=>window.AbuAliOAuth.switchWorkspace('primary'));await page.waitForSelector('.composer-input');
  assert.ok(!(await page.evaluate(async()=>{const r=await import('/js/workspace-rules-context.js');return r.workspaceRulesContext();})).includes('MOBILE_WORKSPACE_GUIDELINE'));
  const navigation=page.getByRole('button',{name:'Open navigation',exact:true});if(await navigation.count())await navigation.click();
  await page.locator('.studio-nav-drawer').waitFor({state:'visible'});
  const navText=await page.locator('.studio-nav-drawer').textContent();assert.ok(!navText.includes('Builder')&&!navText.includes('Image Studio')&&!navText.includes('البلد'));
  }
  await page.close();
 }
 console.log(`WORKSPACES BROWSER PASSED: ${(process.env.CF_TEST_MODE?1:3)*(process.env.CF_TEST_WIDTH?1:4)} viewport/credential scenarios`);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
