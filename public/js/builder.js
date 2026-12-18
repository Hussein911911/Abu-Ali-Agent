import {taskHandle,taskStep} from './task-state.js';
import {activeProfiles,runConnectorAction} from './connectors.js';
import {openCloudflare} from './cloudflare-ui.js';
import { safeError } from './store.js';
/**
 * Website Builder: prompt chat + live preview (desktop/tablet/mobile) + code
 * editor, with confirmed branch/PR writes and explicit deployment actions.
 */
import { state, on, emit, setUI, getRow, patchRow, sortedRows, createProject, createConversation, deleteProject } from './store.js';
import { esc, debounce, throttle, downloadText, slugify, isMobileViewport, copyText } from './util.js';
import { icon } from './icons.js';
import { toast, confirmModal, promptModal, modal } from './ui.js';
import { renderChatPanel } from './chat.js';
import { pushProject } from './github.js';
import { composeProjectHtml } from './codeextract.js';
import { syncNow } from './sync.js';
import { AGENT_STAGES, isImageGenerationRequest } from './agent.js';
import { fixPreviewErrorTool, normalizePreviewError } from './tools.js';

const STARTER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>My New Site</title>
<style>
  *{margin:0;box-sizing:border-box}
  body{font-family:system-ui,sans-serif;background:#0b0e14;color:#e8ecf6;min-height:100vh;display:grid;place-items:center;text-align:center;padding:24px}
  .hero h1{font-size:clamp(2rem,6vw,3.5rem);background:linear-gradient(120deg,#f6c945,#3fd0ff);-webkit-background-clip:text;background-clip:text;color:transparent}
  .hero p{color:#8b94ab;margin-top:12px;max-width:520px}
  .btn{display:inline-block;margin-top:24px;padding:12px 28px;border-radius:999px;background:linear-gradient(135deg,#f6c945,#f0a92e);color:#1a1405;font-weight:700;text-decoration:none}
</style>
</head>
<body>
  <main class="hero">
    <h1>Something great is coming</h1>
    <p>This is your starter page. Ask Abu Ali to transform it into anything — a portfolio, a store, a dashboard, a game.</p>
    <a class="btn" href="#">Let's go</a>
  </main>
</body>
</html>`;

const BLANK_HTML = (name) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title>
</head>
<body>
</body>
</html>`;

/** Polyfill storage inside the sandboxed (opaque-origin) preview iframe. */
function withShim(html) {
  const shim = `<script>(function(){function mem(){var m={};return{getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}}try{window.localStorage.getItem('__t')}catch(e){try{Object.defineProperty(window,'localStorage',{value:mem()});Object.defineProperty(window,'sessionStorage',{value:mem()})}catch(e2){}}})();<\/script>`;
  const errShim = `<script>(function(){function rep(k,d){try{d.__abuAliPreview=k;parent.postMessage(d,'*')}catch(e){}}window.addEventListener('error',function(e){rep('error',{message:String(e.message||''),source:String(e.filename||''),lineno:e.lineno,colno:e.colno,stack:String((e.error&&e.error.stack)||'')})});window.addEventListener('unhandledrejection',function(e){var r=e.reason;rep('rejection',{message:String((r&&r.message)||r||''),stack:String((r&&r.stack)||'')})});var oe=console.error;console.error=function(){try{rep('console',{message:Array.prototype.map.call(arguments,function(a){return String((a&&a.message)||a)}).join(' ')})}catch(e){}return oe.apply(console,arguments)}})();<\/script>`;
  const inject = shim + errShim;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + inject);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${inject}</head>`);
  return inject + html;
}

/* ---------- CodeMirror lazy loader (vendored, no CDN) ---------- */
let cmPromise = null;
function loadCodeMirror() {
  if (window.CodeMirror) return Promise.resolve(true);
  if (cmPromise) return cmPromise;
  cmPromise = new Promise((resolve) => {
    const base = 'vendor/codemirror/';
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = base + 'codemirror.css';
    document.head.appendChild(link);
    const files = ['codemirror.js', 'mode/xml/xml.js', 'mode/javascript/javascript.js', 'mode/css/css.js', 'mode/htmlmixed/htmlmixed.js', 'addon/selection/active-line.js', 'addon/edit/closetag.js', 'addon/edit/closebrackets.js'];
    setTimeout(() => resolve(false), 10000); // never hang the Code tab
    let i = 0;
    const next = () => {
      if (i >= files.length) { resolve(true); return; }
      const s = document.createElement('script');
      s.src = base + files[i++];
      s.onload = next;
      s.onerror = () => resolve(false); // fall back to plain textarea
      document.head.appendChild(s);
    };
    next();
  });
  return cmPromise;
}

const VIEWPORTS = { desktop: { w: '100%', label: 'Desktop' }, tablet: { w: '820px', label: 'Tablet · 820px' }, mobile: { w: '390px', label: 'Mobile · 390px' } };
const lastPushedHtml = new Map();
const autoPushTimers = new Map();

export function renderBuilderView(root) {
  let panel = null;
  let editor = null;
  let offs = [];
  let lastComposed = null;
  let activeFile = 'index.html';
  let suppressEditor = false;
  let destroyed = false;
  let resizeObs = null;

  const cleanupInner = () => {
    panel?.cleanup(); panel = null;
    editor?.destroy?.(); editor = null;
    resizeObs?.disconnect(); resizeObs = null;
    offs.forEach((off) => off()); offs = [];
  };

  function activeProject() {
    if (state.ui.projectId) {
      const p = getRow('projects', state.ui.projectId);
      if (p) return p;
    }
    return sortedRows('projects')[0] || null;
  }

  /* ================= empty state ================= */

  function mountEmpty() {
    cleanupInner();
    root.innerHTML = `
      <div class="builder-empty">
        <div class="builder-empty-card">
          <div class="builder-empty-icon">${icon('wand')}</div>
          <h2>ابنِ موقعك مع أبو علي</h2>
          <p>صف ما تريد — معرض أعمال، متجر، صفحة هبوط، لعبة — وأبو علي يكتبه كاملاً بمعاينة حية. Groq يخطط، وأدوات الكود المتخصصة تنفّذ.</p>
          <textarea class="inp builder-empty-input" rows="3" dir="auto" placeholder="مثال: صفحة هبوط أنيقة لمقهى في بغداد، ثيم داكن بلمسات ذهبية، قسم قائمة ونموذج تواصل"></textarea>
          <div class="builder-empty-actions">
            <button class="btn btn-gold builder-empty-go">${icon('spark')} أنشئ وابنِ مع أبو علي</button>
            <button class="btn btn-ghost builder-empty-blank">${icon('plus')} Blank project</button>
          </div>
        </div>
      </div>`;
    const input = root.querySelector('.builder-empty-input');
    root.querySelector('.builder-empty-go').addEventListener('click', () => {
      const prompt = input.value.trim();
      if (!prompt) { toast('Describe your website first ✨', 'info'); input.focus(); return; }
      if(isImageGenerationRequest(prompt)){setUI({tab:'chat',conversationId:null});window.dispatchEvent(new CustomEvent('studio:navigate',{detail:'chat'}));const composer=document.querySelector('#view .composer-input');if(composer){composer.value=prompt;document.querySelector('#view .send-btn')?.click();}return;}
      const name = prompt.split('\n')[0].slice(0, 48);
      const p = createProject(name, STARTER_HTML);
      setUI({ projectId: p.id, mobileBuilderPane: 'chat' });
      mount();
      panel?.send(prompt);
    });
    root.querySelector('.builder-empty-blank').addEventListener('click', async () => {
      const name = await promptModal({ title: 'New project', label: 'Project name', placeholder: 'My awesome site' });
      if (name == null) return;
      const p = createProject(name.trim() || 'Untitled site', BLANK_HTML(esc(name.trim() || 'Untitled site')));
      setUI({ projectId: p.id });
      mount();
    });
    input.focus();
  }

  /* ================= full builder ================= */

  function mount() {
    let project = activeProject();
    if(project&&!sortedRows('conversations').some(c=>c.workspace_id===c.id)){const c=createConversation({mode:'build',projectId:project.id,title:project.name});project=getRow('projects',c.project_id);}
    if (!project) { mountEmpty(); return; }
    cleanupInner();
    activeFile = 'index.html';
    setUI({ projectId: project.id });
    // This project's payload was trimmed from the local cache (storage quota)
    // — pull the full files back from the cloud right away.
    if (project._pruned && state.session) {
      toast('Restoring project files from the cloud…', 'info', 2500);
      syncNow('restore');
    }

    const projects = sortedRows('projects');
    root.innerHTML = `
      <div class="builder" data-stage-pane="${state.ui.stagePane}" data-mobile-pane="${state.ui.mobileBuilderPane}">
        <div class="builder-top">
          <select class="inp project-select" title="Switch project">
            ${projects.map((p) => `<option value="${p.id}" ${p.id === project.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
          <button class="icon-btn new-project-btn" title="New project">${icon('plus')}</button>
          <button class="icon-btn rename-project-btn" title="Rename project">${icon('edit')}</button>
          <span class="repo-chip-slot"></span>
          <div class="builder-actions">
            <button class="btn btn-ghost btn-sm cloudflare-deploy-btn" title="Cloudflare Pages deployment">${icon('cloud')}<span class="btn-label">Cloudflare</span></button>
            <button class="btn btn-blue btn-sm push-btn" title="مراجعة وتأكيد إنشاء فرع وPR">${icon('github')}<span class="btn-label">إنشاء PR…</span></button>
            <span class="pages-slot"></span>
            <button class="icon-btn download-btn" title="Download index.html">${icon('download')}</button>
            <button class="icon-btn open-btn" title="Open preview in new tab">${icon('external')}</button>
            <button class="icon-btn danger delete-project-btn" title="Delete project">${icon('trash')}</button>
          </div>
        </div>
        <div class="builder-mobile-tabs">
          <button data-pane="chat" class="bmt ${state.ui.mobileBuilderPane === 'chat' ? 'active' : ''}">${icon('chat')} Chat</button>
          <button data-pane="preview" class="bmt ${state.ui.mobileBuilderPane === 'preview' ? 'active' : ''}">${icon('eye')} Preview</button>
          <button data-pane="code" class="bmt ${state.ui.mobileBuilderPane === 'code' ? 'active' : ''}">${icon('code')} Code</button>
        </div>
        <div class="builder-body">
          <section class="builder-chat"></section>
          <section class="builder-stage">
            <div class="stage-head" dir="ltr">
              <button class="workspace-panel-close icon-btn" aria-label="Close workspace panel">${icon('x')}</button>
              <div class="stage-tabs">
                <button class="stage-tab ${state.ui.stagePane === 'preview' ? 'active' : ''}" data-pane="preview">${icon('eye')} Preview</button>
                <button class="stage-tab ${state.ui.stagePane === 'code' ? 'active' : ''}" data-pane="code">${icon('code')} Code</button>
              </div>
              <span class="build-status" hidden></span>
              <div class="viewport-group">
                ${Object.entries(VIEWPORTS).map(([id, v]) => `<button class="icon-btn vp-btn ${state.ui.viewport === id ? 'active' : ''}" data-vp="${id}" title="${v.label}">${icon(id === 'desktop' ? 'monitor' : id)}</button>`).join('')}
                <button class="icon-btn refresh-preview-btn" title="Reload preview">${icon('refresh')}</button>
              </div>
            </div>
            <div class="preview-repair" hidden>
              <span class="preview-repair-ic">${icon('alert')}</span>
              <span class="preview-repair-text"></span>
              <button class="btn btn-blue btn-sm preview-repair-fix">${icon('wand')} أبو علي يصلح</button>
              <button class="preview-repair-x icon-btn" title="تجاهل">${icon('x')}</button>
            </div>
            <div class="stage-preview">
              <div class="preview-empty-state" hidden role="status" dir="auto"><span aria-hidden="true">▧</span><b class="preview-empty-title">No preview yet</b><p>Complete the build or inspect the code. / أكمل البناء أو افحص الكود.</p><button type="button" class="btn btn-ghost preview-empty-code">Code</button></div>
              <div class="device-frame" style="width:${VIEWPORTS[state.ui.viewport].w}">
                <iframe class="preview-iframe" title="Live preview" sandbox="allow-scripts"></iframe>
              </div>
            </div>
            <div class="stage-code">
              <div class="code-toolbar">
                <select class="inp file-select" title="Project file"></select>
                <span class="file-meta"></span>
                <span class="build-status build-status-code" hidden></span>
                <button class="icon-btn copy-file-btn" title="Copy this file">${icon('copy')}</button>
              </div>
              <div class="code-editor-host"><textarea class="code-fallback" spellcheck="false" placeholder="This file is empty — ask the AI to build something ✨"></textarea></div>
            </div>
          </section>
        </div>
      </div>`;

    const builderEl = root.querySelector('.builder');
    const iframe = root.querySelector('.preview-iframe');
    const frame = root.querySelector('.device-frame');
    const chatEl = root.querySelector('.builder-chat');
    const codeWrap = root.querySelector('.code-editor-host');
    const pushBtn = root.querySelector('.push-btn');
    root.querySelector('.cloudflare-deploy-btn').addEventListener('click',async()=>{const profiles=activeProfiles(state.ui.conversationId).filter(p=>p.type==='cloudflare'&&p.config.serverSide);if(profiles.length!==1){openCloudflare();return;}const task=taskHandle(state.ui.conversationId,'workflow');taskStep(task,'deploy','waiting');const result=await runConnectorAction({profile:profiles[0],action:'trigger_deployment',confirm:details=>confirmModal(details.description,{title:'تأكيد نشر Cloudflare',confirmLabel:'تأكيد النشر'}),onStatus:s=>toast(s)});taskStep(task,'deploy',result.ok?'requested':result.cancelled?'cancelled':'unknown');if(!destroyed)toast(result.summary||result.message,result.ok?'success':'error',7000);});

    /* ----- preview (composes index.html + any css/js files) ----- */
    const fileSelect = root.querySelector('.file-select');
    const refreshPreview = () => {
      const p = getRow('projects', project.id);
      if (!p) return;
      const composed = composeProjectHtml(p);
      const source=(p.html||'').trim();
      const fullDocument=/<(?:!doctype|html)\b/i.test(source);
      const incomplete=(fullDocument&&(!/<\/body\s*>/i.test(source)||!/<\/html\s*>/i.test(source)))||(/<body\b/i.test(source)&&!/<\/body\s*>/i.test(source));
      const body=(source.match(/<body[^>]*>([\s\S]*?)(?:<\/body>|$)/i)||[])[1]??source;
      const meaningful=body.replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<!--[\s\S]*?-->/g,'').replace(/<[^>]*>/g,'').trim()||/<(?:img|canvas|svg|video|iframe|script)\b/i.test(body)||/<style\b[^>]*>[\s\S]+?<\/style>/i.test(source);
      const available=!!source&&!incomplete&&!!meaningful;
      const empty=root.querySelector('.preview-empty-state');empty.hidden=available;frame.hidden=!available;
      empty.querySelector('.preview-empty-title').textContent=incomplete?'Preview incomplete · المعاينة غير مكتملة':'No preview yet · ماكو معاينة بعد';
      iframe.srcdoc = available?withShim(composed):'';
      lastComposed = composed;
    };
    const refreshPreviewThrottled = throttle(refreshPreview, 1100);
    refreshPreview();
    root.querySelector('.preview-empty-code').addEventListener('click',()=>window.dispatchEvent(new CustomEvent('studio:workspace-panel',{detail:'code'})));

    /* ----- preview runtime error capture + one-tap auto-fix (fix_preview_error) ----- */
    const repairBar = root.querySelector('.preview-repair');
    const repairText = root.querySelector('.preview-repair-text');
    const repairFixBtn = root.querySelector('.preview-repair-fix');
    let lastPreviewError = null;
    let fixingPreview = false;
    const fixedSignatures = new Set();

    function showRepairBanner(err) {
      lastPreviewError = err;
      repairText.textContent = `خطأ في المعاينة: ${safeError(err)}`.slice(0, 160);
      repairBar.hidden = false;
      repairBar.classList.remove('fixing');
      repairFixBtn.disabled = false;
    }
    function hideRepairBanner() { repairBar.hidden = true; }
    function setRepairStage(stage) {
      if (!stage) { repairBar.classList.remove('fixing'); repairFixBtn.disabled = false; return; }
      repairBar.classList.add('fixing');
      repairFixBtn.disabled = true;
      repairText.textContent = AGENT_STAGES[stage] || stage;
    }
    repairBar.querySelector('.preview-repair-x').addEventListener('click', hideRepairBanner);
    repairFixBtn.addEventListener('click', () => { if (lastPreviewError) runPreviewFix(lastPreviewError); });

    async function runPreviewFix(err) {
      if (fixingPreview || destroyed) return;
      const p = getRow('projects', project.id);
      if (!p) return;
      fixingPreview = true;
      const ctl = new AbortController();
      try {
        const files = { 'index.html': p.html || '', ...(p.files || {}) };
        const res = await fixPreviewErrorTool({ error: err, files, signal: ctl.signal, onStatus: (s) => setRepairStage(s) });
        if (destroyed) return;
        if (res.ok) {
          const extra = { ...res.files }; delete extra['index.html'];
          patchRow('projects', project.id, { html: res.files['index.html'] ?? p.html, files: extra });
          refreshPreview();
          hideRepairBanner();
          toast('أبو علي أصلح خطأ المعاينة ✓', 'success', 3000);
          emit('build-status', { projectId: project.id, status: 'complete' });
        } else {
          setRepairStage(null);
          repairText.textContent = `ما كدرت أصلحها تلقائياً — ${res.message || 'جرّب تعديل يدوي أو أعد البناء.'}`;
          toast('أبو علي ما كدر يصلح الخطأ تلقائياً — جرّب تعديل يدوي.', 'warn', 4000);
        }
      } catch (e) {
        if (e?.name !== 'AbortError') toast(e?.message || 'فشل الإصلاح', 'error', 4000);
      } finally {
        fixingPreview = false;
        setRepairStage(null);
      }
    }

    const onPreviewMessage = (e) => {
      if (destroyed || e.source !== iframe.contentWindow) return;
      const d = e.data;
      if (!d || typeof d !== 'object' || !d.__abuAliPreview) return;
      const err = normalizePreviewError({ message: safeError(d.message), stack: safeError(d.stack), source: safeError(d.source), lineno: d.lineno, colno: d.colno });
      showRepairBanner(err);
      if (state.settings.agent?.autoFixPreview && !fixedSignatures.has(err.signature)) {
        fixedSignatures.add(err.signature);
        runPreviewFix(err);
      }
    };
    window.addEventListener('message', onPreviewMessage);
    offs.push(() => window.removeEventListener('message', onPreviewMessage));

    const composedNow = () => {
      const p = getRow('projects', project.id);
      return p ? composeProjectHtml(p) : '';
    };
    const fileContent = (p, name) => name === 'index.html' ? (p.html || '') : ((p.files || {})[name] || '');
    const modeForFile = (name) => /\.css$/i.test(name) ? 'css' : /\.(js|mjs|jsx)$/i.test(name) ? 'javascript' : 'htmlmixed';

    function updateFileSelect() {
      const p = getRow('projects', project.id);
      if (!p) return;
      const names = ['index.html', ...Object.keys(p.files || {}).sort()];
      if (!names.includes(activeFile)) activeFile = 'index.html';
      // Always visible: even a single-file project shows which file is open.
      fileSelect.hidden = false;
      fileSelect.innerHTML = names.map((n) => `<option value="${esc(n)}" ${n === activeFile ? 'selected' : ''}>${esc(n)}</option>`).join('');
    }
    updateFileSelect();
    fileSelect.addEventListener('change', () => {
      activeFile = fileSelect.value;
      const p = getRow('projects', project.id);
      if (editor && p) {
        editor.setValue(fileContent(p, activeFile));
        editor.setMode?.(modeForFile(activeFile));
      } else if (p) {
        fallbackTa.value = fileContent(p, activeFile);
      }
      updateFileMeta();
    });

    /* ----- code toolbar: file meta + copy ----- */
    const fileMeta = root.querySelector('.file-meta');
    function updateFileMeta() {
      const p = getRow('projects', project.id);
      if (!p || !fileMeta) return;
      const content = editor ? editor.getValue() : fileContent(p, activeFile);
      const bytes = new TextEncoder().encode(content || '').length;
      const lines = (content || '').split('\n').length;
      const size = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
      fileMeta.textContent = `${activeFile} · ${size} · ${lines} lines`;
    }
    updateFileMeta();
    root.querySelector('.copy-file-btn').addEventListener('click', async () => {
      const p = getRow('projects', project.id);
      const content = editor ? editor.getValue() : (fallbackTa.isConnected ? fallbackTa.value : (p ? fileContent(p, activeFile) : ''));
      const ok = await copyText(content);
      toast(ok ? `${activeFile} copied to clipboard` : 'Copy failed', ok ? 'success' : 'error', 2200);
    });

    /* ----- open a specific file in the Code tab (chat card quick action) ----- */
    function openCodeFile(name) {
      const p = getRow('projects', project.id);
      activeFile = (name && p && (name === 'index.html' || (p.files || {})[name] != null)) ? name : 'index.html';
      updateFileSelect();
      const content = p ? fileContent(p, activeFile) : '';
      if (editor) { editor.setValue(content); editor.setMode?.(modeForFile(activeFile)); }
      else fallbackTa.value = content;
      setStagePane('code');
      if (isMobileViewport()) setMobilePane('code');
      initEditor().then(() => {
        const pp = getRow('projects', project.id);
        if (pp && editor) {
          editor.setValue(fileContent(pp, activeFile));
          editor.setMode?.(modeForFile(activeFile));
          editor.refresh();
        }
      });
      updateFileMeta();
    }

    /* ----- build status indicator (streaming / complete / cut short) ----- */
    const BUILD_STATUS = {
      streaming: { ic: 'sync', text: 'Building…', cls: 'bs-streaming' },
      complete: { ic: 'check', text: 'Build complete', cls: 'bs-ok' },
      truncated: { ic: 'alert', text: 'Cut short — incomplete', cls: 'bs-warn' },
      stopped: { ic: 'stop', text: 'Stopped by you', cls: 'bs-muted' },
      error: { ic: 'alert', text: 'Build failed', cls: 'bs-err' },
    };
    function renderBuildStatus(status) {
      const s = BUILD_STATUS[status];
      root.querySelectorAll('.build-status').forEach((el) => {
        if (!s) { el.hidden = true; return; }
        const isCodeChip = el.classList.contains('build-status-code');
        el.hidden = false;
        el.className = `build-status ${s.cls}${isCodeChip ? ' build-status-code' : ''}`;
        el.innerHTML = `${icon(s.ic)}<span>${esc(s.text)}</span>`;
      });
    }
    offs.push(on('build-status', (s) => {
      if (!destroyed && s?.projectId === project.id) renderBuildStatus(s.status);
    }));

    function previewVisible() {
      if (isMobileViewport()) return state.ui.mobileBuilderPane === 'preview';
      return state.ui.stagePane === 'preview';
    }

    /* ----- code editor ----- */
    const fallbackTa = root.querySelector('.code-fallback');
    fallbackTa.value = fileContent(project, activeFile);

    let editorInitializing = false;
    async function initEditor() {
      if (editor || editorInitializing || destroyed) return;
      editorInitializing = true;
      try {
        const ok = await loadCodeMirror();
        if (destroyed) return;
        const p = getRow('projects', project.id);
        if (!p) return;
        let cm = null;
        if (ok && window.CodeMirror) {
          try {
            cm = window.CodeMirror(codeWrap, {
              value: fileContent(p, activeFile),
              mode: modeForFile(activeFile),
              theme: 'abuali',
              lineNumbers: true,
              lineWrapping: true,
              autoCloseTags: true,
              autoCloseBrackets: true,
              styleActiveLine: true,
              tabSize: 2,
              viewportMargin: 30,
            });
            cm.setSize('100%', '100%');
          } catch (e) {
            // CodeMirror failed to initialize or size itself (can happen on
            // mobile / hidden containers) — fall back to the plain editor so
            // the Code tab is NEVER an empty box.
            console.error('[builder] CodeMirror init failed — using plain editor', '[details suppressed]');
            try { codeWrap.querySelector('.CodeMirror')?.remove(); } catch { /* noop */ }
            cm = null;
          }
        }
        if (cm) {
          // Remove the fallback only AFTER CodeMirror is fully constructed.
          fallbackTa.remove();
          editor = {
            getValue: () => cm.getValue(),
            setValue: (v) => { suppressEditor = true; cm.setValue(v); suppressEditor = false; },
            hasFocus: () => cm.hasFocus(),
            setMode: (m) => cm.setOption('mode', m),
            refresh: () => cm.refresh(),
            destroy: () => { codeWrap.querySelector('.CodeMirror')?.remove(); },
          };
          cm.on('change', () => { if (!suppressEditor) onEditorChange(); });
          requestAnimationFrame(() => { if (!destroyed) cm.refresh(); });
        } else {
          editor = {
            getValue: () => fallbackTa.value,
            setValue: (v) => { suppressEditor = true; fallbackTa.value = v; suppressEditor = false; },
            hasFocus: () => document.activeElement === fallbackTa,
            setMode: () => {},
            refresh: () => {},
            destroy: () => {},
          };
          fallbackTa.addEventListener('input', () => { if (!suppressEditor) onEditorChange(); });
        }
        // Keep the editor correctly sized across pane switches, mobile
        // keyboard show/hide, orientation and window resizes.
        if (typeof ResizeObserver !== 'undefined' && !resizeObs) {
          resizeObs = new ResizeObserver(() => { if (!destroyed) editor?.refresh?.(); });
          resizeObs.observe(codeWrap);
        }
      } finally { editorInitializing = false; }
    }

    const onEditorChange = debounce(() => {
      if (!editor || suppressEditor) return;
      const value = editor.getValue();
      const p = getRow('projects', project.id);
      if (!p) return;
      if (activeFile === 'index.html') {
        if (value !== p.html) patchRow('projects', project.id, { html: value });
      } else if (value !== (p.files || {})[activeFile]) {
        patchRow('projects', project.id, { files: { ...(p.files || {}), [activeFile]: value } });
      }
      updateFileMeta();
    }, 600);

    /* ----- AI code application (auto: streaming + final; manual: button) ----- */
    function showPreviewPane() {
      setStagePane('preview');
      if (isMobileViewport()) setMobilePane('preview');
    }

    function applyAiCode(artifacts, { streaming: isStreaming, manual = false, pane } = {}) {
      const p = getRow('projects', project.id);
      if (!p || !artifacts || !artifacts.found) return;
      const patch = {};
      if (artifacts.html != null && artifacts.html !== p.html) patch.html = artifacts.html;
      const mergedFiles = { ...(p.files || {}) };
      let filesChanged = false;
      for (const [name, content] of Object.entries(artifacts.files || {})) {
        if (mergedFiles[name] !== content) { mergedFiles[name] = content; filesChanged = true; }
      }
      if (filesChanged) patch.files = mergedFiles;

      if (Object.keys(patch).length) {
        // Saves to state + localStorage instantly; the sync engine mirrors the
        // row (html + files) to Supabase automatically.
        patchRow('projects', project.id, patch, { silent: isStreaming });
        const fresh = getRow('projects', project.id);
        updateFileSelect();
        if (editor && !editor.hasFocus()) {
          const cur = fileContent(fresh, activeFile);
          if (editor.getValue() !== cur) editor.setValue(cur);
        } else if (!editor) {
          fallbackTa.value = fileContent(fresh, activeFile);
        }
        updateFileMeta();
      }

      if (isStreaming) {
        if (previewVisible()) refreshPreviewThrottled();
        return;
      }
      // Final / manual pass: ALWAYS refresh the iframe — even when the Preview
      // pane is hidden — so the site renders the instant the user opens it.
      refreshPreview();
      if (manual) {
        if (pane !== 'code') showPreviewPane(); // 'code' → caller opens the Code tab
        toast('Code applied to the project ✨', 'success', 2200);
      } else {
        toast(filesChanged && patch.html == null ? 'Project files updated ✨' : 'Site updated ✨', 'success', 2000);
        // On mobile, jump from Chat to Preview so the result is instantly
        // visible. (The streaming pass may have applied everything already,
        // so don't gate this on the final diff being non-empty.)
        if (isMobileViewport() && state.ui.mobileBuilderPane === 'chat') {
          setMobilePane('preview');
        }
      }
    }

    /* ----- chat panel ----- */
    panel = renderChatPanel(chatEl, {
      mode: 'build',
      projectId: project.id,
      compact: true,
      getCurrentHtml: () => {
        const p = getRow('projects', project.id);
        if (!p) return '';
        let ctx = '```html\n' + (p.html || '') + '\n```';
        for (const [name, content] of Object.entries(p.files || {})) {
          ctx += `\n\n<file name="${name}">\n${content}\n</file>`;
        }
        return ctx;
      },
      onCode: applyAiCode,
      onShowPreview: showPreviewPane,
      onShowCode: openCodeFile,
    });

    /* ----- GitHub ----- */
    function renderRepoChip() {
      const p = getRow('projects', project.id);
      const slot = root.querySelector('.repo-chip-slot');
      const pagesSlot = root.querySelector('.pages-slot');
      if (!slot || !p) return;
      slot.innerHTML = p.github_repo
        ? `<a class="repo-chip" href="https://github.com/${esc(p.github_repo)}" target="_blank" rel="noopener" title="Open repository">${icon('github')}<span>${esc(p.github_repo)}</span></a>`
        : '';
      pagesSlot.innerHTML = p.github_pages_url
        ? `<a class="btn btn-gold btn-sm" href="${esc(p.github_pages_url)}" target="_blank" rel="noopener" title="Open live site">${icon('globe')}<span class="btn-label">Live site</span></a>`
        : `<button class="btn btn-ghost btn-sm publish-btn" title="إرشادات GitHub Pages — لا ينفّذ نشراً">${icon('globe')}<span class="btn-label">إرشادات Pages</span></button>`;
      pagesSlot.querySelector('.publish-btn')?.addEventListener('click', () => {
        toast('أبو علي: النشر المباشر القديم مقفل. راجع PR وادمجه بتأكيد مستقل، ثم فعّل GitHub Pages من إعدادات المستودع. هذا الزر إرشادات فقط.', 'info', 7000);
      });
    }
    renderRepoChip();

    async function doPush(manual) {
      const p = getRow('projects', project.id);
      if (!p) return;
      pushBtn.disabled = true;
      pushBtn.innerHTML = `<span class="spinner"></span><span class="btn-label">بانتظار نتيجة PR…</span>`;
      try {
        const { url } = await pushProject(p);
        lastPushedHtml.set(project.id, JSON.stringify([p.html, p.files || {}]));
        if (manual) toast(`PR opened: ${url.replace('https://github.com/', '')} ✓`, 'success');
        else toast('Feature branch committed; PR opened for review ✓', 'success', 3000);
        renderRepoChip();
      } catch (err) {
        toast(err.message, 'error', 6000);
        if (err.code === 'NO_TOKEN') window.dispatchEvent(new CustomEvent('studio:navigate', { detail: 'settings' }));
      } finally {
        pushBtn.disabled = false;
        pushBtn.innerHTML = `${icon('github')}<span class="btn-label">إنشاء PR…</span>`;
      }
    }

    function scheduleAutoPush() {
      // Background auto-push is disabled: every write requires explicit review.
      return;
    }

    pushBtn.addEventListener('click', () => doPush(true));

    /* ----- external project changes (sync / other views) ----- */
    offs.push(on('projects', (changed) => {
      if (destroyed) return;
      if (changed?.removed && changed.id === project.id) { mount(); return; }
      const p = getRow('projects', project.id);
      if (!p) { mount(); return; }
      updateFileSelect();
      updateFileMeta();
      if (composeProjectHtml(p) !== lastComposed) {
        if (editor && !editor.hasFocus()) {
          const cur = fileContent(p, activeFile);
          if (editor.getValue() !== cur) editor.setValue(cur);
        }
        if (previewVisible()) refreshPreviewThrottled();
        scheduleAutoPush();
      }
      renderRepoChip();
    }));

    /* ----- top bar actions ----- */
    root.querySelector('.project-select').addEventListener('change', (e) => {
      setUI({ projectId: e.target.value });
      mount();
    });
    root.querySelector('.new-project-btn').addEventListener('click', async () => {
      const name = await promptModal({ title: 'New project', label: 'Project name', placeholder: 'My awesome site' });
      if (name == null) return;
      const p = createProject(name.trim() || 'Untitled site', STARTER_HTML);
      setUI({ projectId: p.id, mobileBuilderPane: 'chat' });
      mount();
      toast(`Project “${p.name}” created`, 'success', 2200);
      panel?.focus();
    });
    root.querySelector('.rename-project-btn').addEventListener('click', async () => {
      const p = getRow('projects', project.id);
      const name = await promptModal({ title: 'Rename project', label: 'Project name', value: p.name });
      if (name == null || !name.trim()) return;
      patchRow('projects', project.id, { name: name.trim() });
      mount();
    });
    root.querySelector('.delete-project-btn').addEventListener('click', async () => {
      const p = getRow('projects', project.id);
      if (await confirmModal(`Delete project “${p.name}”? The GitHub repo (if any) is kept.`, { confirmLabel: 'Delete' })) {
        deleteProject(project.id);
        setUI({ projectId: null });
        mount();
        toast('Project deleted', 'success', 2000);
      }
    });
    root.querySelector('.download-btn').addEventListener('click', () => {
      const p = getRow('projects', project.id);
      downloadText(composeProjectHtml(p), 'index.html', 'text/html;charset=utf-8');
      toast('index.html downloaded (styles/scripts inlined)', 'success', 2500);
    });
    root.querySelector('.open-btn').addEventListener('click', () => {
      const p = getRow('projects', project.id);
      const blob = new Blob([composeProjectHtml(p)], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const w = window.open(url, '_blank');
      if (!w) toast('Popup blocked — allow popups to open the preview', 'warn');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

    /* ----- panes & viewports ----- */
    // When the Code pane becomes visible: make sure the editor exists, shows
    // the active file's CURRENT content, and is measured after layout settles
    // (a hidden CodeMirror measures 0 and would otherwise render blank).
    function revealCodeEditor() {
      initEditor().then(() => {
        if (destroyed) return;
        const p = getRow('projects', project.id);
        if (p && editor && !editor.hasFocus()) {
          const cur = fileContent(p, activeFile);
          if (editor.getValue() !== cur) editor.setValue(cur);
        }
        updateFileSelect();
        updateFileMeta();
        editor?.refresh?.();
        requestAnimationFrame(() => { if (!destroyed) editor?.refresh?.(); });
      });
    }
    function setStagePane(pane) {
      setUI({ stagePane: pane });
      builderEl.dataset.stagePane = pane;
      root.querySelectorAll('.stage-tab').forEach((b) => b.classList.toggle('active', b.dataset.pane === pane));
      if (pane === 'code') revealCodeEditor();
      else if (composedNow() !== lastComposed) refreshPreview();
    }
    function setMobilePane(pane) {
      setUI({ mobileBuilderPane: pane });
      builderEl.dataset.mobilePane = pane;
      root.querySelectorAll('.bmt').forEach((b) => b.classList.toggle('active', b.dataset.pane === pane));
      if (pane === 'code') revealCodeEditor();
      if (pane === 'preview' && composedNow() !== lastComposed) refreshPreview();
      if (pane === 'chat') panel?.focus();
    }
    const workspacePanel=e=>{const pane=['code','preview','chat'].includes(e.detail)?e.detail:'preview';setStagePane(pane==='chat'?'preview':pane);setMobilePane(pane);builderEl.classList.toggle('workspace-panel-open',pane!=='chat');};
    window.addEventListener('studio:workspace-panel',workspacePanel);offs.push(()=>window.removeEventListener('studio:workspace-panel',workspacePanel));
    root.querySelector('.workspace-panel-close').addEventListener('click',()=>workspacePanel({detail:'chat'}));
    const panelEscape=e=>{if(e.key==='Escape'&&builderEl.classList.contains('workspace-panel-open'))workspacePanel({detail:'chat'});};window.addEventListener('keydown',panelEscape);offs.push(()=>window.removeEventListener('keydown',panelEscape));
    root.querySelectorAll('.stage-tab').forEach((b) => b.addEventListener('click', () => {setStagePane(b.dataset.pane);if(isMobileViewport())setMobilePane(b.dataset.pane);}));
    root.querySelectorAll('.bmt').forEach((b) => b.addEventListener('click', () => setMobilePane(b.dataset.pane)));
    root.querySelectorAll('.vp-btn').forEach((b) => b.addEventListener('click', () => {
      setUI({ viewport: b.dataset.vp });
      frame.style.width = VIEWPORTS[b.dataset.vp].w;
      root.querySelectorAll('.vp-btn').forEach((x) => x.classList.toggle('active', x === b));
    }));
    root.querySelector('.refresh-preview-btn').addEventListener('click', () => {
      refreshPreview();
      toast('Preview reloaded', 'info', 1500);
    });

    // Initialize editor lazily if code pane is already selected.
    if (state.ui.stagePane === 'code' || state.ui.mobileBuilderPane === 'code') initEditor();
  }

  mount();

  return () => {
    destroyed = true;
    cleanupInner();
    for (const t of autoPushTimers.values()) clearTimeout(t);
    autoPushTimers.clear();
  };
}
