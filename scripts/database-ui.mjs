import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://studio.test',pretendToBeVisual:true});for(const k of ['window','document','localStorage','location','navigator','CustomEvent','Event','HTMLElement','requestAnimationFrame','cancelAnimationFrame','getComputedStyle'])Object.defineProperty(globalThis,k,{configurable:true,value:dom.window[k]});
const s=await import('../public/js/store.js'),{saveProfile}=await import('../public/js/connectors.js'),{mountDatabaseSetup,DATABASE_PLAN_FILE}=await import('../public/js/database-ui.js');
s.setSession({user:{id:'db-ui'},access_token:'fixture',expires_at:Date.now()+3600000});const chat=s.createConversation(),project=s.createProject('DB site','<h1>Site</h1>');s.patchRow('conversations',chat.id,{project_id:project.id});let n=0,calls=0,confirmed=false,approved=false;const root=document.querySelector('main'),check=(label,value)=>{assert.ok(value,label);n++;console.log(' ✓ '+label);},tick=()=>new Promise(r=>setTimeout(r,5));
const cleanup=mountDatabaseSetup(root,{conversation:()=>chat.id,project:()=>s.getRow('projects',project.id),save:value=>s.patchRow('projects',project.id,{files:{[DATABASE_PLAN_FILE]:value}}),confirm:async()=>{confirmed=true;return approved;},write:async options=>{calls++;options.guard();const answer=await options.confirm({description:'Generated SQL'});options.guard();return {ok:answer};}});
const click=async label=>{const b=[...root.querySelectorAll('button')].find(b=>b.textContent===label);assert.ok(b,label);b.click();await tick();};
try{
 check('opening database screen has no remote effects or auto-approved defaults',calls===0&&!root.querySelector('textarea').value);
 await click('مثال توضيحي محلي');check('example is explicitly marked and only local',calls===0&&root.textContent.includes('مثال فقط')&&!s.getRow('projects',project.id).files?.[DATABASE_PLAN_FILE]);
 await click('مراجعة وتأكيد إنشاء الجداول');check('unsaved plan cannot reach remote write',calls===0&&root.textContent.includes('احفظ'));
 await click('حفظ مخطط المشروع محلياً');check('schema saved in project only',calls===0&&s.getRow('projects',project.id).files[DATABASE_PLAN_FILE].includes('app_notes'));
 await click('مراجعة وتأكيد إنشاء الجداول');check('missing OAuth never dispatches',calls===0&&root.textContent.includes('OAuth'));
 saveProfile({legacyConsent:true,type:'supabase',name:'DB',config:{oauth:true,projectRef:'abcdefgh',orgId:'org',url:'https://abcdefgh.supabase.co'},secrets:{anonKey:'sb_publishable_fixture'},bindTo:chat.id});
 await click('مراجعة وتأكيد إنشاء الجداول');check('declined confirmation does not claim created database',calls===1&&confirmed&&root.textContent.includes('أُلغي التأكيد'));
 approved=true;await click('مراجعة وتأكيد إنشاء الجداول');check('success states boundary between created tables and frontend integration',calls===2&&root.textContent.includes('مو إثبات ربط الواجهة'));
 root.querySelector('textarea').value='{"tables":[],"sql":"DROP TABLE users"}';await click('حفظ مخطط المشروع محلياً');check('invalid schema cannot replace saved plan',s.getRow('projects',project.id).files[DATABASE_PLAN_FILE].includes('app_notes'));
 s.createWorkspace('Other');check('workspace switch clears schema UI and aborts stale action',!root.textContent);console.log(`DATABASE UI PASSED: ${n} checks`);
}finally{cleanup();dom.window.close();}
