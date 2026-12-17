import { state, setUI, workspaceRows,openChatWorkspace,switchWorkspace } from './store.js';
import { createLinkedChat, getHandoff, refreshHandoff, linkedProject } from './handoff.js';
import { modal, toast } from './ui.js';
import { esc } from './util.js';

export function openHandoff({ conversationId, projectId, onFix, onInspect }) {
  const link = getHandoff(conversationId);
  const body = document.createElement('div');
  body.dir = 'rtl';
  body.innerHTML = `<p>محادثة جديدة بسياق موروث وكونكترات مستقلة — لا ننسخ أي صلاحيات أو مفاتيح.</p>
    <label>ربط بمشروع/محادثة سابقة</label><select class="handoff-source" style="width:100%;padding:12px">
    <optgroup label="المشاريع">${workspaceRows('projects').map(p => `<option value="p:${esc(p.id)}">${esc(p.name)}</option>`).join('')}</optgroup>
    <optgroup label="المحادثات">${workspaceRows('conversations').map(c => `<option value="c:${esc(c.id)}">${esc(c.title)}</option>`).join('')}</optgroup></select>
    ${link ? `<p>السياق مرتبط · آخر تحديث: ${esc(link.refreshedAt)}</p><pre style="white-space:pre-wrap;max-height:240px;overflow:auto">${esc(link.summary)}</pre>` : ''}`;
  const select = body.querySelector('select');
  if (projectId) select.value = `p:${projectId}`;
  else if (conversationId) select.value = `c:${conversationId}`;
  modal({ title: 'ربط بمشروع/محادثة سابقة', body, actions: [
    { label: 'بدء محادثة مرتبطة', kind: 'gold', onClick: () => {
      const value = select.value;
      if (!value) return;
      const chat = createLinkedChat(value.startsWith('p:') ? { parentProjectId: value.slice(2),dedicated:true } : { linkedChatId: value.slice(2),dedicated:true });
      openChatWorkspace(chat.id);
    } },
    ...(link ? [
      { label: 'تحديث السياق / Sync Summary', onClick: () => { refreshHandoff(conversationId); toast('تم تحديث سياق المشروع ✓'); } },
      { label: 'فحص السياق والكود', onClick: () => onInspect?.() },
      ...(linkedProject(conversationId) ? [{ label: 'تعديل المشروع المرتبط', onClick: () => onFix?.() },
        { label: 'فتح المشروع والمعاينة', onClick: () => { const p=linkedProject(conversationId);switchWorkspace(p.workspace_id||'primary');setUI({projectId:p.id,tab:'builder'}); window.dispatchEvent(new CustomEvent('studio:navigate', { detail: 'builder' })); } }] : []),
    ] : []),
  ] });
}
