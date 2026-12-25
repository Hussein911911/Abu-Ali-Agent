import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {PNG_BASE64} from './fixtures/image-data.mjs';
const scenario=process.argv[2];
if(!scenario){
  for(const name of ['chat','builder','images','settings','signed-out']){
    const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),name],{encoding:'utf8',timeout:20000});
    process.stdout.write(run.stdout||'');process.stderr.write(run.stderr||'');assert.equal(run.status,0,name+' startup');
  }
  console.log('FRESH START PASSED: 5 isolated boot scenarios');
}else{
  const dom=new JSDOM(fs.readFileSync('public/index.html','utf8'),{url:'https://studio.test/',pretendToBeVisual:true});
  for(const key of ['window','document','localStorage','location','history','navigator','CustomEvent','Event','HTMLElement','DOMParser','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  globalThis.matchMedia=window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  const store=await import('../public/js/store.js');
  const settings=store.defaultSettings();settings.provider='gemini';settings.model='gemini-2.5-flash';
  const stamp=new Date().toISOString();
  const rows={settings,ui:{tab:scenario==='signed-out'?'builder':scenario,conversationId:'saved-chat',projectId:'saved-project',stagePane:'code'},conversations:[{id:'saved-chat',title:'Saved history',mode:'chat',provider:'gemini',model:'gemini-2.5-flash',created_at:stamp,updated_at:stamp}],messages:[{id:'saved-message',conversation_id:'saved-chat',role:'assistant',content:'Preserved history message',created_at:stamp}],projects:[{id:'saved-project',name:'Saved website',html:'<!doctype html><html><body>Keep this site</body></html>',files:{},created_at:stamp,updated_at:stamp}],images:[]};
  const session={user:{id:'fresh-test',email:'fixture@example.test'},access_token:'fixture-jwt',expires_at:Date.now()+3600000};
  if(scenario!=='signed-out')localStorage.setItem('abu-ali-studio:session',JSON.stringify(session));
  const partition=scenario==='signed-out'?'abu-ali-studio:v1':'abu-ali-studio:v1:user:fresh-test';
  localStorage.setItem(partition,JSON.stringify(rows));
  let writes=[], visionSystem='';
  globalThis.fetch=async(url,options={})=>{
    const target=String(url);
    if((options.method||'GET')!=='GET')writes.push(target);
    if(target.startsWith('/api/ai/gemini/')){visionSystem=JSON.parse(options.body).systemInstruction.parts[0].text;return Response.json({candidates:[{content:{parts:[{text:'A fixture rose.'}]}}]});}
    if(target==='/api/config')return Response.json({publicMode:true,supabaseUrl:'https://auth.test',supabaseKey:'sb_publishable_fixture'});
    if(target==='/api/providers/status')return Response.json({gemini:true,groq:true,openrouter:true});
    if(target.startsWith('https://auth.test/rest/v1/settings'))return Response.json([{key:'app',value:settings,updated_at:stamp}]);
    if(target.startsWith('https://auth.test/rest/v1/'))return Response.json([]);
    throw new Error('Unexpected startup request '+target);
  };
  try{
    await import('../public/js/app.js');
    await new Promise(resolve=>setTimeout(resolve,100));
    const {RESPONSE_STYLE}=await import('../public/js/response-style.js');
    const {CHAT_SYSTEM,BUILD_SYSTEM}=await import('../public/js/ai.js');
    assert.ok(CHAT_SYSTEM.includes(RESPONSE_STYLE)&&BUILD_SYSTEM.includes(RESPONSE_STYLE));
    assert.ok(RESPONSE_STYLE.includes('Match the user\'s language')&&RESPONSE_STYLE.includes('at most one or two'));
    assert.ok(RESPONSE_STYLE.includes('specific next step')&&RESPONSE_STYLE.includes('never claim a deployment'));
    assert.ok(RESPONSE_STYLE.includes('exact-format outputs')&&BUILD_SYSTEM.includes('1–3 short sentences'));
    assert.ok(writes.every(url=>url.startsWith('https://auth.test/rest/v1/settings')),'startup may sync only owner workspace metadata, never create projects/chats or dispatch writes');
    if(scenario==='signed-out'){
      assert.equal(document.querySelector('#view').dataset.view,'chat','signed-out users start in chat; account entry lives in sidebar');
      assert.equal(store.state.session,null);
      assert.ok(!document.querySelector('.msg'));
      assert.equal(JSON.parse(localStorage.getItem(partition)).projects[0].id,'saved-project','guest cache not deleted');
    }else{
      assert.equal(document.querySelector('#view').dataset.view,'chat');
      assert.equal(store.state.ui.conversationId,null);
      assert.equal(store.state.ui.projectId,null,'new chat never inherits prior project selection');
      assert.ok(document.querySelector('.chat-empty'));
      assert.ok(!document.querySelector('.conv-sidebar.open'));
      assert.deepEqual(store.state.conversations,rows.conversations,'history unchanged, no empty row created');
      assert.deepEqual(store.state.messages,rows.messages);
      assert.equal(store.state.projects[0].html,rows.projects[0].html);
      assert.equal(store.state.settings.provider,'gemini','saved model preference retained');
      window.AbuAliOAuth.openChat('saved-chat');
      assert.ok(document.querySelector('.msg').textContent.includes('Preserved history message'),'history remains accessible');
      window.AbuAliOAuth.newChat();
      assert.equal(store.state.ui.conversationId,null);assert.ok(document.querySelector('.chat-empty'));
      assert.equal(store.state.conversations.length,1);
      if(scenario==='chat'){
        const {visionToUiTool}=await import('../public/js/tools.js');
        const imageDataUrl='data:image/png;base64,'+PNG_BASE64;
        const general=await visionToUiTool({imageDataUrl,general:true,request:'Describe the image.',provider:'gemini',model:'gemini-2.5-flash'});
        assert.ok(general.ok&&visionSystem.includes(RESPONSE_STYLE),'user-facing vision receives shared style');
        await visionToUiTool({imageDataUrl,general:false,provider:'gemini',model:'gemini-2.5-flash'});
        assert.ok(!visionSystem.includes(RESPONSE_STYLE)&&visionSystem.includes('build-ready brief'),'technical vision contract stays untouched');
      }
      window.studio.flushSave();
      const saved=JSON.parse(localStorage.getItem(partition));
      assert.equal(saved.ui.conversationId,null);assert.equal(saved.messages[0].content,rows.messages[0].content);
    }
    console.log(`  ✓ ${scenario}: clean boot/sign-in gate, preserved history/configuration, style contracts, metadata-only startup sync`);
    dom.window.close();process.exit(0);
  }catch(error){console.error(error);dom.window.close();process.exit(1);}
}
