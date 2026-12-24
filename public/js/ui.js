import { safeError } from './store.js';
/** Toasts, modals, popovers, confirm/prompt dialogs. */
import { esc, uuid } from './util.js';
import { icon } from './icons.js';

export function toast(message, type = 'info', ms = 3800) {
  message = safeError(message);
  const root = document.getElementById('toasts');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ic = type === 'success' ? 'check' : type === 'error' ? 'alert' : type === 'warn' ? 'alert' : 'info';
  el.innerHTML = `${icon(ic)}<div class="toast-msg">${esc(message)}</div><button class="toast-x" aria-label="Dismiss">${icon('x')}</button>`;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const kill = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 250);
  };
  el.querySelector('.toast-x').addEventListener('click', kill);
  setTimeout(kill, ms);
  while (root.children.length > 5) root.firstChild.remove();
}

/**
 * Generic modal. body can be an HTML string or an element.
 * actions: [{label, kind:'gold'|'blue'|'ghost'|'danger', onClick(close), keepOpen}]
 * Returns {el, close}.
 */
export function modal({ title, body, actions = [], wide = false, onClose } = {}) {
  const root = document.getElementById('modal-root');
  const previousFocus=document.activeElement;const titleId='modal-title-'+uuid();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <div class="modal-head"><h3 id="${titleId}">${esc(title || '')}</h3><button class="icon-btn modal-close" aria-label="Close">${icon('x')}</button></div>
      <div class="modal-body"></div>
      <div class="modal-actions"></div>
    </div>`;
  const bodyEl = overlay.querySelector('.modal-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.appendChild(body);

  const actionsEl = overlay.querySelector('.modal-actions');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.remove('show');
    setTimeout(() => overlay.remove(), 200);
    document.removeEventListener('keydown', onKey);
    if(previousFocus?.isConnected)previousFocus.focus();
    onClose?.();
  };
  const onKey = (e) => {
    if(root.lastElementChild!==overlay)return;
    if(e.key==='Escape'){e.preventDefault();close();return;}
    if(e.key!=='Tab')return;
    const items=[...overlay.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,[tabindex="0"]')].filter(el=>el.getClientRects().length&&!el.closest('[hidden],[inert]'));
    const first=items[0],last=items.at(-1);if(!first)return;
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  };
  document.addEventListener('keydown', onKey);

  for (const a of actions) {
    const btn = document.createElement('button');
    btn.className = `btn btn-${a.kind || 'ghost'}`;
    btn.innerHTML = (a.icon ? icon(a.icon) : '') + `<span>${esc(a.label)}</span>`;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await a.onClick?.(close, btn); } finally { btn.disabled = false; }
      if (!a.keepOpen) close();
    });
    actionsEl.appendChild(btn);
  }
  if (!actions.length) actionsEl.remove();

  overlay.querySelector('.modal-close').addEventListener('click', close);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  root.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  const firstInput = overlay.querySelector('input,textarea,select');
  setTimeout(()=>{if(!closed&&root.lastElementChild===overlay)(firstInput||overlay.querySelector('.modal-close'))?.focus();},60);
  return { el: overlay, close };
}

export function confirmModal(message, { title = 'Are you sure?', danger = true, confirmLabel = 'Confirm' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title,
      body: `<p class="modal-text">${esc(message)}</p>`,
      onClose: () => { if (!done) { done = true; resolve(false); } },
      actions: [
        { label: 'Cancel', kind: 'ghost', onClick: () => { done = true; resolve(false); } },
        { label: confirmLabel, kind: danger ? 'danger' : 'gold', onClick: () => { done = true; resolve(true); } },
      ],
    });
  });
}

export function promptModal({ title, label, value = '', placeholder = '', multiline = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const inputId = `pm-${uuid().slice(0, 8)}`;
    const field = multiline
      ? `<textarea id="${inputId}" class="inp" rows="4" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input id="${inputId}" class="inp" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
    const m = modal({
      title,
      body: `<label class="field-label" for="${inputId}">${esc(label || '')}</label>${field}`,
      onClose: () => { if (!done) { done = true; resolve(null); } },
      actions: [
        { label: 'Cancel', kind: 'ghost', onClick: () => { done = true; resolve(null); } },
        {
          label: 'Save', kind: 'gold',
          onClick: (close) => {
            const v = m.el.querySelector(`#${inputId}`).value;
            done = true; resolve(v);
          },
        },
      ],
    });
    m.el.querySelector(`#${inputId}`).addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !multiline) {
        e.preventDefault();
        done = true; resolve(e.target.value); m.close();
      }
    });
  });
}

/** Popover anchored to a button; closes on outside click / Escape. */
export function popover(anchor, contentEl, { align = 'start', width = 320 } = {}) {
  closePopovers();
  const pop = document.createElement('div');
  pop.className = 'popover';
  pop.style.width = `${Math.min(width, window.innerWidth - 24)}px`;
  pop.appendChild(contentEl);
  document.body.appendChild(pop);

  const position = () => {
    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    let left = align === 'end' ? r.right - pw : r.left;
    left = Math.max(12, Math.min(left, window.innerWidth - pw - 12));
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - 12) top = Math.max(12, r.top - ph - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  };
  position();
  // Advanced sections can change height after opening; keep every control reachable.
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null;
  observer?.observe(pop);
  window.addEventListener('resize', position);
  requestAnimationFrame(() => pop.classList.add('show'));

  const onDoc = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => { if(e.key==='Escape')close(); };
  const close = () => {
    observer?.disconnect();
    window.removeEventListener('resize', position);
    document.removeEventListener('mousedown', onDoc);
    document.removeEventListener('keydown', onKey);
    pop.classList.remove('show');
    setTimeout(() => pop.remove(), 160);
  };
  setTimeout(() => {
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
  }, 0);
  pop.__close = close;
  return { el: pop, close };
}

export function closePopovers() {
  document.querySelectorAll('.popover').forEach((p) => p.__close?.());
}

export function spinner(cls = '') {
  return `<span class="spinner ${cls}" aria-hidden="true"></span>`;
}
