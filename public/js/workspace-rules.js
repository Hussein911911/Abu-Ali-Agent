import {saveWorkspaceRules} from './workspace-rules-context.js';
import {state,sessionEpoch,activeWorkspaceId,workspaceList,on,meta} from './store.js';
import {modal} from './ui.js';
import {esc} from './util.js';
import {syncNow} from './sync.js';
import {safeWorkspaceRules,WORKSPACE_RULES_LIMIT,WORKSPACE_RULE_PRESETS} from './workspace-rules-data.js';

export function openWorkspaceRules(){
 const epoch=sessionEpoch,workspaceId=activeWorkspaceId(),trigger=document.activeElement;
 const workspace=workspaceList().find(w=>w.id===workspaceId);
 const body=document.createElement('div');body.className='workspace-rules-editor';
 body.innerHTML=`<p dir="auto">مساحة العمل · ${esc(workspace?.name||'المساحة الرئيسية')}</p><p class="rules-guide">تُطبّق على محادثات هذه المساحة فقط. اكتب تفضيلات المشروع، وليس مفاتيح أو كلمات مرور.</p><label for="workspace-rules-text">قواعد المشروع / Workspace Rules</label><textarea id="workspace-rules-text" class="inp rules-text" dir="auto" maxlength="${WORKSPACE_RULES_LIMIT}" rows="7" placeholder="مثال: واجهة موبايل أولاً، حافظ على الميزات، وجاوب باختصار."></textarea><div class="rules-copy"></div><div class="rules-counter" aria-live="polite"></div><div class="rules-presets" role="group" aria-label="Starter rules"></div><p class="rules-feedback" role="status" aria-live="polite"></p><div class="rules-actions"><button class="btn btn-gold rules-save">حفظ القواعد</button><button class="btn rules-clear">مسح وحفظ</button><button class="btn rules-close">تم</button></div>`;
 let closed=false,pendingValue=null,offs=[];
 const m=modal({title:'قواعد المشروع',body,onClose:()=>{closed=true;body.querySelector('textarea').value='';offs.forEach(fn=>fn());if(trigger?.isConnected)trigger.focus();}});
 const valid=()=>!closed&&epoch===sessionEpoch&&workspaceId===activeWorkspaceId();
 const input=body.querySelector('textarea'),feedback=body.querySelector('.rules-feedback');
 input.value=safeWorkspaceRules(workspace?.rules||'');
 const sources=workspaceList().filter(w=>w.id!==workspaceId&&safeWorkspaceRules(w.rules||''));
 if(sources.length){const host=body.querySelector('.rules-copy'),label=document.createElement('label'),select=document.createElement('select'),button=document.createElement('button');label.textContent='نسخ قواعد من مساحة أخرى (بدون ربط أو أسرار)';select.className='inp';select.setAttribute('aria-label','نسخ قواعد من مساحة أخرى');for(const w of sources){const option=document.createElement('option');option.value=w.id;option.textContent=w.name;select.append(option);}button.className='btn btn-sm';button.textContent='نسخ إلى المسودة';button.onclick=()=>{if(!valid())return;input.value=safeWorkspaceRules(state.settings.workspaces?.[select.value]?.rules||'');input.oninput();};label.append(select);host.append(label,button);}
 const count=()=>body.querySelector('.rules-counter').textContent=`${input.value.length} / ${WORKSPACE_RULES_LIMIT}`;
 input.oninput=()=>{count();feedback.textContent='أبو علي: مسودة — اضغط حفظ لتطبيقها.';};count();
 const savedStatus=()=>{feedback.textContent=state.session?(meta.settingsDirty?'أبو علي: محفوظة على هذا الجهاز؛ بانتظار المزامنة.':'أبو علي: القواعد محفوظة.'): 'أبو علي: الحفظ محلي. سجّل دخولك لمزامنة القواعد إلى حسابك.';};savedStatus();
 WORKSPACE_RULE_PRESETS.forEach(p=>{const button=document.createElement('button');button.className='btn btn-sm';button.textContent=p.label;button.onclick=()=>{if(input.value.includes(p.text))return;const next=[input.value.trim(),p.text].filter(Boolean).join('\n');if(next.length>WORKSPACE_RULES_LIMIT){feedback.textContent='أبو علي: وصلت للحد الأقصى؛ اختصر النص أولاً.';return;}input.value=next;input.oninput();};body.querySelector('.rules-presets').append(button);});
 const persist=()=>{if(!valid())return;try{input.value=saveWorkspaceRules(input.value,workspaceId);pendingValue=input.value;count();savedStatus();void syncNow('workspace-rules');}catch(e){feedback.textContent='أبو علي: '+e.message;}};
 body.querySelector('.rules-save').onclick=persist;
 body.querySelector('.rules-clear').onclick=()=>{input.value='';persist();};
 body.querySelector('.rules-close').onclick=()=>m.close();
 offs=[on('workspace',()=>m.close()),on('session',()=>m.close()),on('sync',event=>{if(!valid()||pendingValue===null)return;if(event.status==='synced'&&!meta.settingsDirty&&safeWorkspaceRules(state.settings.workspaces?.[workspaceId]?.rules||'')===pendingValue)feedback.textContent='أبو علي: تم حفظ ومزامنة القواعد ✓';else if(event.status==='synced')feedback.textContent='أبو علي: محفوظة محلياً؛ بانتظار إكمال المزامنة.';else if(event.status==='error')feedback.textContent='أبو علي: محفوظة محلياً؛ تعذّرت المزامنة. اضغط حفظ لإعادة المحاولة.';else if(event.status==='syncing')feedback.textContent='أبو علي: محفوظة محلياً؛ جاري المزامنة…';})];
 requestAnimationFrame(()=>{if(valid())input.focus();});return m;
}
