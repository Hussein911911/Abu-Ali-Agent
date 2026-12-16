import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://studio.test',pretendToBeVisual:true});
for(const k of ['window','document','localStorage','location','navigator','CustomEvent','Event','HTMLElement','requestAnimationFrame','cancelAnimationFrame','getComputedStyle'])Object.defineProperty(globalThis,k,{configurable:true,value:dom.window[k]});
const s=await import('../public/js/store.js');const {saveProfile,setBinding}=await import('../public/js/connectors.js');const {mountClosedLoop}=await import('../public/js/closed-loop.js');
s.setSession({user:{id:'workflow-owner'},access_token:'fixture-jwt',expires_at:Date.now()+3600000});
const chat=s.createConversation();const profile=saveProfile({type:'github',name:'Repo',config:{oauth:true,authMode:'oauth',repo:'o/r'}}).profile;
let count=0;const check=(label,ok)=>{assert.ok(ok,label);count++;console.log(' ✓ '+label);};
const tick=()=>new Promise(r=>setTimeout(r,10));const host=document.querySelector('main');
let calls=[],writes=[],approval=true,status='success',draft='',waits=0,mismatch=false,ui,confirmations=0;
function mount(){calls=[];writes=[];waits=0;confirmations=0;ui=mountClosedLoop(host,{conversationId:()=>chat.id,project:()=>({html:'<h1>change</h1>'}),confirm:async()=>{confirmations++;return approval;},draft:text=>{draft=text;},pause:async()=>{waits++;},api:async(provider,action,body,query)=>{calls.push({provider,action,body,query});if(action==='status')return {connected:true,selected:{kind:'pages',name:'pages',revision:'v1'}};if(provider==='github')return body.path.endsWith('/pulls/7')?{head:{sha:'a'.repeat(40)}}:{default_branch:'main'};if(mismatch)throw Object.assign(new Error(),{code:'WORKFLOW_SOURCE_MISMATCH'});return {data:query.commit==='0'.repeat(40)?[]:[{status,commit:'b'.repeat(40)}]};},write:async options=>{const approved=await options.confirm({description:'Safe summary'});if(!approved)return {ok:false,cancelled:true};writes.push(options.action);return {ok:true,data:options.action==='push'?{number:7,url:'https://github.com/o/r/pull/7'}:options.action==='trigger_deployment'?{id:'11111111-1111-4111-8111-111111111111'}:{commit:'b'.repeat(40)}};}});}
async function click(text){const button=[...host.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(button,text);button.click();await tick();}
try{
 mount();check('opening card never reads or writes',calls.length===0&&writes.length===0);await click('فحص وتجهيز PR');check('inspect reads precede gated PR creation',calls[0].provider==='github'&&writes.join()==='push'&&confirmations===1);check('PR completion never merges automatically',host.textContent.includes('PR #7')&&writes.length===1);await click('مراجعة وتأكيد الدمج والنشر');check('merge has separate confirmation and monitoring correlates exact commit',confirmations===2&&writes.join()==='push,merge_pull_request'&&calls.some(c=>c.query?.commit==='b'.repeat(40))&&host.textContent.includes('النشر جاهز'));
 ui.cleanup();approval=false;mount();await click('فحص وتجهيز PR');check('declined confirmation executes no writes',writes.length===0);ui.cleanup();approval=true;
 status='failure';mount();await click('فحص وتجهيز PR');await click('مراجعة وتأكيد الدمج والنشر');check('build failure offers recovery without deploy or retry',host.textContent.includes('فشل أو أُلغي')&&writes.length===2);await click('جهّز طلب تشخيص وإصلاح');check('recovery only drafts a scoped prompt',draft.includes('PR #7')&&draft.includes('o/r')&&writes.length===2);ui.cleanup();
 status='active';mount();await click('فحص وتجهيز PR');await click('مراجعة وتأكيد الدمج والنشر');check('polling bounded and timeout is not reported as build failure',waits===30&&host.textContent.includes('لا يعني فشل'));ui.cleanup();
 mismatch=true;mount();await click('فحص وتجهيز PR');check('source mismatch blocks PR and merge writes',writes.length===0&&host.textContent.includes('لا يطابق'));ui.cleanup();mismatch=false;
 mount();setBinding(chat.id,profile.id,false);await click('فحص وتجهيز PR');check('explicit chat connector opt-out respected',calls.length===0&&writes.length===0);ui.cleanup();setBinding(chat.id,profile.id,true);
 const cf=saveProfile({type:'cloudflare',name:'Pages',config:{serverSide:true,kind:'pages',project:'pages'}}).profile;setBinding(chat.id,cf.id,true);
 mount();await click('نشر Pages الحالي فقط');check('direct Pages deploy uses a distinct confirmation gate',confirmations===1&&writes.join()==='trigger_deployment');ui.cleanup();
 mount();await click('فحص وتجهيز PR');s.createWorkspace('Other');await click('مراجعة وتأكيد الدمج والنشر');check('workspace switch prevents old workflow merge',writes.join()==='push');ui.cleanup();s.switchWorkspace('primary');
 check('workflow never persists approval IDs, traces or tokens',!JSON.stringify(localStorage).includes('approvalId')&&!host.textContent.includes('fixture-jwt'));
 console.log(`CLOSED LOOP PASSED: ${count} checks`);
}finally{ui?.cleanup();dom.window.close();}
