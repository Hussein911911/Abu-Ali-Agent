import {state,sessionEpoch,activeWorkspaceId,on} from './store.js';
import {esc} from './util.js';

// Presentation only: callers must finish persistence/readback before invoking.
// No messages, credentials or authorization are created by this ephemeral UI.
export function bindingFeedback({body,close,target,workspace,source,valid=()=>true}){
 const epoch=sessionEpoch,workspaceId=activeWorkspaceId(),chatId=state.ui.conversationId;
 let timer,done=false;
 const scoped=()=>valid()&&epoch===sessionEpoch&&workspaceId===activeWorkspaceId()&&chatId===state.ui.conversationId;
 const panel=document.createElement('section');panel.className='binding-success';panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
 panel.innerHTML=`<span class="binding-check" aria-hidden="true">✓</span><h3 tabindex="-1">أبو علي: تم الربط ✓</h3><p dir="auto">${esc(target)}</p><p dir="auto">مساحة العمل · ${esc(workspace)}</p><small dir="auto">${esc(source)}</small><p class="binding-countdown">نرجع للدردشة بعد لحظة…</p><div class="binding-success-actions"><button class="oauth-primary binding-return">العودة للدردشة الآن</button><button class="oauth-text binding-stay">البقاء هنا</button></div>`;
 const finish=()=>{if(done||!scoped())return;done=true;clearTimeout(timer);close();
  const messages=document.querySelector('.messages');if(!messages)return;
  document.querySelector('.binding-chat-note')?.remove();
  const note=document.createElement('div');note.className='binding-chat-note';note.setAttribute('role','status');
  const text=document.createElement('span');text.dir='auto';text.textContent=`أبو علي: ${target} ✓ · ${workspace} · ${source} · ${chatId?'مرتبط بهذه المساحة والمحادثة':'مرتبط بهذه المساحة؛ ترثه المحادثة الجديدة'} — جاهز لأوامرك`;
  const dismiss=document.createElement('button');dismiss.textContent='×';dismiss.setAttribute('aria-label','إخفاء تأكيد الربط');note.append(text,dismiss);messages.before(note);
  let cleanup=[];const remove=()=>{note.remove();cleanup.forEach(fn=>fn());cleanup=[];clearTimeout(expiry);};
  dismiss.onclick=remove;const expiry=setTimeout(remove,12000);
  cleanup=[on('workspace',remove),on('session',remove),on('ui',()=>{if(state.ui.conversationId!==chatId)remove();})];
 };
 body.classList.add('binding-completing');
 const previous=[...body.children].map(node=>[node,node.hidden]);previous.forEach(([node])=>node.hidden=true);
 const cancel=()=>{clearTimeout(timer);panel.remove();body.classList.remove('binding-completing');previous.forEach(([node,hidden])=>node.hidden=hidden);};
 panel.querySelector('.binding-return').onclick=finish;
 panel.querySelector('.binding-stay').onclick=cancel;
 body.prepend(panel);panel.querySelector('h3').focus();
 timer=setTimeout(finish,1200);
 return cancel;
}
