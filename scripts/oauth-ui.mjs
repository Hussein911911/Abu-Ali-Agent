import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<header><div class="top-actions"></div></header><div id="modal-root"></div>',{url:'https://studio.test',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window;
let ctx={signedIn:true,email:'owner@test.local',publicMode:true,epoch:1,conversationId:'conv-a'},connected=false,links=[],requests=[],subscribers=[],popup;
let blockPopup=false,projectLoads=0;
w.confirm=()=>true;
w.open=()=>{if(blockPopup)return null;popup={closed:false,location:{href:''},close(){this.closed=true;}};return popup;};
w.AbuAliOAuth={context:()=>ctx,subscribe:cb=>{subscribers.push(cb);return()=>{subscribers=subscribers.filter(x=>x!==cb);};},logout:async()=>{},unlink:()=>{connected=false;},link:(...args)=>links.push(args),request:async(p,a,b)=>{
 requests.push({p,a,b});
 if(a==='status')return{configured:true,connected,selected:null};
 if(a==='authorize')return{url:`https://studio.test/api/connectors/${p}/authorize?state=test`};
 if(a==='projects'){projectLoads++;return{organizations:[{id:'a',name:'Alpha Org'},{id:'b',name:'Beta Org'}],projects:[{ref:'aaa',name:'Alpha Project',organization_id:'a'},{ref:'bbb',name:'Beta Project',organization_id:'b'}]};}
 if(a.startsWith('repositories'))return{repositories:[{id:1,name:'owner/private-repo',private:true,default_branch:'main'}],nextPage:null};
 if(a==='select')return{selected:p==='supabase'?{name:'Alpha Project',selected_org_id:b.org_id,selected_project_ref:b.project_ref,project_url:'https://aaa.supabase.co',anon_key:'sb_publishable_test'}:{name:b.repository,repository:b.repository}};
 if(a==='disconnect'){connected=false;return{connected:false};}
 throw new Error('Unexpected route');
}};
const wait=()=>new Promise(r=>setTimeout(r,25));
let count=0;const check=(name,ok)=>{assert.ok(ok,name);console.log(`  ✓ ${name}`);count++;};
const click=text=>{const btn=[...w.document.querySelectorAll('button')].find(b=>b.textContent.includes(text));assert.ok(btn,`button ${text}`);btn.click();};
const message=(origin,source,provider)=>{const event=new w.Event('message');Object.defineProperties(event,{origin:{value:origin},source:{value:source},data:{value:{type:'CONNECTOR_OAUTH_SUCCESS',provider}}});w.dispatchEvent(event);};
const change=(select,value)=>{select.value=value;select.dispatchEvent(new w.Event('change',{bubbles:true}));};
try{
 w.eval(fs.readFileSync('dist/assets/connector-ui.js','utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await wait();await wait();
 check('React connector pills mount in workspace header',w.document.querySelectorAll('.oauth-pill').length===2);
 click('Supabase');await wait();
 check('light launcher shows exact copy and prominent action',w.document.querySelector('.oauth-dialog.light') && w.document.body.textContent.includes('Log in to Supabase') && w.document.body.textContent.includes('You will be prompted to log in and connect your account'));
 click('Open window');await wait();
 check('popup starts from same-origin server launch ticket',popup.location.href.includes('/api/connectors/supabase/authorize'));
 const before=projectLoads;
 message('https://evil.test',popup,'supabase');await wait();
 message('https://studio.test',{},'supabase');await wait();
 check('forged OAuth messages cannot open resource selector',projectLoads===before);
 connected=true;message('https://studio.test',popup,'supabase');await wait();await wait();
 check('valid same-origin popup completion opens project selector',w.document.querySelectorAll('.oauth-field select').length===2);
 let selects=w.document.querySelectorAll('.oauth-field select');
 check('project selector filters by selected organization',selects[1].textContent.includes('Alpha Project')&&!selects[1].textContent.includes('Beta Project'));
 change(selects[0],'b');await wait();selects=w.document.querySelectorAll('.oauth-field select');
 check('changing organization updates project choices',selects[1].textContent.includes('Beta Project')&&!selects[1].textContent.includes('Alpha Project'));
 change(selects[0],'a');await wait();selects=w.document.querySelectorAll('.oauth-field select');change(selects[1],'aaa');await wait();click('Connect Project');await wait();await wait();
 check('Connect Project links only captured workspace scope',links[0][0]==='supabase'&&links[0][2]==='conv-a'&&links[0][1].selected_project_ref==='aaa');
 connected=false;w.dispatchEvent(new w.CustomEvent('studio:connector-updated'));await wait();click('GitHub');await wait();blockPopup=true;click('Open window');await wait();
 check('blocked popup displays actionable error',w.document.querySelector('[role=alert]').textContent.includes('Popup blocked'));
 blockPopup=false;click('Open window');await wait();connected=true;message('https://studio.test',popup,'github');await wait();await wait();
 check('GitHub picker shows private repository name',w.document.querySelector('select').textContent.includes('owner/private-repo'));
 change(w.document.querySelector('select'),'owner/private-repo');await wait();click('Connect Repository');await wait();await wait();
 check('GitHub links repository without a browser token',links[1][0]==='github'&&links[1][1].repository==='owner/private-repo'&&!JSON.stringify(links[1]).includes('access_token'));
 click('GitHub');await wait();await wait();click('Disconnect');await wait();await wait();
 check('disconnect returns to launcher without deleting external data',w.document.querySelector('.oauth-dialog.light')&&requests.some(r=>r.a==='disconnect'));
 ctx={...ctx,signedIn:false,epoch:2};subscribers.forEach(cb=>cb());await wait();
 check('account changes close OAuth modal and clear visible session state',!w.document.querySelector('.oauth-dialog'));
 console.log(`OAUTH UI PASSED: ${count} checks`);
}finally{dom.window.close();}
