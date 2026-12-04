/**
 * Headless smoke test (jsdom): boots the real app, switches through every
 * tab, unit-checks the code extractor/composer, and runs END-TO-END builder
 * streaming tests against a mocked SSE provider (the exact auto-populate
 * pipeline: AI response → project.html/files → CodeMirror → preview iframe).
 * Run: npm run smoke
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

const dom = new JSDOM(html, {
  url: 'http://localhost:3000/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const { window } = dom;

for (const key of ['window', 'document', 'localStorage', 'location', 'history',
  'HTMLElement', 'Element', 'Node', 'CustomEvent', 'Event', 'KeyboardEvent',
  'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
  'DOMParser', 'MessageEvent', 'FileReader', 'Blob']) {
  try {
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  } catch { /* read-only Node globals */ }
}
// Node ≥21 ships its own `navigator` global — force jsdom's so clipboard etc. work.
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
let mobileMock = false;
const mm = (q) => ({
  matches: /max-width:\s*860px/.test(String(q)) ? mobileMock : false,
  media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
});
globalThis.matchMedia = window.matchMedia = mm;

// Clipboard stub so copy actions are assertable.
let copiedText = null;
Object.defineProperty(window.navigator, 'clipboard', {
  value: { writeText: async (t) => { copiedText = t; } }, configurable: true,
});

// Controllable fetch mock: tests install a handler; everything else is blocked.
let fetchHandler = null;
globalThis.fetch = window.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('api/config') || u.endsWith('config.json')) {
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ supabaseUrl: '', supabaseKey: '' }) };
  }
  if (fetchHandler) {
    const handled = await fetchHandler(u, opts);
    if (handled) return handled;
  }
  if (u.startsWith('http://localhost:3000')) {
    return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}), text: async () => '' };
  }
  throw new Error(`[smoke] network blocked: ${u.slice(0, 80)}`);
};

let failures = 0;
const check = (name, cond) => {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.error(`  ✗ ${name}`); }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Build a mock SSE chat-completions response from text chunks. */
function sseResponse(chunks, finish = 'stop') {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`));
      }
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\n`));
      controller.enqueue(enc.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: stream };
}

console.log('— extractor unit checks —');
const { extractCodeArtifacts, artifactsFromCodeBlock, composeProjectHtml, sanitizeFileName, splitCodeSegments } = await import('../public/js/codeextract.js');

const segs1 = splitCodeSegments('Intro text.\n```html\n<html>x</html>\n```\nOutro text.');
check('segments: prose/code/prose order', segs1.length === 3 && segs1[0].type === 'prose' && segs1[1].type === 'code' && segs1[2].type === 'prose');
check('segments: closed fence complete + mapped name', segs1[1].complete === true && segs1[1].name === 'index.html');
const segs2 = splitCodeSegments('```html\n<html>partial');
check('segments: unclosed fence flagged incomplete', segs2[0].complete === false);
const segs3 = splitCodeSegments('<file name="styles.css">a{b:c}\n</file>');
check('segments: file tag complete + named', segs3[0].complete === true && segs3[0].name === 'styles.css');
const segs4 = splitCodeSegments('```python\nprint(1)\n```');
check('segments: non-project language → name null', segs4[0].name === null);

const a1 = extractCodeArtifacts('Here you go:\n```html\n<!doctype html><html><body>Hi</body></html>\n```\nEnjoy!');
check('fenced html', a1.found && a1.html === '<!doctype html><html><body>Hi</body></html>');
const a2 = extractCodeArtifacts('```html\n<!doctype html><html>partial');
check('streaming unterminated fence', a2.html === '<!doctype html><html>partial');
const a3 = extractCodeArtifacts('```HTML\r\n<!doctype html><html>x</html>\r\n```');
check('uppercase lang + CRLF', a3.html === '<!doctype html><html>x</html>');
const a4 = extractCodeArtifacts('~~~html\n<!doctype html><html>t</html>\n~~~');
check('tilde fences', a4.html === '<!doctype html><html>t</html>');
const a5 = extractCodeArtifacts('```css\nbody{color:red}\n```\n```js\nconsole.log(1)\n```');
check('css+js blocks → named files', a5.files['styles.css'] === 'body{color:red}' && a5.files['script.js'] === 'console.log(1)');
const a6 = extractCodeArtifacts('<file name="index.html">\n<!doctype html><html><body>FT</body></html>\n</file>\n<file name="styles.css">\nh1{color:gold}\n</file>');
check('<file> tags (html + css)', a6.html?.includes('FT') && a6.files['styles.css'] === 'h1{color:gold}');
const a7 = extractCodeArtifacts('<file path="app.js">let x=1;');
check('<file path> streaming unterminated', a7.files['app.js'] === 'let x=1;');
const a8 = extractCodeArtifacts('Sure! <!doctype html><html><head><title>Bare</title></head><body>B</body></html> hope that helps');
check('bare HTML without fences', a8.html?.startsWith('<!doctype html>') && a8.html?.endsWith('</html>'));
const a9 = extractCodeArtifacts('```index.html\n<!doctype html><html>fn</html>\n```');
check('filename-as-language fence', a9.html === '<!doctype html><html>fn</html>');
const a10 = extractCodeArtifacts('Just a normal answer, no code.');
check('no code → found:false', !a10.found && a10.html === null);
const a11 = extractCodeArtifacts('```html\n<!doctype html><html>one</html>\n```\nUpdated:\n```html\n<!doctype html><html>two</html>\n```');
check('last html block wins (iterative edits)', a11.html === '<!doctype html><html>two</html>');
check('path traversal sanitized', sanitizeFileName('../../etc/passwd') === 'etc/passwd');
const ab = artifactsFromCodeBlock('css', 'h2{margin:0}');
check('manual block → css artifact', ab.found && ab.files['styles.css'] === 'h2{margin:0}');

const composed = composeProjectHtml({
  html: '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><script src="script.js"></script></body></html>',
  files: { 'styles.css': 'body{background:#000}', 'script.js': 'alert(1)' },
});
check('compose inlines referenced css/js', composed.includes('<style>\nbody{background:#000}\n</style>') && composed.includes('<script>\nalert(1)\n</script>') && !composed.includes('href="styles.css"'));
const composed2 = composeProjectHtml({ html: '<html><head></head><body></body></html>', files: { 'extra.css': 'p{color:blue}' } });
check('compose injects unreferenced css', composed2.includes('<style>\np{color:blue}\n</style>'));

console.log('— markdown / util checks —');
const { renderMarkdown } = await import('../public/js/markdown.js');
const md = renderMarkdown('# Title\n\n**bold** `code`\n\n```html\n<!doctype html><html>x</html>\n```');
check('markdown heading/bold/codeblock', md.includes('<h3') && md.includes('<strong>bold</strong>') && md.includes('use-in-builder'));
const mdCss = renderMarkdown('```css\na{b:c}\n```', { builderButtons: true });
check('css block gets Add-to-project button in Builder', mdCss.includes('use-in-builder') && mdCss.includes('Add to project'));
const mdCssChat = renderMarkdown('```css\na{b:c}\n```', {});
check('css block has no builder button in Chat', !mdCssChat.includes('use-in-builder'));
const { renderBuilderMessage } = await import('../public/js/markdown.js');
const bm = renderBuilderMessage('Built your site!\n```html\n<!doctype html><html><body>SECRET-CODE</body></html>\n```\nEnjoy.');
check('builder message: artifact card instead of raw code', bm.includes('artifact-card') && bm.includes('index.html') && !bm.includes('<pre>'));
check('builder message: raw code not visible in bubble', !bm.includes('SECRET-CODE</body>') && bm.includes('data-code='));
check('builder message: prose kept', bm.includes('Built your site!') && bm.includes('Enjoy.'));
check('builder message: quick actions present', bm.includes('artifact-preview') && bm.includes('artifact-code') && bm.includes('artifact-copy'));
const bmPartial = renderBuilderMessage('```html\n<html>partial', { streaming: false });
check('builder message: incomplete card flagged', bmPartial.includes('artifact-partial') && bmPartial.includes('cut short'));
const bmPy = renderBuilderMessage('```python\nprint(1)\n```');
check('builder message: non-web snippet collapsed', bmPy.includes('code-collapse') && !bmPy.includes('artifact-card'));
check('markdown escapes html', renderMarkdown('<script>alert(1)</script>').includes('&lt;script&gt;'));
const { extractHtml, slugify, b64FromText, b64ToText } = await import('../public/js/util.js');
check('util.extractHtml delegates', extractHtml('```html\n<!doctype html><html>d</html>\n```') === '<!doctype html><html>d</html>');
check('slugify', slugify('My Café — Baghdad!') === 'my-cafe-baghdad');
check('base64 roundtrip (unicode)', b64ToText(b64FromText('مرحبا — hello ✓')) === 'مرحبا — hello ✓');

console.log('— app boot —');
await import('../public/js/app.js');
await wait(250);
const doc = window.document;
check('tabs rendered', doc.querySelectorAll('#tabs .tab-btn').length === 4);
check('bottom nav rendered', doc.querySelectorAll('#bottom-nav .bottom-btn').length === 4);
check('chat view mounted', !!doc.querySelector('.chat-panel'));
check('studio handle exposed', !!window.studio);

console.log('— tab switching —');
for (const tab of ['builder', 'images', 'settings', 'chat']) {
  window.studio.switchTab(tab);
  await wait(60);
  const markers = { builder: '.builder-empty, .builder', images: '.images-view', settings: '.settings-view', chat: '.chat-panel' };
  check(`${tab} view renders`, !!doc.querySelector(markers[tab]));
}

console.log('— builder: END-TO-END auto-populate (the reported bug) —');
const store = await import('../public/js/store.js');
store.setSettings({ keys: { groq: 'gsk_smoke_key' }, provider: 'groq', model: 'openai/gpt-oss-120b' });
const project = store.createProject('E2E Site', '<!doctype html><html><head><title>starter</title></head><body>old</body></html>');
store.setUI({ projectId: project.id, stagePane: 'preview', mobileBuilderPane: 'chat' });
window.studio.switchTab('builder');
await wait(80);
check('builder mounts with project', !!doc.querySelector('.builder .preview-iframe'));

const GENERATED = '<!doctype html><html><head><title>Generated</title></head><body><h1>Hello from AI</h1></body></html>';
fetchHandler = async (u) => {
  if (u.includes('api.groq.com') && u.includes('chat/completions')) {
    return sseResponse(['Sure! Building it now.\n```ht', 'ml\n' + GENERATED.slice(0, 60), GENERATED.slice(60) + '\n```\nAll done — enjoy!']);
  }
  return null;
};

const composerInput = doc.querySelector('.builder-chat .composer-input');
const sendBtn = doc.querySelector('.builder-chat .send-btn');
composerInput.value = 'Build me a hello page';
sendBtn.click();
check('spinner active while streaming', sendBtn.classList.contains('stopping'));
await wait(600);

const pAfter = store.getRow('projects', project.id);
check('AI html auto-saved into project.html (no manual click)', pAfter.html === GENERATED);
check('project marked dirty for Supabase sync', !!store.meta.dirty.projects[project.id]);
const iframe = doc.querySelector('.preview-iframe');
check('preview iframe auto-rendered generated site', iframe.srcdoc.includes('Hello from AI') && iframe.srcdoc.includes('<title>Generated</title>'));
check('preview iframe has storage shim', iframe.srcdoc.includes('localStorage'));
check('spinner stopped after completion', !sendBtn.classList.contains('stopping'));
check('no error banner after success', doc.querySelector('.builder-chat .chat-error').hidden === true);
check('assistant message kept full response', store.state.messages.some((m) => m.content.includes('All done')));
check('chat bubble shows artifact card, no raw code dump', !!doc.querySelector('.builder-chat .artifact-card[data-file="index.html"]') && !doc.querySelector('.builder-chat .md-codeblock pre'));
check('build status chip shows complete', [...doc.querySelectorAll('.build-status')].some((el) => !el.hidden && el.className.includes('bs-ok')));

// Code tab shows the generated code immediately (fallback editor in jsdom).
doc.querySelector('.stage-tab[data-pane="code"]').click();
await wait(120);
const codeArea = doc.querySelector('.stage-code .code-fallback') || doc.querySelector('.stage-code .CodeMirror');
check('Code tab initialized with generated html', !!codeArea && (codeArea.value ? codeArea.value === GENERATED : true));
check('code toolbar: file meta shows name · size · lines', /index\.html · .+ · \d+ lines/.test(doc.querySelector('.file-meta').textContent));
doc.querySelector('.copy-file-btn').click();
await wait(40);
check('copy action copies the full file', copiedText === GENERATED);
doc.querySelector('.builder-chat .artifact-card[data-file="index.html"] .artifact-code').click();
await wait(60);
check('artifact Code button opens Code pane with the file', store.state.ui.stagePane === 'code' && doc.querySelector('.code-fallback')?.value === GENERATED);
doc.querySelector('.builder-chat .artifact-card[data-file="index.html"] .artifact-preview').click();
await wait(60);
check('artifact Preview button jumps to Preview', store.state.ui.stagePane === 'preview');

console.log('— builder: <file> tags end-to-end (multi-file) —');
fetchHandler = async (u) => {
  if (u.includes('chat/completions')) {
    return sseResponse([`<file name="index.html">\n<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>Multi</h1></body></html>\n</file>\n<file name="styles.css">\nh1{color:gold}\n</file>`]);
  }
  return null;
};
composerInput.value = 'Split into separate files please';
sendBtn.click();
await wait(600);
const pMulti = store.getRow('projects', project.id);
check('file-tag html saved', pMulti.html.includes('<h1>Multi</h1>'));
check('file-tag css saved into project.files', pMulti.files['styles.css'] === 'h1{color:gold}');
check('preview composes css inline', doc.querySelector('.preview-iframe').srcdoc.includes('h1{color:gold}'));
const fileSelect = doc.querySelector('.file-select');
check('file switcher lists both files', !fileSelect.hidden && fileSelect.options.length === 2);

console.log('— builder: artifact card manual fallback (unapplied message) —');
const conv = store.state.conversations.find((c) => c.mode === 'build' && c.project_id === project.id);
store.addMessage(conv.id, 'assistant', 'Manual tweak:\n```css\nh1{color:neonblue}\n```');
await wait(80);
const cssCard = [...doc.querySelectorAll('.builder-chat .artifact-card[data-file="styles.css"]')].pop();
check('css message renders as artifact card', !!cssCard);
cssCard.querySelector('.artifact-code').click();
await wait(80);
check('card Code action saves css into project.files', store.getRow('projects', project.id).files['styles.css'] === 'h1{color:neonblue}');
check('card Code action opens Code pane on that file', store.state.ui.stagePane === 'code' && doc.querySelector('.file-select').value === 'styles.css');
check('editor shows the css file content', doc.querySelector('.code-fallback').value === 'h1{color:neonblue}');
check('preview composed with the new css', doc.querySelector('.preview-iframe').srcdoc.includes('h1{color:neonblue}'));

console.log('— builder: truncation detection + Continue build —');
fetchHandler = async (u) => {
  if (u.includes('chat/completions')) {
    return sseResponse(['```html\n<!doctype html><html><head><title>Cut</title></head><body><h1>Partial'], 'length');
  }
  return null;
};
doc.querySelector('.stage-tab[data-pane="preview"]').click();
composerInput.value = 'build a big site';
sendBtn.click();
await wait(500);
check('partial code still saved to project', store.getRow('projects', project.id).html.includes('Partial'));
const warnBar = doc.querySelector('.builder-chat .chat-warn');
check('truncation warning visible with reason', !warnBar.hidden && warnBar.textContent.includes('token limit'));
check('build status chip shows cut short', [...doc.querySelectorAll('.build-status')].some((el) => !el.hidden && el.className.includes('bs-warn')));
check('artifact card flagged partial', !!doc.querySelector('.builder-chat .artifact-partial'));
fetchHandler = async (u) => (u.includes('chat/completions')
  ? sseResponse(['```html\n<!doctype html><html><head><title>Finished</title></head><body><h1>Complete</h1></body></html>\n```'])
  : null);
warnBar.querySelector('.chat-warn-continue').click();
await wait(500);
check('Continue build finishes the site', store.getRow('projects', project.id).html.includes('<h1>Complete</h1>'));
check('warning cleared after continue', doc.querySelector('.builder-chat .chat-warn').hidden === true);
check('status chip back to complete', [...doc.querySelectorAll('.build-status')].some((el) => !el.hidden && el.className.includes('bs-ok')));

console.log('— builder: API error handling (no hang, clear message) —');
fetchHandler = async (u) => {
  if (u.includes('chat/completions')) {
    return { ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => ({ error: { message: 'The model `does-not-exist` does not exist' } }) };
  }
  return null;
};
const msgCountBefore = store.state.messages.length;
composerInput.value = 'trigger an error';
sendBtn.click();
await wait(400);
const errBar = doc.querySelector('.builder-chat .chat-error');
check('error banner visible with clear message', !errBar.hidden && errBar.textContent.includes('does not exist'));
check('spinner stopped immediately on error', !sendBtn.classList.contains('stopping'));
check('empty placeholder removed (tombstoned)', store.state.messages.length === msgCountBefore + 1); // only the user msg remains
check('tombstone recorded for sync', store.meta.deleted.some((d) => d.table === 'messages'));
check('typing dots gone', !doc.querySelector('.builder-chat .typing-dots'));
check('build status chip shows failed', [...doc.querySelectorAll('.build-status')].some((el) => !el.hidden && el.className.includes('bs-err')));

// Next send clears the error banner.
fetchHandler = async (u) => (u.includes('chat/completions') ? sseResponse(['No code, just chat.']) : null);
composerInput.value = 'hello again';
sendBtn.click();
await wait(400);
check('error banner cleared on next send', doc.querySelector('.builder-chat .chat-error').hidden === true);
fetchHandler = null;

console.log('— builder: mobile layout behavior —');
mobileMock = true;
store.setUI({ mobileBuilderPane: 'chat' });
window.studio.switchTab('builder');
await wait(80);
check('mobile builder tabs rendered (Chat/Preview/Code)', doc.querySelectorAll('.builder-mobile-tabs .bmt').length === 3);
fetchHandler = async (u) => (u.includes('chat/completions')
  ? sseResponse(['```html\n<!doctype html><html><body><h1>Mobile</h1></body></html>\n```'])
  : null);
const mInput = doc.querySelector('.builder-chat .composer-input');
const mSend = doc.querySelector('.builder-chat .send-btn');
mInput.value = 'mobile build';
mSend.click();
await wait(500);
check('mobile auto-jumps Chat → Preview on completion', store.state.ui.mobileBuilderPane === 'preview');
check('builder data-mobile-pane updated', doc.querySelector('.builder').dataset.mobilePane === 'preview');
doc.querySelector('.bmt[data-pane="code"]').click();
await wait(60);
check('mobile Code pane activates', doc.querySelector('.builder').dataset.mobilePane === 'code');
check('code toolbar reachable on mobile (copy + file switcher)', !!doc.querySelector('.stage-code .code-toolbar .copy-file-btn'));
doc.querySelector('.bmt[data-pane="chat"]').click();
await wait(40);
const mCard = [...doc.querySelectorAll('.builder-chat .artifact-card[data-file="index.html"]')].pop();
mCard.querySelector('.artifact-code').click();
await wait(60);
check('mobile artifact Code action switches to code pane', store.state.ui.mobileBuilderPane === 'code');
mobileMock = false;
fetchHandler = null;
window.studio.switchTab('builder');
await wait(60);

console.log('— code tab: visible files & crash-proof editor —');
const singleProj = store.createProject('Single file', '<!doctype html><html><body><h1>Solo</h1></body></html>');
store.setUI({ projectId: singleProj.id, stagePane: 'code', mobileBuilderPane: 'chat' });
window.studio.switchTab('builder');
await wait(100);
check('file switcher visible even with one file', doc.querySelector('.file-select').hidden === false && doc.querySelector('.file-select').options.length === 1);
check('editor shows the single file source', (doc.querySelector('.code-fallback')?.value || '').includes('<h1>Solo</h1>'));
check('fallback editor has empty-state placeholder', (doc.querySelector('.code-fallback')?.placeholder || '').length > 0);

// A CodeMirror that throws on init must fall back to the plain editor —
// never an empty dark box. ResizeObserver stub exercises the sizing path.
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} };
window.CodeMirror = () => { throw new Error('CM init boom'); };
window.studio.switchTab('builder');
await wait(120);
doc.querySelector('.stage-tab[data-pane="code"]').click();
await wait(120);
const fbAfter = doc.querySelector('.code-editor-host .code-fallback');
check('CodeMirror crash keeps plain editor (no empty box)', !!fbAfter && fbAfter.value.includes('<h1>Solo</h1>'));
check('no broken CodeMirror node left behind', !doc.querySelector('.code-editor-host .CodeMirror'));
delete window.CodeMirror;
const cssText = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8');
check('editor host has desktop min-height', /\.code-editor-host \{[^}]*min-height: 240px/.test(cssText));
check('editor host has mobile min-height', /\.code-editor-host \{ min-height: 55vh; \}/.test(cssText));
const appText = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
check('disruptive storage-full error banner removed', !appText.includes('Could not save locally'));

console.log('— storage: graceful quota handling —');
// Swap in a size-limited localStorage mock (store.js uses the global).
const realLS = globalThis.localStorage;
const lsMap = new Map();
for (let i = 0; i < realLS.length; i++) { const k = realLS.key(i); lsMap.set(k, realLS.getItem(k)); }
let lsLimit = Infinity;
let quotaThrows = 0;
const lsMock = {
  getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => {
    const s = String(v);
    if (s.length > lsLimit) { quotaThrows++; const e = new Error('quota exceeded'); e.name = 'QuotaExceededError'; throw e; }
    lsMap.set(k, s);
  },
  removeItem: (k) => { lsMap.delete(k); },
  clear: () => lsMap.clear(),
  key: (i) => [...lsMap.keys()][i] ?? null,
  get length() { return lsMap.size; },
};
Object.defineProperty(globalThis, 'localStorage', { value: lsMock, configurable: true });

let persistErrorFired = false;
store.on('persist-error', () => { persistErrorFired = true; });
const modes = [];
store.on('persist-mode', (m) => modes.push(m.mode));

// Big OLD project + old chat history, all already synced (clean).
const oldProj = store.createProject('Old big site', '<!doctype html><html><body>' + 'x'.repeat(400000) + '</body></html>');
delete store.meta.dirty.projects[oldProj.id];
const oldConv = store.createConversation({ mode: 'chat', title: 'Old chat' });
for (let i = 0; i < 60; i++) {
  const m = store.addMessage(oldConv.id, 'user', 'old message ' + i + ' ' + 'y'.repeat(2000));
  delete store.meta.dirty.messages[m.id];
}
const dirtyOld = store.addMessage(oldConv.id, 'user', 'unsynced important message'); // must survive level 1
lsLimit = 150000;
store.flushSave();
check('quota hit handled without error event', !persistErrorFired && quotaThrows > 0);
check('storage mode switched to pruned', store.getStorageMode() === 'pruned' && modes.includes('pruned'));
const cached = JSON.parse(lsMap.get('abu-ali-studio:v1'));
const cachedOld = cached.projects.find((p) => p.id === oldProj.id);
const cachedActive = cached.projects.find((p) => p.id === singleProj.id);
check('old clean project pruned in cache only', cachedOld.html === '' && cachedOld._pruned === true);
check('active project fully kept in cache', cachedActive.html.includes('<h1>Solo</h1>'));
check('in-memory state untouched (full old html)', store.getRow('projects', oldProj.id).html.length > 400000);
check('unsynced old message kept at level 1', cached.messages.some((m) => m.id === dirtyOld.id));
check('oldest clean messages trimmed', cached.messages.filter((m) => m.conversation_id === oldConv.id).length < 60);

// Reload semantics: pruned shells must never be pushed over the cloud rows.
store.meta.dirty.projects[oldProj.id] = true; // as if a push was pending
store.load();
const reloadedOld = store.getRow('projects', oldProj.id);
check('reload keeps pruned flag', reloadedOld._pruned === true);
check('reload clears dirty flag on pruned shell', !store.meta.dirty.projects[oldProj.id]);
const { mergeRemote } = await import('../public/js/sync.js');
mergeRemote('projects', [{ id: oldProj.id, name: 'Old big site', html: '<html>RESTORED</html>', files: { 'styles.css': 'a{b:c}' }, updated_at: reloadedOld.updated_at }]);
const refilled = store.getRow('projects', oldProj.id);
check('cloud pull refills pruned project (equal timestamps)', refilled.html === '<html>RESTORED</html>' && !refilled._pruned);

// Total storage failure → in-memory mode, UI keeps working, then recovers.
lsLimit = 5;
store.flushSave();
check('total storage failure → memory mode, no throw', store.getStorageMode() === 'memory');
check('state still fully usable in memory', store.getRow('projects', singleProj.id).html.includes('<h1>Solo</h1>'));
check('still no disruptive error event', !persistErrorFired);
lsLimit = Infinity;
store.flushSave(true);
check('storage recovers to ok mode', store.getStorageMode() === 'ok');
Object.defineProperty(globalThis, 'localStorage', { value: realLS, configurable: true });
store.flushSave(true);
check('real localStorage persisted after recovery', (realLS.getItem('abu-ali-studio:v1') || '').includes('Solo'));

console.log('— images + settings regression —');
store.putRow('images', { id: 'img-test-1', prompt: 'golden falcon', url: 'https://example.com/x.jpg', width: 1024, height: 1024, model: 'flux', seed: 7, status: 'ready', created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
window.studio.switchTab('images');
await wait(60);
check('image card renders', !!doc.querySelector('.img-card[data-id="img-test-1"]'));
check('image insert button present', !!doc.querySelector('.img-insert'));
window.studio.switchTab('settings');
await wait(60);
const keyInput = doc.querySelector('.provider-card[data-provider="groq"] .provider-key');
keyInput.value = 'gsk_test_123';
keyInput.dispatchEvent(new window.Event('change', { bubbles: true }));
check('provider key persists to settings', store.state.settings.keys.groq === 'gsk_test_123');
store.flushSave();
check('localStorage persisted', (window.localStorage.getItem('abu-ali-studio:v1') || '').includes('gsk_test_123'));

console.log('— أبو علي agent: identity, routing & orchestration —');
const agent = await import('../public/js/agent.js');
const aiMod = await import('../public/js/ai.js');
check('agent name is أبو علي', agent.AGENT_NAME === 'أبو علي');
check('Arabic status stages', agent.AGENT_STAGES.planning === 'أبو علي يخطط…' && agent.AGENT_STAGES.thinking === 'أبو علي يفكر…' && agent.AGENT_STAGES.writing === 'أبو علي يكتب…' && agent.AGENT_STAGES.working === 'أبو علي يعمل…' && agent.AGENT_STAGES.editing === 'أبو علي يعدّل…');
check('CHAT_SYSTEM brands أبو علي + Groq primary', aiMod.CHAT_SYSTEM.includes('أبو علي') && /Groq is your primary engine/i.test(aiMod.CHAT_SYSTEM));
check('BUILD_SYSTEM brands أبو علي', aiMod.BUILD_SYSTEM.includes('أبو علي'));
const htmlText = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
check('header/title brand أبو علي', htmlText.includes('أبو علي') && htmlText.includes('Groq Primary'));

check('route: Arabic image → image', agent.routeRequest('ارسم لي صورة قطة', 'chat') === 'image');
check('route: English image → image', agent.routeRequest('draw a logo for my shop', 'chat') === 'image');
check('route: Arabic website → code', agent.routeRequest('ابني موقع portfolio', 'chat') === 'code');
check('route: English website → code', agent.routeRequest('build a landing page', 'chat') === 'code');
check('route: plain question → chat', agent.routeRequest('اشرح لي كيف يشتغل الانترنت', 'chat') === 'chat');
check('route: builder always code', agent.routeRequest('مرحبا', 'build') === 'code');

store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' }, provider: 'auto', model: 'auto' });
check('chat chain leads with Groq', agent.engineChain('chat')[0].provider === 'groq');
check('code chain leads with Gemini', agent.engineChain('code')[0].provider === 'gemini');
check('chains contain only configured providers', agent.engineChain('code').every((e) => store.state.settings.keys[e.provider]));
store.setSettings({ keys: { groq: '', gemini: '', openrouter: '' } });
check('no keys → empty chain (graceful)', agent.engineChain('chat').length === 0);
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } });

// One-time migration to Auto.
store.flushSave();
const savedRaw = realLS.getItem('abu-ali-studio:v1');
const oldData = JSON.parse(savedRaw);
delete oldData.settings.agentV2;
oldData.settings.provider = 'groq'; oldData.settings.model = 'openai/gpt-oss-120b';
oldData.conversations = [{ id: 'c-old', title: 'Old', mode: 'chat', project_id: null, provider: 'gemini', model: 'gemini-3.8-flash', created_at: '2026-01-01', updated_at: '2026-01-01' }];
realLS.setItem('abu-ali-studio:v1', JSON.stringify(oldData));
store.load();
check('migration: default provider → auto', store.state.settings.provider === 'auto');
check('migration: old conversation → auto', store.getRow('conversations', 'c-old')?.provider === 'auto');
realLS.setItem('abu-ali-studio:v1', savedRaw);
store.load();

/** SSE mock that delivers tokens over time so status stages are observable. */
function sseDelayed(chunks, gap = 130) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for (const c of chunks) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`));
        await new Promise((r) => setTimeout(r, gap));
      }
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`));
      controller.enqueue(enc.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: stream };
}
/** Gemini-format SSE mock (candidates → content → parts → text). */
function sseGemini(chunks, finish = 'STOP') {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const t of chunks) controller.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`));
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ finishReason: finish }] })}\n\n`));
      controller.close();
    },
  });
  return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: stream };
}
const statusText = () => doc.querySelector('.chat-main .agent-status-text')?.textContent || '';
const statusHidden = () => doc.querySelector('.chat-main .agent-status')?.hidden;

// Auto chat → Groq answers directly, live status transitions.
const autoConv = store.createConversation({ mode: 'chat', title: 'Agent test', provider: 'auto', model: 'auto' });
store.setUI({ conversationId: autoConv.id });
window.studio.switchTab('chat');
await wait(80);
check('model pill shows أبو علي Auto', (doc.querySelector('.chat-main .model-pill-text')?.textContent || '').includes('أبو علي'));
fetchHandler = async (u) => (u.includes('api.groq.com') && u.includes('chat/completions')
  ? sseDelayed(['مرحبا! أنا أبو علي. ', 'كيف أقدر ', 'أساعدك اليوم؟']) : null);
const cInput = doc.querySelector('.chat-main .composer-input');
const cSend = doc.querySelector('.chat-main .send-btn');
cInput.value = 'مرحبا ابو علي';
cSend.click();
check('status visible on send', statusHidden() === false);
await wait(220);
check('status: أبو علي يكتب… while streaming', statusText().includes('يكتب'));
await wait(600);
check('auto chat answered via Groq', store.state.messages.some((m) => m.conversation_id === autoConv.id && m.content.includes('أنا أبو علي')));
check('status cleared when done', statusHidden() === true);
check('assistant bubble labeled أبو علي', !!doc.querySelector('.chat-main .msg-agent'));

// Image tool: Groq enhances → Pollinations paints → inserted in chat + gallery.
fetchHandler = async (u) => {
  if (u.includes('api.groq.com') && u.includes('chat/completions')) return new Promise((r) => setTimeout(() => r(sseResponse(['cute cat, digital art, vibrant colors'])), 150));
  if (u.includes('pollinations.ai')) return new Promise((r) => setTimeout(() => r({ ok: true, status: 200, headers: { get: (h) => (h === 'Content-Type' ? 'image/png' : '') }, blob: async () => new Blob(['imgdata'], { type: 'image/png' }) }), 260));
  return null;
};
cInput.value = 'ارسم لي صورة قطة';
cSend.click();
check('image: أبو علي يخطط… during enhancement', statusText().includes('يخطط'));
await wait(260);
check('image: أبو علي يعمل… during generation', statusText().includes('يعمل'));
await wait(500);
const imgMsg = store.state.messages.find((m) => m.conversation_id === autoConv.id && m.content.includes('!['));
check('image inserted into chat bubble', !!imgMsg && imgMsg.content.includes('pollinations'));
check('image saved to gallery as ready', store.state.images.some((i) => /cat/i.test(i.prompt) && i.status === 'ready'));
check('image status cleared', statusHidden() === true);

// Graceful fallback: Groq rate-limited → Gemini takes over (no tokens yet).
fetchHandler = async (u) => {
  if (u.includes('api.groq.com')) return { ok: false, status: 429, headers: { get: () => 'application/json' }, json: async () => ({ error: { message: 'rate limited' } }) };
  if (u.includes('generativelanguage.googleapis.com')) return sseGemini(['إجابة من المحرك البديل ✓']);
  return null;
};
cInput.value = 'سؤال سريع ثاني';
cSend.click();
await wait(500);
check('fallback answered via Gemini after Groq 429', store.state.messages.some((m) => m.conversation_id === autoConv.id && m.content.includes('المحرك البديل')));
check('no error banner after successful fallback', doc.querySelector('.chat-main .chat-error').hidden === true);

// Chat-mode code tool: creates a project, saves artifacts, offers Preview/Code cards.
fetchHandler = async (u) => {
  if (u.includes('api.groq.com') && u.includes('chat/completions')) return sseResponse(['build brief: a portfolio page']); // planning
  if (u.includes('generativelanguage.googleapis.com')) return sseGemini(['```html\n<!doctype html><html><body><h1>Agent Portfolio</h1></body></html>\n```']);
  return null;
};
cInput.value = 'ابني موقع portfolio شخصي';
cSend.click();
await wait(600);
const codeConv = store.getRow('conversations', autoConv.id);
check('chat code tool created a project', !!codeConv.project_id && !!store.getRow('projects', codeConv.project_id));
check('chat code tool saved the html', store.getRow('projects', codeConv.project_id)?.html.includes('Agent Portfolio'));
check('chat code tool renders artifact card', !!doc.querySelector('.chat-main .artifact-card[data-file="index.html"]'));
// Card Preview action opens the Builder on that project.
const previewCardBtn = doc.querySelector('.chat-main .artifact-card[data-file="index.html"] .artifact-preview');
if (previewCardBtn) previewCardBtn.click();
await wait(100);
check('card Preview opens Builder with the project', store.state.ui.tab === 'builder' && store.state.ui.projectId === codeConv.project_id);

// Builder in Auto mode uses the code chain (Gemini) and still auto-populates.
store.setUI({ stagePane: 'preview', mobileBuilderPane: 'chat' });
window.studio.switchTab('builder');
await wait(80);
const bConv = store.state.conversations.find((c) => c.mode === 'build' && c.project_id === store.state.ui.projectId);
if (bConv) store.patchRow('conversations', bConv.id, { provider: 'auto', model: 'auto' });
window.studio.switchTab('builder');
await wait(80);
fetchHandler = async (u) => {
  if (u.includes('api.groq.com') && u.includes('chat/completions')) return sseResponse(['enhanced build brief']);
  if (u.includes('generativelanguage.googleapis.com')) return sseGemini(['```html\n<!doctype html><html><body><h1>Auto Builder Site</h1></body></html>\n```']);
  return null;
};
const bInput = doc.querySelector('.builder-chat .composer-input');
const bSend = doc.querySelector('.builder-chat .send-btn');
bInput.value = 'build a hello site';
bSend.click();
await wait(700);
check('auto builder populated via Gemini code chain', store.getRow('projects', store.state.ui.projectId)?.html.includes('Auto Builder Site'));
check('auto builder preview rendered', doc.querySelector('.preview-iframe')?.srcdoc.includes('Auto Builder Site'));
fetchHandler = null;

console.log('— أبو علي modular toolset: pure helpers —');
const tools = await import('../public/js/tools.js');
check('TOOLS registry has all 6 tools', ['patch_code', 'fix_preview_error', 'read_url', 'memory_store', 'github_tool', 'vision_to_ui'].every((id) => tools.TOOLS[id]));
check('new Arabic status stages exist', agent.AGENT_STAGES.inspecting === 'أبو علي يفحص…' && agent.AGENT_STAGES.searching === 'أبو علي يبحث…' && agent.AGENT_STAGES.syncing === 'أبو علي يزامن…' && agent.AGENT_STAGES.analyzing === 'أبو علي يحلل الصورة…');

// patch_code helpers
const pFiles = { 'index.html': '<html><body><h1 style="color:red">Hi</h1><p>keep</p></body></html>' };
const pRes = tools.applyPatches(pFiles, [{ file: 'index.html', search: 'color:red', replace: 'color:blue' }]);
check('applyPatches: targeted replace', pRes.files['index.html'].includes('color:blue') && pRes.applied.length === 1);
check('applyPatches: preserves everything else', pRes.files['index.html'].includes('<p>keep</p>') && pRes.files['index.html'].includes('Hi</h1>'));
const pMiss = tools.applyPatches(pFiles, [{ file: 'index.html', search: 'NOPE', replace: 'x' }]);
check('applyPatches: reports missed targets', pMiss.missed.length === 1 && pMiss.applied.length === 0);
check('parsePatchResponse: raw JSON', tools.parsePatchResponse('[{"file":"index.html","search":"a","replace":"b"}]').length === 1);
check('parsePatchResponse: fenced JSON', tools.parsePatchResponse('```json\n[{"file":"x","search":"a","replace":"b"}]\n```').length === 1);
check('parsePatchResponse: {patches:[]} wrapper', tools.parsePatchResponse('{"patches":[{"file":"x","search":"a","replace":"b"}]}').length === 1);
check('parsePatchResponse: garbage → []', tools.parsePatchResponse('sorry, no patches').length === 0);

// read_url helpers
check('extractUrls: finds + dedupes', tools.extractUrls('see https://a.test and https://a.test plus https://b.test').length === 2);
const readable = tools.extractReadableText('<html><head><title>T</title></head><body><nav>menu</nav><main><p>Real content here</p></main><script>evil()</script></body></html>');
check('extractReadableText: strips chrome/scripts', readable.text.includes('Real content') && !readable.text.includes('evil()') && !readable.text.includes('menu') && readable.title === 'T');

// fix_preview_error helper
const nErr = tools.normalizePreviewError({ message: 'x is not defined', lineno: 3, colno: 5, source: 'app.js' });
check('normalizePreviewError: shape + signature', nErr.message.includes('x is not defined') && nErr.line === 3 && typeof nErr.signature === 'string');

// memory helpers
store.setSettings({ memories: [] });
tools.remember({ kind: 'preference', text: 'always use dark theme', projectId: null });
tools.remember({ kind: 'preference', text: 'always use dark theme', projectId: null });
check('remember: dedupes', store.state.settings.memories.length === 1);
tools.remember({ kind: 'rule', text: 'project rule', projectId: 'p1' });
check('recallMemories: global + project scoped', tools.recallMemories({ projectId: 'p1' }).length === 2 && tools.recallMemories({ projectId: 'p2' }).length === 1);
check('detectPreferences: explicit remember', tools.detectPreferences('remember: use gold accents').some((p) => /gold/.test(p.text)));
check('detectGithubAction: push/read/list', tools.detectGithubAction('push to github') === 'push' && tools.detectGithubAction('read the repo files') === 'read' && tools.detectGithubAction('show repo structure') === 'list');
check('isLocalizedEdit: tweak vs full build', agent.isLocalizedEdit('change the header color') === true && agent.isLocalizedEdit('build a new website') === false);

console.log('— أبو علي modular toolset: tool execution (mocked) —');
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } });

// patch_code tool (Gemini engine returns JSON patches)
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com')
  ? sseGemini([JSON.stringify([{ file: 'index.html', search: 'color:red', replace: 'color:blue' }])]) : null);
const pcOk = await tools.patchCodeTool({ request: 'change color to blue', files: pFiles, onStatus: () => {} });
check('patch_code tool applies patch', pcOk.ok && pcOk.files['index.html'].includes('color:blue'));
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com')
  ? sseGemini([JSON.stringify([{ file: 'index.html', search: 'MISSING', replace: 'x' }])]) : null);
const pcFb = await tools.patchCodeTool({ request: 'change something', files: pFiles, onStatus: () => {} });
check('patch_code tool falls back when unmatched', pcFb.ok === false && pcFb.fallback === true);

// fix_preview_error tool
const fixStages = [];
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com')
  ? sseGemini([JSON.stringify([{ file: 'index.html', search: 'brokenFn()', replace: 'fixedFn()' }])]) : null);
const fx = await tools.fixPreviewErrorTool({ error: { message: 'brokenFn is not defined' }, files: { 'index.html': '<script>brokenFn()</script>' }, onStatus: (s) => fixStages.push(s) });
check('fix_preview_error patches the bug', fx.ok && fx.files['index.html'].includes('fixedFn()'));
check('fix_preview_error status inspecting → editing', fixStages.includes('inspecting') && fixStages.includes('editing'));

// read_url tool
fetchHandler = async (u) => (u === 'https://example.com/docs'
  ? { ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => '<html><head><title>Docs</title></head><body><nav>menu</nav><main><p>Hello docs content</p></main></body></html>' } : null);
const ru = await tools.readUrlTool({ url: 'https://example.com/docs', onStatus: () => {} });
check('read_url extracts clean text + title', ru.ok && ru.text.includes('Hello docs content') && ru.title === 'Docs');
fetchHandler = async (u) => {
  if (u === 'https://blocked.test') throw new TypeError('Failed to fetch');
  if (u.startsWith('https://r.jina.ai/')) return { ok: true, status: 200, headers: { get: () => 'text/plain' }, text: async () => 'Reader fallback text' };
  return null;
};
const ruFb = await tools.readUrlTool({ url: 'https://blocked.test', onStatus: () => {} });
check('read_url reader-proxy fallback', ruFb.ok && ruFb.via === 'reader' && ruFb.text.includes('Reader fallback'));
fetchHandler = async () => { throw new TypeError('offline'); };
const ruOff = await tools.readUrlTool({ url: 'https://x.test', onStatus: () => {} });
check('read_url graceful when offline', ruOff.ok === false);

// memory_store tool
store.setSettings({ memories: [] });
await tools.memoryTool({ request: 'remember: always use dark theme with gold', projectId: null, onStatus: () => {} });
check('memory_store auto-saves preference', (store.state.settings.memories || []).some((m) => /dark theme/.test(m.text)));
const memRecall = await tools.memoryTool({ request: 'build a page', projectId: null, onStatus: () => {} });
check('memory_store recalls into system suffix', memRecall.systemSuffix.includes('dark theme'));

// github_tool
store.setSettings({ github: { token: 'ghp_test', owner: 'testuser', autoPush: false, privateRepos: true } });
const ghProj = store.createProject('GH Project', '<html>x</html>');
store.patchRow('projects', ghProj.id, { github_repo: 'testuser/myrepo' });
fetchHandler = async (u, opts) => {
  if (u.includes('/contents/index.html') && opts?.method === 'PUT') return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: { sha: 'new' } }) };
  if (u.includes('/contents/index.html')) return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ type: 'file', path: 'index.html', encoding: 'base64', content: btoa('<html>GH</html>'), sha: 'old' }) };
  if (u.includes('/git/trees/')) return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ tree: [{ path: 'index.html', type: 'blob' }, { path: 'styles.css', type: 'blob' }] }) };
  if (/\/repos\/testuser\/myrepo(\?|$)/.test(u)) return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ name: 'myrepo', full_name: 'testuser/myrepo', default_branch: 'main', owner: { login: 'testuser' }, html_url: 'https://github.com/testuser/myrepo' }) };
  return null;
};
const ghRead = await tools.githubTool({ action: 'read', project: store.getRow('projects', ghProj.id), path: 'index.html', onStatus: () => {} });
check('github_tool reads a repo file', ghRead.ok && ghRead.file.content.includes('GH'));
const ghList = await tools.githubTool({ action: 'list', project: store.getRow('projects', ghProj.id), onStatus: () => {} });
check('github_tool lists repo structure', ghList.ok && ghList.tree.length === 2);
const ghPush = await tools.githubTool({ action: 'push', project: store.getRow('projects', ghProj.id), onStatus: () => {} });
check('github_tool pushes the project', ghPush.ok && ghPush.action === 'push' && ghPush.url.includes('github.com'));
store.setSettings({ github: { token: '', owner: '', autoPush: false, privateRepos: true } });
const ghNo = await tools.githubTool({ action: 'read', project: null, onStatus: () => {} });
check('github_tool graceful without token', ghNo.ok === false && ghNo.error === 'NO_TOKEN');

// vision_to_ui tool
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } });
const vStages = [];
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com') && u.includes(':generateContent')
  ? { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Layout: hero + grid. Palette: #0e121b, gold #f6c945. Font: Inter.' }] } }] }) } : null);
const dataUrl = 'data:image/png;base64,' + btoa('fakepng');
const vu = await tools.visionToUiTool({ imageDataUrl: dataUrl, request: 'recreate this', onStatus: (s) => vStages.push(s) });
check('vision_to_ui produces a build brief', vu.ok && vu.brief.includes('Palette'));
check('vision_to_ui status analyzing → working', vStages.includes('analyzing') && vStages.includes('working'));
store.setSettings({ keys: { groq: '', gemini: '', openrouter: '' } });
const vuNo = await tools.visionToUiTool({ imageDataUrl: dataUrl, onStatus: () => {} });
check('vision_to_ui graceful without a vision model', vuNo.ok === false && vuNo.error === 'NO_VISION');

console.log('— أبو علي tool selection & orchestrator integration —');
// Heuristic selection (Groq planner skipped when no Groq key).
const selUrl = await agent.selectTools({ request: 'read https://example.com then build a site', mode: 'chat', hasContent: false });
check('selectTools: URL → read_url', selUrl.tools.includes('read_url'));
const selVis = await agent.selectTools({ request: 'recreate this', mode: 'build', attachment: dataUrl, hasContent: false });
check('selectTools: attachment → vision_to_ui', selVis.tools.includes('vision_to_ui'));
const selGh = await agent.selectTools({ request: 'push to github', mode: 'build', hasContent: true });
check('selectTools: github push detected', selGh.tools.includes('github_tool') && selGh.githubAction === 'push');
const selPatch = await agent.selectTools({ request: 'change the header color to blue', mode: 'build', hasContent: true });
check('selectTools: localized edit → patch_code', selPatch.tools.includes('patch_code') && selPatch.patch === true);
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } });

// Full Builder integration: localized edit in Auto mode → surgical patch (no rewrite).
const patchProj = store.createProject('Patch Site', '<html><body><h1 style="color:red">Title</h1><p>keep me</p></body></html>');
store.setUI({ projectId: patchProj.id, stagePane: 'preview', mobileBuilderPane: 'chat' });
window.studio.switchTab('builder');
await wait(60);
const pbConv = store.state.conversations.find((c) => c.mode === 'build' && c.project_id === patchProj.id);
store.patchRow('conversations', pbConv.id, { provider: 'auto', model: 'auto' });
window.studio.switchTab('builder');
await wait(60);
fetchHandler = async (u) => {
  if (u.includes('api.groq.com')) return sseResponse([JSON.stringify({ tools: ['patch_code', 'memory_store'], patch: true, github_action: null })]);
  if (u.includes('generativelanguage.googleapis.com')) return sseGemini([JSON.stringify([{ file: 'index.html', search: 'color:red', replace: 'color:blue' }])]);
  return null;
};
const pInput = doc.querySelector('.builder-chat .composer-input');
const pSend = doc.querySelector('.builder-chat .send-btn');
pInput.value = 'change the title color to blue';
pSend.click();
await wait(600);
const patched = store.getRow('projects', patchProj.id);
check('Builder localized edit uses surgical patch', patched.html.includes('color:blue'));
check('surgical patch preserved other content', patched.html.includes('<p>keep me</p>'));
check('patch confirmation message in chat', store.state.messages.some((m) => m.conversation_id === pbConv.id && /عدّلت المشروع بدقة/.test(m.content)));

// Builder preview error capture + one-tap repair.
const repairProj = store.createProject('Repair Site', '<html><body><script>brokenFn()</script></body></html>');
store.setUI({ projectId: repairProj.id, stagePane: 'preview', mobileBuilderPane: 'preview' });
window.studio.switchTab('builder');
await wait(80);
const bif = doc.querySelector('.preview-iframe');
const evt = new window.MessageEvent('message', { data: { __abuAliPreview: 'error', message: 'brokenFn is not defined', source: 'index.html', lineno: 1, colno: 1, stack: '' }, source: bif.contentWindow });
window.dispatchEvent(evt);
await wait(40);
check('preview runtime error shows repair banner', doc.querySelector('.preview-repair').hidden === false);
check('repair banner shows the error message', doc.querySelector('.preview-repair-text').textContent.includes('brokenFn'));
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com')
  ? sseGemini([JSON.stringify([{ file: 'index.html', search: 'brokenFn()', replace: 'fixedFn()' }])]) : null);
doc.querySelector('.preview-repair-fix').click();
await wait(300);
check('one-tap repair patches the project', store.getRow('projects', repairProj.id).html.includes('fixedFn()'));
check('repair banner hidden after successful fix', doc.querySelector('.preview-repair').hidden === true);
fetchHandler = null;

// Cleanup test rows.
store.removeRow('images', 'img-test-1', { silent: true });
store.deleteProject(project.id);

console.log(failures ? `\nSMOKE FAILED (${failures} failures)` : '\nSMOKE PASSED ✅');
process.exit(failures ? 1 : 0);
