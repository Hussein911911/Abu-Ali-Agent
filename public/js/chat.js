/**
 * Chat view + reusable chat panel engine.
 * The same panel powers the Chat tab and the Builder's prompt side.
 * In build mode it streams HTML into the live preview via onCode().
 */
import { state, on, setUI, createConversation, addMessage, patchRow, putRow, getRow,
  messagesFor, deleteConversation, sortedRows, createProject } from './store.js';
import { esc, fmtClock, timeAgo, copyText, extractHtml, throttle, b64ToText, debounce } from './util.js';
import { icon, LOGO_SVG } from './icons.js';
import { toast, confirmModal, popover, closePopovers } from './ui.js';
import { renderMarkdown } from './markdown.js';
import { PROVIDERS, modelsFor, fetchModels, streamChat, CHAT_SYSTEM, BUILD_SYSTEM } from './ai.js';

/* ================= model picker ================= */

export function openModelPicker(anchor, current, onPick) {
  const wrap = document.createElement('div');
  wrap.className = 'model-picker';
  let provider = current.provider;

  const render = () => {
    const models = modelsFor(provider);
    wrap.innerHTML = `
      <div class="mp-tabs">
        ${Object.entries(PROVIDERS).map(([id, p]) =>
          `<button class="mp-tab ${id === provider ? 'active' : ''}" data-p="${id}">${p.label}</button>`).join('')}
      </div>
      <div class="mp-list">
        ${models.map((m) => `<button class="mp-item ${m.id === current.model && provider === current.provider ? 'active' : ''}" data-m="${esc(m.id)}">
          <span class="mp-item-label">${esc(m.label)}</span>
          ${m.id === current.model && provider === current.provider ? icon('check') : ''}
        </button>`).join('')}
      </div>
      <div class="mp-custom">
        <input class="inp mp-custom-input" placeholder="Custom model ID…" />
        <button class="btn btn-blue btn-sm mp-refresh" title="Fetch live model list from provider">${icon('refresh')}</button>
      </div>
      <div class="mp-hint">${esc(PROVIDERS[provider].tagline)} · <a href="${PROVIDERS[provider].keyUrl}" target="_blank" rel="noopener">Get API key ↗</a></div>`;

    wrap.querySelectorAll('.mp-tab').forEach((b) => b.addEventListener('click', () => { provider = b.dataset.p; render(); }));
    wrap.querySelectorAll('.mp-item').forEach((b) => b.addEventListener('click', () => {
      onPick({ provider, model: b.dataset.m });
      closePopovers();
    }));
    const input = wrap.querySelector('.mp-custom-input');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && input.value.trim()) {
        onPick({ provider, model: input.value.trim() });
        closePopovers();
      }
    });
    wrap.querySelector('.mp-refresh').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const ids = await fetchModels(provider);
        toast(`${PROVIDERS[provider].label}: ${ids.length} models loaded`, 'success');
        render();
      } catch (err) {
        toast(err.message, 'error');
      } finally { btn.disabled = false; }
    });
  };
  render();
  popover(anchor, wrap, { width: 360 });
}

/* ================= chat panel ================= */

const SUGGESTIONS = [
  'Explain how the internet works, simply',
  'Write a professional email asking for a meeting',
  'Plan a productive week for me',
  'اكتب لي قصة قصيرة عن بغداد',
];

/**
 * Mount a chat panel.
 * opts: { mode:'chat'|'build', projectId, compact, getCurrentHtml, onCode, onUseHtml, onConversationChange }
 * Returns { cleanup, send, focus, getConversation }
 */
export function renderChatPanel(root, opts = {}) {
  const mode = opts.mode || 'chat';
  const compact = !!opts.compact;
  let conv = resolveConversation();
  let controller = null;
  let streaming = false;
  let destroyed = false;
  const offs = [];

  function resolveConversation() {
    if (mode === 'build') {
      let c = state.conversations.find((x) => x.mode === 'build' && x.project_id === opts.projectId);
      if (!c) c = createConversation({ mode: 'build', projectId: opts.projectId, title: 'Builder' });
      return c;
    }
    if (state.ui.conversationId) {
      const c = getRow('conversations', state.ui.conversationId);
      if (c && c.mode === 'chat') return c;
    }
    const latest = sortedRows('conversations').find((c) => c.mode === 'chat');
    return latest || null;
  }

  root.innerHTML = `
    <div class="chat-panel ${compact ? 'compact' : ''}">
      <div class="chat-head">
        ${compact ? '' : `<button class="icon-btn conv-menu-btn" title="Conversations">${icon('menu')}</button>`}
        <div class="chat-title" dir="auto">${esc(conv?.title || (mode === 'build' ? 'Build with AI' : 'New chat'))}</div>
        <button class="model-pill" title="Switch model">${icon('bolt')}<span class="model-pill-text"></span>${icon('chevronDown')}</button>
      </div>
      <div class="messages" aria-live="polite"></div>
      <div class="composer">
        <div class="composer-box">
          <textarea class="composer-input" rows="1" dir="auto"
            placeholder="${mode === 'build' ? 'Describe the website or the change you want…' : 'Message Abu Ali…'}"></textarea>
          <button class="send-btn" title="Send">${icon('send')}</button>
        </div>
        <div class="composer-hint">${mode === 'build' ? 'AI writes a full index.html → live preview updates instantly' : 'Enter to send · Shift+Enter for a new line'}</div>
      </div>
    </div>`;

  const messagesEl = root.querySelector('.messages');
  const input = root.querySelector('.composer-input');
  const sendBtn = root.querySelector('.send-btn');
  const titleEl = root.querySelector('.chat-title');
  const modelPill = root.querySelector('.model-pill');
  const modelText = root.querySelector('.model-pill-text');

  function currentProviderModel() {
    return {
      provider: conv?.provider || state.settings.provider,
      model: conv?.model || state.settings.model,
    };
  }

  function updateModelPill() {
    const { provider, model } = currentProviderModel();
    modelText.textContent = `${PROVIDERS[provider]?.label || provider} · ${model}`;
  }
  updateModelPill();

  modelPill.addEventListener('click', () => {
    openModelPicker(modelPill, currentProviderModel(), ({ provider, model }) => {
      if (conv) patchRow('conversations', conv.id, { provider, model });
      else {
        conv = createConversation({ mode, projectId: opts.projectId || null, provider, model });
        opts.onConversationChange?.(conv);
      }
      updateModelPill();
      toast(`Model: ${PROVIDERS[provider].label} · ${model}`, 'info', 2200);
    });
  });

  /* ---------- rendering ---------- */

  function nearBottom() {
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 140;
  }
  function scrollBottom(force = false) {
    if (force || nearBottom()) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function messageHtml(m) {
    const body = m.role === 'assistant'
      ? (m.content ? renderMarkdown(m.content) : `<span class="typing-dots"><i></i><i></i><i></i></span>`)
      : esc(m.content).replace(/\n/g, '<br>');
    return `
      <div class="msg msg-${m.role}" data-id="${m.id}">
        <div class="msg-avatar">${m.role === 'user' ? 'You' : icon('spark')}</div>
        <div class="msg-body">
          <div class="msg-content" dir="auto">${body}</div>
          <div class="msg-meta">
            <span class="msg-time">${fmtClock(m.created_at)}</span>
            ${m.content ? `<button class="mini-btn msg-copy" type="button">${icon('copy')} Copy</button>` : ''}
          </div>
        </div>
      </div>`;
  }

  function renderEmpty() {
    const hasKey = Object.values(state.settings.keys || {}).some(Boolean);
    if (mode === 'build') {
      messagesEl.innerHTML = `
        <div class="chat-empty">
          <div class="chat-empty-icon">${icon('wand')}</div>
          <h3>Describe it. I'll build it.</h3>
          <p>A landing page, a portfolio, a dashboard, a game — describe your idea and watch the live preview come alive. Then iterate: “make the hero bigger”, “add a contact form”…</p>
          ${hasKey ? '' : `<button class="btn btn-gold setup-keys-btn">${icon('key')} Add a free AI key to start</button>`}
        </div>`;
    } else {
      messagesEl.innerHTML = `
        <div class="chat-empty">
          <div class="chat-empty-logo">${LOGO_SVG}</div>
          <h3>Ahlan! I'm Abu Ali.</h3>
          <p>Your private AI assistant — ask anything, in Arabic or English.</p>
          ${hasKey ? '' : `<button class="btn btn-gold setup-keys-btn">${icon('key')} Add a free AI key to start</button>`}
          <div class="suggestions">
            ${SUGGESTIONS.map((s) => `<button class="suggestion" dir="auto">${esc(s)}</button>`).join('')}
          </div>
        </div>`;
    }
    messagesEl.querySelectorAll('.suggestion').forEach((b) =>
      b.addEventListener('click', () => send(b.textContent)));
    messagesEl.querySelector('.setup-keys-btn')?.addEventListener('click', () => {
      setUI({ tab: 'settings' });
      window.dispatchEvent(new CustomEvent('studio:navigate', { detail: 'settings' }));
    });
  }

  function renderMessages() {
    if (!conv) { renderEmpty(); return; }
    const msgs = messagesFor(conv.id);
    if (!msgs.length) { renderEmpty(); return; }
    messagesEl.innerHTML = msgs.map(messageHtml).join('');
    scrollBottom(true);
  }
  renderMessages();

  // Re-render on external changes (sync pulls, other panels) — never mid-stream.
  offs.push(on('messages', () => { if (!streaming && !destroyed) { conv = resolveConversation() || conv; renderMessages(); } }));
  offs.push(on('conversations', () => {
    if (destroyed) return;
    const fresh = conv && getRow('conversations', conv.id);
    if (conv && !fresh) { conv = resolveConversation(); renderMessages(); }
    else if (fresh) { conv = fresh; titleEl.textContent = conv.title; updateModelPill(); }
  }));

  /* ---------- message actions (delegated) ---------- */

  messagesEl.addEventListener('click', async (e) => {
    const copyCode = e.target.closest('.copy-code');
    if (copyCode) {
      const block = copyCode.closest('.md-codeblock');
      const ok = await copyText(b64ToText(block.dataset.code));
      toast(ok ? 'Code copied' : 'Copy failed', ok ? 'success' : 'error', 1800);
      return;
    }
    const useBtn = e.target.closest('.use-in-builder');
    if (useBtn) {
      const block = useBtn.closest('.md-codeblock');
      const html = b64ToText(block.dataset.code);
      if (mode === 'build') applyCode(html, false);
      else opts.onUseHtml?.(html);
      return;
    }
    const msgCopy = e.target.closest('.msg-copy');
    if (msgCopy) {
      const id = msgCopy.closest('.msg').dataset.id;
      const m = getRow('messages', id);
      if (m) {
        const ok = await copyText(m.content);
        toast(ok ? 'Message copied' : 'Copy failed', ok ? 'success' : 'error', 1800);
      }
    }
  });

  /* ---------- streaming ---------- */

  const streamPreview = throttle((text) => {
    if (mode !== 'build') return;
    const html = extractHtml(text);
    if (html) applyCode(html, true);
  }, 1000);

  function applyCode(html, streamingUpdate) {
    opts.onCode?.(html, { streaming: streamingUpdate });
  }

  function setStreamingUI(on_) {
    streaming = on_;
    sendBtn.innerHTML = on_ ? icon('stop') : icon('send');
    sendBtn.classList.toggle('stopping', on_);
    sendBtn.title = on_ ? 'Stop generating' : 'Send';
    input.disabled = false;
  }

  async function send(rawText) {
    const text = (rawText ?? input.value).trim();
    if (!text || streaming) return;
    if (!conv) {
      conv = createConversation({ mode, projectId: opts.projectId || null });
      opts.onConversationChange?.(conv);
    }
    if (conv.title === 'New chat') {
      patchRow('conversations', conv.id, { title: text.slice(0, 48) });
      titleEl.textContent = conv.title;
    }
    input.value = '';
    autosize();

    addMessage(conv.id, 'user', text);
    const assistant = addMessage(conv.id, 'assistant', '');
    renderMessages();
    scrollBottom(true);

    const { provider, model } = currentProviderModel();
    let history = messagesFor(conv.id)
      .filter((m) => m.id !== assistant.id && m.content && m.content.trim())
      .slice(-24)
      .map((m) => ({ role: m.role, content: m.content }));

    if (mode === 'build') {
      const currentHtml = opts.getCurrentHtml?.() || '';
      if (currentHtml.trim() && history.length) {
        const last = history[history.length - 1];
        if (last.role === 'user') {
          history = [...history.slice(0, -1), {
            role: 'user',
            content: `Current index.html:\n\`\`\`html\n${currentHtml}\n\`\`\`\n\nRequest: ${last.content}`,
          }];
        }
      }
    }

    controller = new AbortController();
    setStreamingUI(true);
    const bubble = messagesEl.querySelector(`.msg[data-id="${assistant.id}"] .msg-content`);
    let acc = '';
    const paintBubble = throttle(() => {
      if (bubble) { bubble.innerHTML = renderMarkdown(acc); scrollBottom(); }
    }, 120);
    const persistPartial = throttle(() => {
      const row = getRow('messages', assistant.id);
      if (row) { row.content = acc; putRow('messages', row, { silent: true }); }
    }, 3000);

    try {
      const full = await streamChat({
        provider, model,
        system: mode === 'build' ? BUILD_SYSTEM : CHAT_SYSTEM,
        messages: history,
        signal: controller.signal,
        onToken: (t) => { acc += t; paintBubble(); persistPartial(); streamPreview(acc); },
      });
      acc = full || acc;
      patchRow('messages', assistant.id, { content: acc });
      if (mode === 'build') {
        const html = extractHtml(acc);
        if (html) applyCode(html, false);
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        if (acc.trim()) patchRow('messages', assistant.id, { content: acc + '\n\n*(stopped)*' });
        else patchRow('messages', assistant.id, { content: '*(stopped)*' });
      } else {
        // Remove the empty placeholder and surface the error.
        const row = getRow('messages', assistant.id);
        if (row && !row.content) {
          state.messages = state.messages.filter((m) => m.id !== assistant.id);
        }
        toast(err.message, 'error', 6000);
        if (err.code === 'NO_KEY') {
          window.dispatchEvent(new CustomEvent('studio:navigate', { detail: 'settings' }));
        }
      }
    } finally {
      setStreamingUI(false);
      controller = null;
      patchRow('conversations', conv.id, {});
      renderMessages();
      scrollBottom();
    }
  }

  sendBtn.addEventListener('click', () => {
    if (streaming) controller?.abort();
    else send();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!streaming) send();
    }
  });
  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  }
  input.addEventListener('input', autosize);

  return {
    cleanup() {
      destroyed = true;
      controller?.abort();
      offs.forEach((off) => off());
    },
    send,
    focus() { input.focus(); },
    getConversation() { return conv; },
  };
}

/* ================= full chat view (sidebar + panel) ================= */

export function renderChatView(root) {
  root.innerHTML = `
    <div class="chat-layout">
      <aside class="conv-sidebar">
        <div class="conv-sidebar-head">
          <span>Conversations</span>
          <button class="btn btn-gold btn-sm new-chat-btn">${icon('plus')} New</button>
        </div>
        <div class="conv-list"></div>
      </aside>
      <div class="drawer-backdrop"></div>
      <div class="chat-main"></div>
    </div>`;

  const listEl = root.querySelector('.conv-list');
  const mainEl = root.querySelector('.chat-main');
  const sidebar = root.querySelector('.conv-sidebar');
  const backdrop = root.querySelector('.drawer-backdrop');
  const offs = [];
  let panel = null;

  function openDrawer(open) {
    sidebar.classList.toggle('open', open);
    backdrop.classList.toggle('show', open);
  }

  function renderList() {
    const convs = sortedRows('conversations').filter((c) => c.mode === 'chat');
    const activeId = panel?.getConversation()?.id;
    listEl.innerHTML = convs.length ? convs.map((c) => `
      <div class="conv-item ${c.id === activeId ? 'active' : ''}" data-id="${c.id}">
        <div class="conv-item-main">
          <div class="conv-item-title" dir="auto">${esc(c.title)}</div>
          <div class="conv-item-sub">${timeAgo(c.updated_at)} · ${esc(PROVIDERS[c.provider]?.label || c.provider || '')}</div>
        </div>
        <button class="icon-btn conv-del" title="Delete conversation">${icon('trash')}</button>
      </div>`).join('')
      : `<div class="conv-empty">No conversations yet.<br>Start chatting below ✨</div>`;

    listEl.querySelectorAll('.conv-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.conv-del')) return;
        setUI({ conversationId: item.dataset.id });
        mountPanel();
        renderList();
        openDrawer(false);
      });
    });
    listEl.querySelectorAll('.conv-del').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.closest('.conv-item').dataset.id;
        const c = getRow('conversations', id);
        if (await confirmModal(`Delete “${c?.title || 'this conversation'}” and all its messages?`, { confirmLabel: 'Delete' })) {
          const wasActive = panel?.getConversation()?.id === id;
          deleteConversation(id);
          if (wasActive) { setUI({ conversationId: null }); mountPanel(); }
          renderList();
          toast('Conversation deleted', 'success', 2000);
        }
      });
    });
  }

  function mountPanel() {
    panel?.cleanup();
    mainEl.innerHTML = '';
    panel = renderChatPanel(mainEl, {
      mode: 'chat',
      onConversationChange: () => renderList(),
      onUseHtml: (html) => {
        const name = (html.match(/<title>([^<]*)<\/title>/i)?.[1] || 'Imported site').trim().slice(0, 60);
        const project = createProject(name || 'Imported site', html);
        setUI({ projectId: project.id, tab: 'builder' });
        window.dispatchEvent(new CustomEvent('studio:navigate', { detail: 'builder' }));
        toast(`Created project “${project.name}” from chat code`, 'success');
      },
    });
    const menuBtn = mainEl.querySelector('.conv-menu-btn');
    menuBtn?.addEventListener('click', () => openDrawer(true));
    renderList();
  }

  root.querySelector('.new-chat-btn').addEventListener('click', () => {
    setUI({ conversationId: null });
    mountPanel();
    openDrawer(false);
    panel.focus();
  });
  backdrop.addEventListener('click', () => openDrawer(false));

  offs.push(on('conversations', renderList));
  mountPanel();

  return () => {
    panel?.cleanup();
    offs.forEach((off) => off());
  };
}
