import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountConnectionCards} from '../public/js/connection-cards.js';
const dom=new JSDOM('<main></main>');globalThis.window=dom.window;globalThis.CustomEvent=dom.window.CustomEvent;
const root=window.document.querySelector('main');let connected=true,unlinked='',requestCount=0,navigate='';
globalThis.confirm=()=>true;
window.addEventListener('studio:oauth',e=>navigate=e.detail.provider);
window.AbuAliOAuth={context:()=>({signedIn:true}),subscribe:()=>()=>{},request:async(p,a)=>{requestCount++;if(a==='disconnect'){connected=false;return{};}return {connected,selected:connected?{name:'Safe <project>',selected_org_id:'org-id',selected_project_ref:'project-ref',repository:'owner/repo'}:null};},unlink:p=>unlinked=p};
const wait=()=>new Promise(r=>setTimeout(r,10));let count=0;function check(name,value){assert.ok(value,name);count++;console.log('  ✓ '+name);}
const cleanup=mountConnectionCards(root);await wait();
check('both provider status cards render',root.querySelectorAll('article').length===2);
check('resource metadata is escaped',root.textContent.includes('Safe <project>')&&!root.querySelector('project'));
check('organization and project badges visible',root.textContent.includes('org-id')&&root.textContent.includes('project-ref'));
root.querySelector('[data-connect]').click();check('Switch delegates to native OAuth popup',navigate==='supabase');
await root.querySelector('[data-disconnect]').onclick();await wait();check('Disconnect clears native session and unlinks profiles',unlinked==='supabase'&&!root.querySelector('[data-disconnect]'));
cleanup();const before=requestCount;window.dispatchEvent(new CustomEvent('studio:connector-updated'));await wait();check('unmounted cards remove update listeners',requestCount===before);
console.log(`CONNECTION CARDS PASSED: ${count} checks`);dom.window.close();
