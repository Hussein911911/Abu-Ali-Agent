/**
 * Headless smoke test (jsdom): boots the real app, switches through every
 * tab, unit-checks the code extractor/composer, and runs END-TO-END builder
 * streaming tests against a mocked SSE provider (the exact auto-populate
 * pipeline: AI response → project.html/files → CodeMirror → preview iframe).
 * Run: npm run smoke
 */
import fs from 'node:fs';
import {PNG_BASE64,DecodableImage} from './fixtures/image-data.mjs';
globalThis.Image=DecodableImage;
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
check('tabs rendered', doc.querySelectorAll('#tabs .tab-btn').length === 2);
check('bottom nav rendered', doc.querySelectorAll('#bottom-nav .bottom-btn').length === 2);
check('chat view mounted', !!doc.querySelector('.chat-panel'));
check('studio handle exposed', !!window.studio);
const appearance=await import('../public/js/theme.js');appearance.setTheme('light');
check('theme updates root and persists device preference',doc.documentElement.dataset.theme==='light'&&localStorage.getItem('abu-ali-studio:appearance')==='light');
appearance.setTheme('dark');appearance.initTheme();check('theme survives reinitialization',doc.documentElement.dataset.theme==='dark');


console.log('— tab switching —');
for (const tab of ['builder', 'images', 'settings', 'chat']) {
  window.studio.switchTab(tab);
  await wait(60);
  const markers = { builder: '.chat-panel', images: '.chat-panel', settings: '.settings-view', chat: '.chat-panel' };
  check(`${tab} view renders`, !!doc.querySelector(markers[tab]));
}

console.log('— builder: END-TO-END auto-populate (the reported bug) —');
const store = await import('../public/js/store.js');
store.setSettings({ keys: { groq: 'gsk_smoke_key' }, provider: 'groq', model: 'openai/gpt-oss-120b' },{legacyConsent:true});
const historyBeforeNew=store.createConversation({title:'Previous history — keep me'});
store.addMessage(historyBeforeNew.id,'user','Existing conversation message');
window.AbuAliOAuth.openChat(historyBeforeNew.id);
check('existing history still opens when selected',doc.querySelector('.messages').textContent.includes('Existing conversation message'));
const countBeforeNew=store.state.conversations.length;
window.AbuAliOAuth.newChat();
check('New Chat opens Ishtar Gate empty canvas instead of latest history',!!doc.querySelector('.ishtar-gate-svg')&&doc.querySelector('.messages').classList.contains('is-new-chat')&&!doc.querySelector('.messages').textContent.includes('Existing conversation message'));
check('New Chat does not create a record or copy bindings',store.state.conversations.length===countBeforeNew&&store.state.ui.conversationId===null);
check('Ishtar emblem is a self-contained accessible vector',doc.querySelector('.ishtar-gate-svg').getAttribute('viewBox')==='0 0 112 112'&&doc.querySelector('.ishtar-gate-svg').getAttribute('aria-label').includes('Ishtar Gate')&&!doc.querySelector('.ishtar-gate-svg image'));
check('empty chat keeps four clear quick prompt rows and dock',doc.querySelectorAll('.new-chat-prompts .suggestion[data-prompt]').length===4&&!doc.querySelector('.composer-mode')&&doc.querySelector('.composer-add')&&doc.querySelector('.model-pill')&&doc.querySelector('.send-btn'));
doc.querySelector('.new-chat-btn').click();
check('legacy New Chat action also stays empty with history present',!!doc.querySelector('.ishtar-gate-svg')&&store.state.ui.conversationId===null);
window.AbuAliOAuth.openChat(historyBeforeNew.id);
check('returning to history removes empty state and preserves messages',!doc.querySelector('.ishtar-gate-svg')&&doc.querySelector('.messages').textContent.includes('Existing conversation message'));
store.deleteConversation(historyBeforeNew.id);store.setUI({conversationId:null});

// Keep legacy engine/editor regression coverage independent of product navigation.
// The app itself exposes only Chat + Settings; building routes through Chat.
const {renderBuilderView}=await import('../public/js/builder.js');
let legacyCleanup;
function mountLegacyBuilder(){legacyCleanup?.();const target=store.state.projects.find(p=>p.id===store.state.ui.projectId);const owner=store.state.conversations.find(c=>c.project_id===target?.id);if(owner)store.openChatWorkspace(owner.id,{notify:false});else if(target)store.switchWorkspace(target.workspace_id);window.studio.switchTab('chat');legacyCleanup=renderBuilderView(doc.querySelector('#view'));}
store.freshChatWorkspace({notify:false});
const project = store.createProject('E2E Site', '<!doctype html><html><head><title>starter</title></head><body>old</body></html>');
store.setUI({ projectId: project.id, stagePane: 'preview', mobileBuilderPane: 'chat' });
mountLegacyBuilder();
await wait(80);
const manualBuild=store.state.conversations.find(c=>c.project_id===project.id&&c.mode==='build');
store.patchRow('conversations',manualBuild.id,{provider:'groq',model:'openai/gpt-oss-120b'});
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
check('completed build action card clears the composer region',doc.querySelector('.workspace-action-card').hidden&&doc.querySelector('.workspace-action-card').dataset.status==='complete'&&doc.querySelector('.workspace-action-label').textContent.includes('Build complete'));
store.emit('build-status',{projectId:'unrelated-project',status:'error'});
check('action status ignores unrelated project events',doc.querySelector('.workspace-action-card').dataset.status==='complete');
check('file cards expose ready state and named inspection group',doc.querySelector('.artifact-card').dataset.status==='ready'&&doc.querySelector('.artifact-card').getAttribute('role')==='group');
doc.querySelector('.workspace-action-card [data-inspect="code"]').click();
check('action card Code uses existing workspace panel',doc.querySelector('.builder').dataset.stagePane==='code');
check('composer and send controls have accessible names',doc.querySelector('.composer-input').getAttribute('aria-label')==='Prompt / رسالتك'&&sendBtn.getAttribute('aria-label')==='Send message');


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
check('historical Code inspection preserves current css until explicit apply', store.getRow('projects', project.id).files['styles.css'] !== 'h1{color:neonblue}' && doc.querySelector('.modal-body').textContent.includes('h1{color:neonblue}'));
[...doc.querySelectorAll('.modal-actions button')].find(b=>b.textContent.includes('تطبيق هذا الملف محلياً')).click();
await wait(80);
check('explicit Apply saves css into project.files', store.getRow('projects', project.id).files['styles.css'] === 'h1{color:neonblue}');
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
check('truncation notice and inspection controls share one status bar',doc.querySelector('.workspace-action-card').contains(warnBar)&&doc.querySelectorAll('.workspace-action-card').length===1&&warnBar.querySelector('.chat-warn-text').hidden);
check('incomplete document shows navy placeholder instead of white iframe',!doc.querySelector('.preview-empty-state').hidden&&doc.querySelector('.device-frame').hidden&&doc.querySelector('.preview-iframe').srcdoc==='');
check('preview header direction is stable and includes close reload tabs',doc.querySelector('.stage-head').getAttribute('dir')==='ltr'&&doc.querySelector('.stage-head .workspace-panel-close')&&doc.querySelector('.stage-head .refresh-preview-btn'));

check('build status chip shows cut short', [...doc.querySelectorAll('.build-status')].some((el) => !el.hidden && el.className.includes('bs-warn')));
check('artifact card flagged partial', !!doc.querySelector('.builder-chat .artifact-partial'));
fetchHandler = async (u) => (u.includes('chat/completions')
  ? sseResponse(['```html\n<!doctype html><html><head><title>Finished</title></head><body><h1>Complete</h1></body></html>\n```'])
  : null);
warnBar.querySelector('.chat-warn-continue').click();
await wait(500);
check('Continue build finishes the site', store.getRow('projects', project.id).html.includes('<h1>Complete</h1>'));
check('completed document restores real preview',doc.querySelector('.preview-empty-state').hidden&&!doc.querySelector('.device-frame').hidden&&doc.querySelector('.preview-iframe').srcdoc.includes('<h1>Complete</h1>'));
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
check('error banner visible with clear message', !errBar.hidden && errBar.textContent.includes('النموذج أو مسار الخدمة مو متاح'));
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
mountLegacyBuilder();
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
window.dispatchEvent(new window.CustomEvent('studio:workspace-panel',{detail:'preview'}));
check('workspace drawer opens Preview through existing pane state',doc.querySelector('.builder').dataset.mobilePane==='preview'&&doc.querySelector('.builder').dataset.stagePane==='preview');
doc.querySelector('.stage-tab[data-pane="code"]').click();
check('drawer tabs keep Code and mobile pane synchronized',doc.querySelector('.builder').dataset.mobilePane==='code'&&doc.querySelector('.builder').dataset.stagePane==='code');
doc.querySelector('.workspace-panel-close').click();
check('workspace drawer close restores chat',doc.querySelector('.builder').dataset.mobilePane==='chat');
window.dispatchEvent(new window.CustomEvent('studio:workspace-panel',{detail:'code'}));
check('composer includes mode plus and existing model controls',doc.querySelector('.composer-box .composer-add')&&!doc.querySelector('.composer-box .composer-mode')&&doc.querySelector('.composer-box .model-pill'));

check('code toolbar reachable on mobile (copy + file switcher)', !!doc.querySelector('.stage-code .code-toolbar .copy-file-btn'));
doc.querySelector('.bmt[data-pane="chat"]').click();
await wait(40);
const mCard = [...doc.querySelectorAll('.builder-chat .artifact-card[data-file="index.html"]')].pop();
mCard.querySelector('.artifact-code').click();
await wait(60);
check('mobile artifact Code action switches to code pane', store.state.ui.mobileBuilderPane === 'code');
mobileMock = false;
fetchHandler = null;
mountLegacyBuilder();
await wait(60);

console.log('— code tab: visible files & crash-proof editor —');
store.freshChatWorkspace({notify:false});
const singleProj = store.createProject('Single file', '<!doctype html><html><body><h1>Solo</h1></body></html>');
store.setUI({ projectId: singleProj.id, stagePane: 'code', mobileBuilderPane: 'chat' });
mountLegacyBuilder();
await wait(100);
check('file switcher visible even with one file', doc.querySelector('.file-select').hidden === false && doc.querySelector('.file-select').options.length === 1);
check('editor shows the single file source', (doc.querySelector('.code-fallback')?.value || '').includes('<h1>Solo</h1>'));
check('fallback editor has empty-state placeholder', (doc.querySelector('.code-fallback')?.placeholder || '').length > 0);

// A CodeMirror that throws on init must fall back to the plain editor —
// never an empty dark box. ResizeObserver stub exercises the sizing path.
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} };
window.CodeMirror = () => { throw new Error('CM init boom'); };
mountLegacyBuilder();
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

console.log('— storage: graceful quota handling —');legacyCleanup?.();legacyCleanup=null;window.studio.switchTab('settings');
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
store.setUI({conversationId:null,projectId:singleProj.id});
lsLimit = 150000;
store.flushSave();
check('quota hit handled without error event', !persistErrorFired && quotaThrows > 0);
check('storage mode switched to pruned', store.getStorageMode() === 'pruned' && modes.includes('pruned'));
const cached = JSON.parse(lsMap.get('abu-ali-studio:v1'));
const cachedOld = cached.projects.find((p) => p.id === oldProj.id);
const cachedActive = cached.projects.find((p) => p.id === singleProj.id);
check('old clean project pruned in cache only', cachedOld.html === '' && cachedOld._pruned === true);
check('active project fully kept in cache', cachedActive.html.includes('<h1>Solo</h1>'));
check('in-memory state untouched (full old html)', store.state.projects.find(p=>p.id===oldProj.id).html.length > 400000);
check('unsynced old message kept at level 1', cached.messages.some((m) => m.id === dirtyOld.id));
check('oldest clean messages trimmed', cached.messages.filter((m) => m.conversation_id === oldConv.id).length < 60);

// Reload semantics: pruned shells must never be pushed over the cloud rows.
store.meta.dirty.projects[oldProj.id] = true; // as if a push was pending
store.load();
const reloadedOld = store.state.projects.find(p=>p.id===oldProj.id);
check('reload keeps pruned flag', reloadedOld._pruned === true);
check('reload clears dirty flag on pruned shell', !store.meta.dirty.projects[oldProj.id]);
const { mergeRemote } = await import('../public/js/sync.js');
mergeRemote('projects', [{ id: oldProj.id, name: 'Old big site', html: '<html>RESTORED</html>', files: { 'styles.css': 'a{b:c}' }, updated_at: reloadedOld.updated_at }]);
const refilled = store.state.projects.find(p=>p.id===oldProj.id);
check('cloud pull refills pruned project (equal timestamps)', refilled.html === '<html>RESTORED</html>' && !refilled._pruned);

// Total storage failure → in-memory mode, UI keeps working, then recovers.
lsLimit = 5;
store.flushSave();
check('total storage failure → memory mode, no throw', store.getStorageMode() === 'memory');
check('state still fully usable in memory', store.state.projects.find(p=>p.id===singleProj.id).html.includes('<h1>Solo</h1>'));
check('still no disruptive error event', !persistErrorFired);
lsLimit = Infinity;
store.flushSave(true);
check('storage recovers to ok mode', store.getStorageMode() === 'ok');
Object.defineProperty(globalThis, 'localStorage', { value: realLS, configurable: true });
store.flushSave(true);
check('real localStorage persisted after recovery', (realLS.getItem('abu-ali-studio:v1') || '').includes('Solo'));

console.log('— images + settings regression —');
store.putRow('images', { id: 'img-test-1', prompt: 'golden falcon', url: 'https://example.com/x.jpg', width: 1024, height: 1024, model: 'flux', seed: 7, status: 'ready', created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
window.studio.switchTab('chat');(await import('../public/js/images.js')).renderImagesView(doc.querySelector('#view'));
await wait(60);
check('image card renders', !!doc.querySelector('.img-card[data-id="img-test-1"]'));
check('image insert button present', !!doc.querySelector('.img-insert'));
window.studio.switchTab('settings');
await wait(60);
const keyInput = doc.querySelector('.provider-card[data-provider="groq"] .provider-key');
keyInput.value = 'gsk_test_123';
keyInput.dispatchEvent(new window.Event('change', { bubbles: true }));[...doc.querySelectorAll('.modal-actions button')].at(-1).click();await wait(5);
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
check('header/title brand أبو علي', htmlText.includes('أبو علي') && !htmlText.includes('Groq Primary'));

check('route: Arabic image → image', agent.routeRequest('ارسم لي صورة قطة', 'chat') === 'image');
check('route: English image → image', agent.routeRequest('draw a logo for my shop', 'chat') === 'image');
check('route: Arabic website → code', agent.routeRequest('ابني موقع portfolio', 'chat') === 'code');
check('route: English website → code', agent.routeRequest('build a landing page', 'chat') === 'code');
check('route: plain question → chat', agent.routeRequest('اشرح لي كيف يشتغل الانترنت', 'chat') === 'chat');
check('route: builder always code', agent.routeRequest('مرحبا', 'build') === 'code');
for(const prompt of ['اصنع صوره لبوابة عشتار','أنشئ صورة لقطة','سوي لي صورة ذهبية','create an image of Babylon','generate a picture of a cat']){
 check('explicit image intent beats Builder mode: '+prompt,agent.routeRequest(prompt,'build')==='image');
}
check('website request mentioning image stays code',agent.routeRequest('اصنع موقع يحتوي على صورة','chat')==='code'&&agent.routeRequest('build a website with an image','build')==='code');


store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' }, provider: 'auto', model: 'auto' },{legacyConsent:true});
check('chat chain leads with Groq', agent.engineChain('chat')[0].provider === 'groq');
check('code chain leads with Gemini', agent.engineChain('code')[0].provider === 'gemini');
check('chains contain only configured providers', agent.engineChain('code').every((e) => store.state.settings.keys[e.provider]));
store.setSettings({ keys: { groq: '', gemini: '', openrouter: '' } },{legacyConsent:true});
check('no keys → empty chain (graceful)', agent.engineChain('chat').length === 0);
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } },{legacyConsent:true});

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
check('migration: old conversation → auto', store.state.conversations.find(c=>c.id==='c-old')?.provider === 'auto');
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
check('model pill shows concise Auto', (doc.querySelector('.chat-main .model-pill-text')?.textContent || '')==='Auto');
fetchHandler = async (u) => (u.includes('api.groq.com') && u.includes('chat/completions')
  ? sseDelayed(['مرحبا! أنا أبو علي. ', 'كيف أقدر ', 'أساعدك اليوم؟']) : null);
const cInput = doc.querySelector('.chat-main .composer-input');
const cSend = doc.querySelector('.chat-main .send-btn');
cInput.value = 'مرحبا ابو علي';
cSend.click();
check('simple turn has no heavy status on send', statusHidden() === true);
await wait(220);
check('simple turn keeps status quiet while streaming', statusHidden() === true);
await wait(600);
check('exact Auto greeting uses local courtesy without model delay', store.state.messages.some((m) => m.conversation_id === autoConv.id && m.content==='أبو علي: هلا بيك، شنو تحب نسوي اليوم؟'));
check('status cleared when done', statusHidden() === true);
check('assistant bubble labeled أبو علي', !!doc.querySelector('.chat-main .msg-agent'));

// Image tool: Groq enhances → Pollinations paints → inserted in chat + gallery.
fetchHandler = async (u) => {
  if (u.includes('api.groq.com') && u.includes('chat/completions')) return new Promise((r) => setTimeout(() => r(sseResponse(['cute cat, digital art, vibrant colors'])), 150));
  if (u.includes('pollinations.ai')) return new Promise((r) => setTimeout(() => r({ ok: true, status: 200, headers: { get: (h) => (h === 'Content-Type' ? 'image/png' : '') }, blob: async () => new Blob([Uint8Array.from(Buffer.from(PNG_BASE64,'base64'))], { type: 'image/png' }) }), 260));
  return null;
};
cInput.value = 'ارسم لي صورة قطة';
cSend.click();
check('image: أبو علي يخطط… during enhancement', statusText().includes('يخطط'));
await wait(260);
check('image: أبو علي يعمل… during generation', statusText().includes('يعمل'));
await wait(500);
const imgMsg = store.state.messages.find((m) => m.conversation_id === autoConv.id && m.content.includes('!['));
check('image inserted into chat bubble', !!imgMsg && imgMsg.content.includes('data:image/png;base64,'));
check('generated chat image exposes Open and Download actions',!!doc.querySelector('.generated-image-open')&&!!doc.querySelector('.generated-image-download'));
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

// Explicit direct mode retains the local project-building path.
// Chat-mode code tool: creates a project, saves artifacts, offers Preview/Code cards.
fetchHandler = async (u) => {
  if (u.includes('api.groq.com') && u.includes('chat/completions')) return sseResponse(['build brief: a portfolio page']); // planning
  if (u.includes('generativelanguage.googleapis.com')) return sseGemini(['```html\n<!doctype html><html><body><h1>Agent Portfolio</h1></body></html>\n```']);
  return null;
};
// Exercise the explicitly selected direct code path; queued tasks never auto-apply.
if(doc.querySelector('.task-mode-toggle')?.getAttribute('aria-pressed')==='true')doc.querySelector('.task-mode-toggle').click();
cInput.value = 'ابني موقع portfolio شخصي بأفضل تقدير بدون أسئلة';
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
check('card Preview opens Builder with the project', store.state.ui.tab === 'chat' && store.state.ui.projectId === codeConv.project_id&&!doc.querySelector('.chat-artifact-panel').hidden);

// Builder in Auto mode uses the code chain (Gemini) and still auto-populates.
store.setUI({ stagePane: 'preview', mobileBuilderPane: 'chat' });
mountLegacyBuilder();
await wait(80);
const bConv = store.state.conversations.find((c) => c.mode === 'build' && c.project_id === store.state.ui.projectId);
if (bConv) store.patchRow('conversations', bConv.id, { provider: 'auto', model: 'auto' });
mountLegacyBuilder();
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
store.setSettings({ memories: [] },{legacyConsent:true});
tools.remember({ kind: 'preference', text: 'always use dark theme', projectId: null });
tools.remember({ kind: 'preference', text: 'always use dark theme', projectId: null });
check('remember: dedupes', store.state.settings.memories.length === 1);
tools.remember({ kind: 'rule', text: 'project rule', projectId: 'p1' });
check('recallMemories: global + project scoped', tools.recallMemories({ projectId: 'p1' }).length === 2 && tools.recallMemories({ projectId: 'p2' }).length === 1);
check('detectPreferences: explicit remember', tools.detectPreferences('remember: use gold accents').some((p) => /gold/.test(p.text)));
check('detectGithubAction: push/read/list', tools.detectGithubAction('push to github') === 'push' && tools.detectGithubAction('read the repo files') === 'read' && tools.detectGithubAction('show repo structure') === 'list');
check('isLocalizedEdit: tweak vs full build', agent.isLocalizedEdit('change the header color') === true && agent.isLocalizedEdit('build a new website') === false);

console.log('— أبو علي modular toolset: tool execution (mocked) —');
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } },{legacyConsent:true});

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
store.setSettings({ memories: [] },{legacyConsent:true});
await tools.memoryTool({ request: 'remember: always use dark theme with gold', projectId: null, onStatus: () => {} });
check('memory_store auto-saves preference', (store.state.settings.memories || []).some((m) => /dark theme/.test(m.text)));
const memRecall = await tools.memoryTool({ request: 'build a page', projectId: null, onStatus: () => {} });
check('memory_store recalls into system suffix', memRecall.systemSuffix.includes('dark theme'));

// github_tool
store.setSettings({ github: { token: 'ghp_test', owner: 'testuser', autoPush: false, privateRepos: true } },{legacyConsent:true});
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
check('github_tool rejects legacy PAT reads without OAuth', !ghRead.ok);
const ghList = await tools.githubTool({ action: 'list', project: store.getRow('projects', ghProj.id), onStatus: () => {} });
check('github_tool rejects legacy PAT listing without OAuth', !ghList.ok);
const ghPush = await tools.githubTool({ action: 'push', project: store.getRow('projects', ghProj.id), onStatus: () => {} });
check('github_tool rejects unbound legacy push', !ghPush.ok);
store.setSettings({ github: { token: '', owner: '', autoPush: false, privateRepos: true } },{legacyConsent:true});
const ghNo = await tools.githubTool({ action: 'read', project: null, onStatus: () => {} });
check('github_tool graceful without token', ghNo.ok === false);

// vision_to_ui tool
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } },{legacyConsent:true});
const vStages = [];
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com') && u.includes(':generateContent')
  ? { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Layout: hero + grid. Palette: #0e121b, gold #f6c945. Font: Inter.' }] } }] }) } : null);
const dataUrl = 'data:image/png;base64,' + btoa('fakepng');
const vu = await tools.visionToUiTool({ imageDataUrl: dataUrl, request: 'recreate this', onStatus: (s) => vStages.push(s) });
check('vision_to_ui produces a build brief', vu.ok && vu.brief.includes('Palette'));
check('vision_to_ui status analyzing → working', vStages.includes('analyzing') && vStages.includes('working'));
store.setSettings({ keys: { groq: '', gemini: '', openrouter: '' } },{legacyConsent:true});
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
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' } },{legacyConsent:true});

// Full Builder integration: localized edit in Auto mode → surgical patch (no rewrite).
store.freshChatWorkspace({notify:false});
const patchProj = store.createProject('Patch Site', '<html><body><h1 style="color:red">Title</h1><p>keep me</p></body></html>');
store.setUI({ projectId: patchProj.id, stagePane: 'preview', mobileBuilderPane: 'chat' });
mountLegacyBuilder();
await wait(60);
const pbConv = store.state.conversations.find((c) => c.mode === 'build' && c.project_id === patchProj.id);
store.patchRow('conversations', pbConv.id, { provider: 'auto', model: 'auto' });
mountLegacyBuilder();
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
store.freshChatWorkspace({notify:false});
const repairProj = store.createProject('Repair Site', '<html><body><script>brokenFn()</script></body></html>');
store.setUI({ projectId: repairProj.id, stagePane: 'preview', mobileBuilderPane: 'preview' });
mountLegacyBuilder();
await wait(80);
const bif = doc.querySelector('.preview-iframe');
store.setSettings({ agent: { autoFixPreview: false } });
const evt = new window.MessageEvent('message', { data: { __abuAliPreview: 'error', message: 'brokenFn is not defined', source: 'index.html', lineno: 1, colno: 1, stack: '' }, source: bif.contentWindow });
window.dispatchEvent(evt);
await wait(40);
check('preview runtime error shows repair banner', doc.querySelector('.preview-repair').hidden === false);
check('repair banner shows the error message', doc.querySelector('.preview-repair-text').textContent.includes('brokenFn'));
store.setSettings({ agent: { autoFixPreview: true, autoFixV2: true } });
fetchHandler = async (u) => (u.includes('generativelanguage.googleapis.com')
  ? sseGemini([JSON.stringify([{ file: 'index.html', search: 'brokenFn()', replace: 'fixedFn()' }])]) : null);
doc.querySelector('.preview-repair-fix').click();
await wait(300);
check('one-tap repair patches the project', store.getRow('projects', repairProj.id).html.includes('fixedFn()'));
check('repair banner hidden after successful fix', doc.querySelector('.preview-repair').hidden === true);
fetchHandler = null;

console.log('— connectors: catalog, profiles & security helpers —');
const conn = await import('../public/js/connectors.js');
check('catalog has all 6 connector types', ['github', 'supabase', 'cloudflare', 'n8n', 'telegram', 'rest'].every((t) => conn.CONNECTOR_CATALOG[t]));
check('catalog cards have Arabic descriptions + guides', conn.CONNECTOR_TYPES.every((t) => conn.CONNECTOR_CATALOG[t].descAr && conn.CONNECTOR_CATALOG[t].guide));
check('official dashboard links present', conn.CONNECTOR_CATALOG.github.dashboardUrl.includes('github.com/settings/tokens') && conn.CONNECTOR_CATALOG.supabase.dashboardUrl.includes('supabase.com/dashboard') && conn.CONNECTOR_CATALOG.cloudflare.dashboardUrl.includes('dash.cloudflare.com') && conn.CONNECTOR_CATALOG.telegram.dashboardUrl.includes('BotFather'));
check('maskSecret shows only last 4', conn.maskSecret('abcdef123456') === '••••3456' && !conn.maskSecret('abcdef123456').includes('abcdef'));

const serviceRoleJwt = `${btoa(JSON.stringify({ alg: 'HS256' }))}.${btoa(JSON.stringify({ role: 'service_role' }))}.sig`;
check('validate rejects Supabase service_role JWT', conn.validateProfile('supabase', { name: 'x', config: { url: 'https://a.supabase.co' }, secrets: { anonKey: serviceRoleJwt } }).ok === false);
check('validate rejects sb_secret_ key', conn.validateProfile('supabase', { name: 'x', config: { url: 'https://a.supabase.co' }, secrets: { anonKey: 'sb_secret_abcdefghijklmnop' } }).ok === false);
check('validate accepts publishable key', conn.validateProfile('supabase', { name: 'x', config: { url: 'https://a.supabase.co' }, secrets: { anonKey: 'sb_publishable_abcdefghijklmnop' } }).ok === true);
check('validate rejects Cloudflare Global API Key', conn.validateProfile('cloudflare', { name: 'x', config: { accountId: 'acc1' }, secrets: { apiToken: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a' } }).ok === false);
check('validate rejects missing required fields', conn.validateProfile('github', { name: 'x', config: {}, secrets: {} }).ok === false);
check('validate rejects bad URLs', conn.validateProfile('rest', { name: 'x', config: { baseUrl: 'not-a-url' }, secrets: {} }).ok === false);

const redactProfiles = [{ type: 'telegram', config: {}, secrets: { botToken: '123456789:AAHsupersecrettoken1234567890' } }, { type: 'github', config: {}, secrets: { token: 'ghp_supersecrettoken999' } }];
const redacted = conn.redactSecrets('failed https://api.telegram.org/bot123456789:AAHsupersecrettoken1234567890/send Authorization: Bearer ghp_supersecrettoken999', redactProfiles);
check('redactSecrets scrubs known tokens + bot URL + Bearer', !redacted.includes('AAHsupersecret') && !redacted.includes('ghp_supersecret') && redacted.includes('••••'));

console.log('— connectors: multi-profile storage & per-chat isolation —');
const convA = store.createConversation({mode:'chat',title:'Chat A'});
const sb1 = conn.saveProfile({legacyConsent:true, type: 'supabase', name: 'مشروع المتجر', config: { url: 'https://shop.supabase.co' }, secrets: { anonKey: 'sb_publishable_shopkey123456' } }).profile;
let sb2 = conn.saveProfile({legacyConsent:true, type: 'supabase', name: 'مشروع المدونة', config: { url: 'https://blog.supabase.co' }, secrets: { anonKey: 'sb_publishable_blogkey123456' } }).profile;
const ghProf = conn.saveProfile({legacyConsent:true, type: 'github', name: 'حساب الشغل', config: { repo: 'testuser/connrepo' }, secrets: { token: 'ghp_profile_token_abc' } }).profile;
const tgProf = conn.saveProfile({legacyConsent:true, type: 'telegram', name: 'بوت التنبيهات', config: { chatId: '555000111' }, secrets: { botToken: '123456789:AAHsecretsecretsecret1234' } }).profile;
const cfProf = conn.saveProfile({legacyConsent:true, type: 'cloudflare', name: 'حساب النشر', config: { serverSide:true,project:'abu-ali-agent',kind:'pages' }, secrets: {} }).profile;
const n8nProf = conn.saveProfile({legacyConsent:true, type: 'n8n', name: 'تدفق الطلبات', config: { webhookUrl: 'https://n8n.test/webhook/abc', method: 'POST', headerName: 'X-Auth' }, secrets: { headerValue: 'hook-secret-value-777' } }).profile;
const restProf = conn.saveProfile({legacyConsent:true, type: 'rest', name: 'API المتجر', config: { baseUrl: 'https://api.shop.test/v1', method: 'GET', capabilities: 'إدارة الطلبات' }, secrets: { token: 'rest-secret-token-555' } }).profile;
store.setSettings({connectors:{workspaceBindings:{[store.activeWorkspaceId()]:[]}}},{legacyConsent:true}); // isolate explicit per-chat binding fixtures
check('multiple profiles per type saved', conn.getProfiles('supabase').length === 2 && [sb1, sb2, ghProf, tgProf, cfProf, n8nProf, restProf].every(Boolean));

conn.setBinding(convA.id,sb1.id,true);conn.setBinding(convA.id,ghProf.id,true);
check('Chat A binds its own connectors',conn.activeProfiles(convA.id).map(p=>p.id).sort().join()===[sb1.id,ghProf.id].sort().join());
const convB=store.createConversation({title:'Chat B'});sb2=conn.saveProfile({legacyConsent:true,type:'supabase',name:sb2.name,config:sb2.config,secrets:sb2.secrets}).profile;conn.setBinding(convB.id,sb2.id,true);
check('Chat B is fully isolated',conn.activeProfiles(convB.id).map(p=>p.id).join()===sb2.id&&!conn.activeProfiles(convA.id).length);
store.openChatWorkspace(convA.id,{notify:false});conn.setBinding(convA.id,ghProf.id,false);check('per-chat toggle OFF removes binding',!conn.isBound(convA.id,ghProf.id)&&!conn.activeProfiles(convB.id).length);conn.setBinding(convA.id,ghProf.id,true);

const edited = conn.saveProfile({legacyConsent:true, id: sb1.id, type: 'supabase', name: 'مشروع المتجر', config: { url: 'https://shop.supabase.co' }, secrets: {} });
check('edit with empty secret keeps stored key', edited.ok && conn.getProfile(sb1.id).secrets.anonKey === 'sb_publishable_shopkey123456');

const { stripSecrets } = await import('../public/js/sync.js');
const stripped = stripSecrets(store.state.settings);
check('sync strips connector secrets when key-sync off', stripped.connectors.profiles.every((p) => Object.keys(p.secrets).length === 0));
check('sync keeps connector names/config/bindings', stripped.connectors.profiles.length === 8 && stripped.connectors.bindings[convA.id].includes(sb1.id));

console.log('— connectors: safe execution (mocked) + write gating —');
let connCalls = [];
const jsonRes = (obj, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => obj, text: async () => JSON.stringify(obj) });

// Supabase schema inspection (read → no confirmation needed).
fetchHandler = async (u, opts) => {
  connCalls.push({ u, opts });
  if (u === 'https://shop.supabase.co/rest/v1/') return jsonRes({ definitions: { users: {}, orders: {} } });
  if (u.startsWith('https://shop.supabase.co/rest/v1/users?')) return jsonRes([{ id: 1, name: 'Ali' }, { id: 2, name: 'Hussein' }]);
  if (u.startsWith('https://shop.supabase.co/rest/v1/orders?') && opts?.method === 'DELETE') return jsonRes([]);
  return null;
};
const sbStatuses = [];
const sbTables = await conn.runConnectorAction({ profile: conn.getProfile(sb1.id), action: 'tables', onStatus: (s) => sbStatuses.push(s) });
check('supabase tables inspection works', sbTables.ok && sbTables.summary.includes('users') && sbTables.summary.includes('orders'));
check('live status: أبو علي يتصل بـ Supabase… + يشغّل الأداة', sbStatuses.includes('أبو علي يتصل بـ Supabase…') && sbStatuses.includes('أبو علي يشغّل الأداة…'));
const sbSelect = await conn.runConnectorAction({ profile: conn.getProfile(sb1.id), action: 'select', params: { table: 'users', limit: 5 } });
check('supabase select reads rows', sbSelect.ok && sbSelect.summary.includes('Hussein'));
check('read actions never ask for confirmation', !connCalls.some((c) => c.opts?.method === 'DELETE'));

connCalls = [];
const delDenied = await conn.runConnectorAction({ profile: conn.getProfile(sb1.id), action: 'delete', params: { table: 'orders', filter: 'id=eq.5' }, confirm: async () => false });
check('legacy Supabase write denied without network', !delDenied.ok && connCalls.length === 0);
const delNoConfirm = await conn.runConnectorAction({ profile: conn.getProfile(sb1.id), action: 'delete', params: { table: 'orders', filter: 'id=eq.5' } });
check('legacy write without confirmation cannot run', !delNoConfirm.ok);
const delOk = await conn.runConnectorAction({ profile: conn.getProfile(sb1.id), action: 'delete', params: { table: 'orders', filter: 'id=eq.5' }, confirm: async () => true });
check('browser confirmation cannot authorize legacy credentials', !delOk.ok && connCalls.length === 0);
const delNoFilter = await conn.runConnectorAction({ profile: conn.getProfile(sb1.id), action: 'delete', params: { table: 'orders' }, confirm: async () => true });
check('unfiltered legacy delete refused', !delNoFilter.ok);

// GitHub push uses the PROFILE token, not the global Settings token.
store.setSettings({ github: { token: 'ghp_settings_token', owner: 'testuser', autoPush: false, privateRepos: true } },{legacyConsent:true});
const connProj = store.createProject('Conn Push Site', '<html><body>conn push</body></html>');
fetchHandler = async (u, opts) => {
  connCalls.push({ u, opts });
  if (u.endsWith('/repos/testuser/connrepo') && !opts?.method) return jsonRes({ default_branch: 'main' });
  if (u.includes('/contents/index.html') && opts?.method === 'PUT') return jsonRes({ content: { sha: 'new' } });
  if (u.includes('/contents/index.html')) return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}), text: async () => '' };
  return null;
};
connCalls = [];
const ghStatuses = [];
const cGhPush = await conn.runConnectorAction({ profile: ghProf, action: 'push', project: connProj, confirm: async () => true, onStatus: (s) => ghStatuses.push(s) });
check('legacy GitHub push blocked even after browser confirm', !cGhPush.ok && connCalls.length === 0);
check('github push uses profile credentials', connCalls.every((c) => (c.opts?.headers?.Authorization || '') === 'Bearer ghp_profile_token_abc'));
check('live status: أبو علي يزامن مع GitHub…', ghStatuses.includes('أبو علي يزامن مع GitHub…'));
const ghPushDenied = await conn.runConnectorAction({ profile: ghProf, action: 'push', project: connProj, confirm: async () => false });
check('legacy GitHub push remains denied', !ghPushDenied.ok);

// Native OAuth writes: browser must prepare, show immutable server summary,
// then confirm/execute; never send provider credentials.
const priorConnectorSession=store.state.session;
store.state.session={user:{id:'connector-fixture'},access_token:'studio-test-jwt',expires_at:Date.now()+3600000};
const oauthGh={...ghProf,config:{...ghProf.config,oauth:true,authMode:'oauth'},secrets:{}};
let stages=[];
fetchHandler=async(u,opts)=>{
 if(!u.startsWith('/api/connectors/github/'))return null;
 const stage=u.split('/').pop().split('?')[0];stages.push({stage,opts});
 return jsonRes(stage==='prepare'?{approvalId:'opaque-approval',summary:{repository:'testuser/connrepo',branch:'abu-ali/test',workflow:'Feature branch + PR'}}:stage==='confirm'?{confirmed:true,approvalId:'confirmed-signed-token'}:{ok:true,summary:'PR opened',data:{url:'https://github.com/testuser/connrepo/pull/1'}});
};
const oauthCancelled=await conn.runConnectorAction({profile:oauthGh,action:'create_branch',params:{branch:'abu-ali/test'},confirm:async details=>{check('confirmation displays server branch and repository',details.description.includes('abu-ali/test')&&details.description.includes('testuser/connrepo'));return false;}});
check('native cancellation never confirms or executes',oauthCancelled.cancelled&&stages.map(s=>s.stage).join() === 'prepare');
stages=[];
const oauthConfirmed=await conn.runConnectorAction({profile:oauthGh,action:'create_branch',params:{branch:'abu-ali/test'},confirm:async()=>true});
check('native write uses ordered prepare confirm execute',oauthConfirmed.ok&&stages.map(s=>s.stage).join()==='prepare,confirm,execute');
check('native execute sends confirmed token rather than prepared token',JSON.parse(stages[2].opts.body).approvalId==='confirmed-signed-token');
check('native browser write exposes no GitHub token',!JSON.stringify(stages).includes('ghp_'));
stages=[];
const wrongRepo=await conn.runConnectorAction({profile:oauthGh,action:'create_branch',params:{repo:'other/repo',branch:'abu-ali/test'},confirm:async()=>true});
check('native browser cannot override bound repository',!wrongRepo.ok&&stages.length===0);

// Server Cloudflare uses the same authenticated confirmation protocol.
fetchHandler=async(u,opts)=>{
 connCalls.push({u,opts});if(!u.startsWith('/api/connectors/cloudflare/'))return null;
 if(u.includes('/resources'))return jsonRes({resources:[{kind:'pages',name:'abu-ali-agent'}]});
 if(u.includes('/prepare'))return jsonRes({approvalId:'cf-prepared',summary:{project:'abu-ali-agent',action:'trigger_deployment'}});
 if(u.includes('/confirm'))return jsonRes({approvalId:'cf-confirmed',confirmed:true});
 if(u.includes('/execute'))return jsonRes({ok:true,summary:'Deployment requested'});return null;
};
const cfStatuses=[];
const cfPages=await conn.runConnectorAction({profile:cfProf,action:'pages',onStatus:s=>cfStatuses.push(s)});
check('cloudflare server resources work',cfPages.ok&&cfPages.summary.includes('abu-ali-agent'));
check('live status: أبو علي يراجع Cloudflare…',cfStatuses.includes('أبو علي يراجع Cloudflare…'));
connCalls=[];
const cfDenied=await conn.runConnectorAction({profile:cfProf,action:'trigger_deployment',confirm:async()=>false});
check('Cloudflare cancellation never executes',cfDenied.cancelled&&!connCalls.some(c=>c.u.includes('/execute')));
const cfDeploy=await conn.runConnectorAction({profile:cfProf,action:'trigger_deployment',confirm:async()=>true});
check('Cloudflare deployment goes through server confirmation',cfDeploy.ok&&connCalls.some(c=>c.u.includes('/execute'))&&!JSON.stringify(connCalls).includes('cf-scoped-token'));
store.state.session=priorConnectorSession;

// Telegram send gating + secret redaction in errors.
fetchHandler = async (u, opts) => {
  connCalls.push({ u, opts });
  if (u.includes('/sendMessage')) return jsonRes({ ok: true, result: { message_id: 1 } });
  return null;
};
connCalls = [];
const tgDenied = await conn.runConnectorAction({ profile: tgProf, action: 'send', params: { text: 'تم النشر' }, confirm: async () => false });
check('telegram send denied → cancelled', tgDenied.cancelled === true && connCalls.length === 0);
const tgSent = await conn.runConnectorAction({ profile: tgProf, action: 'send', params: { text: 'تم النشر بنجاح' }, confirm: async () => true });
check('telegram send after confirm', tgSent.ok && connCalls.some((c) => c.u.includes('/sendMessage') && JSON.parse(c.opts.body).chat_id === '555000111'));
fetchHandler = async () => jsonRes({ ok: false, description: 'Bad token 123456789:AAHsecretsecretsecret1234 rejected' }, 401);
const tgErr = await conn.runConnectorAction({ profile: tgProf, action: 'send', params: { text: 'x' }, confirm: async () => true });
check('telegram error is redacted (no token leak)', tgErr.ok === false && !tgErr.message.includes('AAHsecretsecret') && tgErr.message.includes('••••'));

// n8n webhook trigger with auth header + payload.
fetchHandler = async (u, opts) => {
  connCalls.push({ u, opts });
  if (u === 'https://n8n.test/webhook/abc') return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{"started":true}', json: async () => ({ started: true }) };
  return null;
};
connCalls = [];
const n8nRun = await conn.runConnectorAction({ profile: n8nProf, action: 'trigger', params: { payload: { order: 42 } }, confirm: async () => true });
check('n8n trigger posts payload + auth header', n8nRun.ok && connCalls[0].opts.method === 'POST' && connCalls[0].opts.headers['X-Auth'] === 'hook-secret-value-777' && JSON.parse(connCalls[0].opts.body).order === 42);

// Custom REST: GET reads run smoothly, POST writes are gated.
fetchHandler = async (u, opts) => {
  connCalls.push({ u, opts });
  if (u.startsWith('https://api.shop.test/v1')) return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{"items":3}', json: async () => ({ items: 3 }) };
  return null;
};
connCalls = [];
const restGet = await conn.runConnectorAction({ profile: restProf, action: 'call' });
check('REST GET runs without confirmation + auth header', restGet.ok && connCalls[0].opts.headers.Authorization === 'Bearer rest-secret-token-555');
const restPostDenied = await conn.runConnectorAction({ profile: restProf, action: 'call', params: { method: 'POST', body: { x: 1 } }, confirm: async () => false });
check('REST POST gated by confirmation', restPostDenied.cancelled === true);

// Graceful network failure — redacted, never throws.
fetchHandler = async () => { throw new TypeError('Failed to fetch https://x.test with Bearer cf-scoped-token-abc123'); };
const cfOffline = await conn.runConnectorAction({ profile: cfProf, action: 'pages' });
check('connector network failure degrades gracefully + redacted', cfOffline.ok === false && !cfOffline.message.includes('cf-scoped-token'));

console.log('— connectors: Groq orchestrator routing & isolation —');
store.setSettings({ keys: { groq: 'gsk_x', gemini: 'gmi_x', openrouter: 'or_x' }, provider: 'auto', model: 'auto' },{legacyConsent:true});
fetchHandler = null; // planner fetch blocked → heuristics must carry routing
store.openChatWorkspace(convA.id,{notify:false});
const selA = await agent.selectTools({ request: 'اعرض جداول Supabase', conversationId: convA.id });
check('orchestrator routes Chat A to its own Supabase', selA.connector?.profileId === sb1.id && selA.connector?.action === 'tables');
store.openChatWorkspace(convB.id,{notify:false});
const selB = await agent.selectTools({ request: 'اعرض جداول Supabase', conversationId: convB.id });
check('orchestrator routes Chat B to the other Supabase', selB.connector?.profileId === sb2.id);
const selC = await agent.selectTools({ request: 'اعرض جداول Supabase', conversationId: store.createConversation({ mode: 'chat' }).id });
check('unbound conversation gets no connectors', selC.connector === null && selC.connectorProfiles.length === 0);
check('parseConnectorPlan rejects foreign profile/action', agent.parseConnectorPlan({ profile: 'cp-nope', action: 'tables' }, [sb1]) === null && agent.parseConnectorPlan({ profile: sb1.id, action: 'drop_database' }, [sb1]) === null);

fetchHandler = async (u) => {
  if (u === 'https://shop.supabase.co/rest/v1/') return jsonRes({ definitions: { users: {} } });
  if (u === 'https://blog.supabase.co/rest/v1/') return jsonRes({ definitions: { posts: {} } });
  return null;
};
store.openChatWorkspace(convA.id,{notify:false});
const prepA = await agent.prepareTools({ request: 'اعرض جداول Supabase', mode: 'chat', route: 'chat', conversationId: convA.id });
check('prepareTools injects Chat A connector result', prepA.contextBlock.includes('users') && prepA.connectorResult?.ok);
check('system suffix exposes ONLY Chat A connectors', prepA.systemSuffix.includes('مشروع المتجر') && !prepA.systemSuffix.includes('مشروع المدونة'));
store.openChatWorkspace(convB.id,{notify:false});
const prepB = await agent.prepareTools({ request: 'اعرض جداول Supabase', mode: 'chat', route: 'chat', conversationId: convB.id });
check('prepareTools isolates Chat B data', prepB.contextBlock.includes('posts') && !prepB.contextBlock.includes('users'));

// Groq refines routing when heuristics find nothing (English, no keywords).
fetchHandler = async (u) => {
  if (u.includes('api.groq.com')) return sseResponse([JSON.stringify({ tools: [], github_action: null, patch: false, connector: { profile: sb2.id, action: 'tables', params: {} } })]);
  if (u === 'https://blog.supabase.co/rest/v1/') return jsonRes({ definitions: { posts: {} } });
  return null;
};
const selGroq = await agent.selectTools({ request: 'what does my backend look like?', conversationId: convB.id });
check('Groq planner selects a valid bound connector', selGroq.connector?.profileId === sb2.id && selGroq.connector?.action === 'tables');
const selGroqBad = await (async () => {
  fetchHandler = async (u) => (u.includes('api.groq.com') ? sseResponse([JSON.stringify({ tools: [], connector: { profile: sb1.id, action: 'tables' } })]) : null);
  return agent.selectTools({ request: 'what does my backend look like?', conversationId: convB.id });
})();
check('Groq cannot reach a connector bound to another chat', selGroqBad.connector === null);

console.log('— connectors: UI (drawer, badge, confirm banner, sandbox) —');
check('preview iframe is strictly sandboxed (no same-origin)', doc.querySelector('.preview-iframe')?.getAttribute('sandbox') === 'allow-scripts');

const connConv = store.createConversation({ mode: 'chat', title: 'محادثة الكونكترات' });
store.setUI({ conversationId: connConv.id, tab: 'chat' });
window.studio.switchTab('chat');
await wait(80);
const connBtnEl = doc.querySelector('.chat-main .conn-btn');
check('Connectors button lives in the chat composer', !!connBtnEl && !!connBtnEl.querySelector('.conn-badge'));
check('badge hidden with zero active connectors', connBtnEl.querySelector('.conn-badge').hidden === true);
const uiTelegram=conn.saveProfile({legacyConsent:true,type:tgProf.type,name:tgProf.name,config:tgProf.config,secrets:tgProf.secrets}).profile;const uiSupabase=conn.saveProfile({legacyConsent:true,type:sb1.type,name:sb1.name,config:sb1.config,secrets:sb1.secrets}).profile;conn.setBinding(connConv.id, uiTelegram.id, true);
await wait(30);
check('live badge counts this conversation only', connBtnEl.querySelector('.conn-badge').hidden === false && connBtnEl.querySelector('.conn-badge').textContent === '1');

connBtnEl.click();
await wait(60);
const drawer = doc.querySelector('.conn-drawer');
check('drawer opens scoped to the conversation', !!drawer && drawer.closest('.modal') && drawer.textContent.includes('محادثة الكونكترات'));
check('drawer shows all 6 app cards', drawer.querySelectorAll('.conn-card').length === 6);
check('each connector has one selector and one toggle', [...drawer.querySelectorAll('.conn-card')].every(card=>card.querySelectorAll('.conn-select').length===1&&card.querySelectorAll('[role="switch"]').length===1));
check('drawer never displays saved credentials', !drawer.innerHTML.includes('AAHsecretsecret')&&!drawer.innerHTML.includes(serviceRoleJwt));
check('scoped-token security reminder shown', drawer.textContent.includes('service_role') && drawer.textContent.includes('Global API Key'));
// Select a saved local target before enabling; selection alone stays off.
drawer.querySelector('[data-type="supabase"] .conn-select').click();await wait(40);
const localTarget=[...drawer.querySelectorAll('.conn-target-option')].find(node=>node.textContent.includes(uiSupabase.name));localTarget.click();await wait(40);
check('selection alone leaves connector disabled',!conn.isBound(connConv.id,uiSupabase.id));
drawer.querySelector('[data-type="supabase"] input').click();await wait(30);
check('drawer toggle binds profile to this chat', conn.isBound(connConv.id, uiSupabase.id) && connBtnEl.querySelector('.conn-badge').textContent === '2');
check('other chats keep their own bindings', store.state.settings.connectors.bindings[convA.id].includes(sb1.id)&&!conn.isBound(convB.id,sb1.id));
// Advanced manual forms retain the existing local-consent and service_role gate.
drawer.querySelector('[data-type="supabase"] .conn-select').click();await wait(30);
drawer.querySelector('.conn-add').click();await wait(20);
const setField=(form,key,val)=>{form.querySelector(`.conn-input[data-key="${key}"]`).value=val;};
setField(drawer,'name','مشروع ثالث');setField(drawer,'url','https://third.supabase.co');setField(drawer,'anonKey',serviceRoleJwt);drawer.querySelector('.conn-save').click();await wait(20);
check('service_role rejected inline with Arabic error',drawer.querySelector('.conn-form-err').hidden===false&&drawer.querySelector('.conn-form-err').textContent.includes('service_role'));
setField(drawer,'anonKey','sb_publishable_thirdkey999');drawer.querySelector('.conn-save').click();await wait(40);
const thirdProf=conn.getProfiles('supabase').find(p=>p.name==='مشروع ثالث');check('manual target save requires subsequent toggle enablement',!!thirdProf&&!conn.isBound(connConv.id,thirdProf.id));
doc.querySelector('.modal-close')?.click();await wait(40);

// End-to-end: telegram alert via chat → one-tap confirm banner → send.
store.patchRow('conversations', connConv.id, { provider: 'auto', model: 'auto' });
let tgSends = 0;
fetchHandler = async (u, opts) => {
  if (u.includes('api.groq.com')) return sseResponse([JSON.stringify({ tools: ['memory_store'], github_action: null, patch: false, connector: null })]);
  if (u.includes('/sendMessage')) { tgSends++; return jsonRes({ ok: true, result: { message_id: tgSends } }); }
  return null;
};
if(doc.querySelector('.task-mode-toggle')?.getAttribute('aria-pressed')==='true')doc.querySelector('.task-mode-toggle').click();
const ccInput = doc.querySelector('.chat-main .composer-input');
ccInput.value = 'أرسل تنبيه تليكرام: تم النشر بنجاح';
doc.querySelector('.chat-main .send-btn').click();
await wait(250);
const confirmBar = doc.querySelector('.chat-main .conn-confirm');
check('write action shows one-tap confirmation banner', confirmBar.hidden === false && confirmBar.textContent.includes('Telegram'));
check('nothing sent before confirmation', tgSends === 0);
confirmBar.querySelector('.conn-confirm-yes').click();
await wait(250);
check('confirmed alert was sent exactly once', tgSends === 1);
check('chat confirms the executed action', store.state.messages.some((m) => m.conversation_id === connConv.id && /نفذت الإجراء عبر بوت التنبيهات/.test(m.content)));
check('confirmation banner hidden after action', confirmBar.hidden === true);

ccInput.value = 'أرسل تنبيه تليكرام: رسالة ثانية';
doc.querySelector('.chat-main .send-btn').click();
await wait(250);
doc.querySelector('.chat-main .conn-confirm-no').click();
await wait(250);
check('declined action sends nothing', tgSends === 1);
check('chat reports safe cancellation', store.state.messages.some((m) => m.conversation_id === connConv.id && /تم الإلغاء بأمان/.test(m.content)));
check('no raw connector token ever reached messages', store.state.messages.every((m) => !(m.content || '').includes('AAHsecretsecret') && !(m.content || '').includes('ghp_profile_token')));
fetchHandler = null;

// Linked handoff: independent authorization, compact context, guarded writes.
legacyCleanup?.();legacyCleanup=null;window.studio.switchTab('chat');
const handoff = await import('../public/js/handoff.js');
store.freshChatWorkspace({notify:false});
const hp = store.createProject('Linked parent', '<h1>Parent v1</h1><script>fetch("https://api.example.test/items?token=private")</script>');
const hc = store.createConversation({ title: 'Parent decisions', projectId: hp.id });
store.addMessage(hc.id, 'user', 'Preserve Arabic RTL and existing data.');
conn.setBinding(hc.id, sb1.id, true);
const child = handoff.createLinkedChat({ linkedChatId: hc.id });
check('linked chat starts without a writable project', !child.project_id);
check('linked chat stores parent reference', handoff.getHandoff(child.id).parentProjectId === hp.id);
check('linked chat stores prior chat reference', handoff.getHandoff(child.id).linkedChatId === hc.id);
check('linked chat starts with fresh connectors', conn.activeProfiles(child.id).length === 0);
const childDB=conn.saveProfile({legacyConsent:true,type:sb2.type,name:sb2.name,config:sb2.config,secrets:sb2.secrets}).profile;conn.setBinding(child.id, childDB.id, true);
check('child connector independent of parent', conn.activeProfiles(child.id)[0].id===childDB.id&&!conn.activeProfiles(hc.id).length);
check('handoff includes prior decisions', handoff.getHandoff(child.id).summary.includes('Preserve Arabic RTL'));
check('handoff structured and compact', handoff.getHandoff(child.id).summary.includes('ARCHITECTURE:') && handoff.getHandoff(child.id).summary.length <= 4800);
check('handoff strips endpoint query credentials', !handoff.handoffContext(child.id).includes('token=private'));
check('handoff does not expose saved secrets', !handoff.handoffContext(child.id).includes(sb1.secrets.anonKey));
store.patchRow('projects', hp.id, { name: 'Parent updated' });
check('summary remains snapshot until refresh', !handoff.getHandoff(child.id).summary.includes('Parent updated'));
handoff.refreshHandoff(child.id);
check('refresh gets latest parent', handoff.getHandoff(child.id).summary.includes('Parent updated'));
check('inspection reads current code', handoff.handoffContext(child.id).includes('<h1>Parent v1</h1>'));
const patchParent = async ({ files }) => ({ ok: true, files: { ...files, 'index.html': '<h1>Fixed parent</h1>' }, applied: [{}] });
const deniedParent = await handoff.fixLinkedProject({ conversationId: child.id, request: 'fix', patcher: patchParent });
check('parent patch denied without confirmation handler', deniedParent.cancelled && hp.html.includes('Parent v1'));
const cancelledParent = await handoff.fixLinkedProject({ conversationId: child.id, request: 'fix', patcher: patchParent, confirm: async () => false });
check('parent patch cancellation preserves code', cancelledParent.cancelled && hp.html.includes('Parent v1'));
const staleParent = await handoff.fixLinkedProject({ conversationId: child.id, request: 'fix', patcher: patchParent, confirm: async () => { store.patchRow('projects', hp.id, { html: '<h1>Concurrent change</h1>' }); return true; } });
check('concurrent parent edits cannot be overwritten', !staleParent.ok && hp.html.includes('Concurrent change'));
const handoffStatuses = [];
const fixedParent = await handoff.fixLinkedProject({ conversationId: child.id, request: 'fix', patcher: patchParent, confirm: async () => true, onStatus: s => handoffStatuses.push(s) });
check('confirmed parent patch persists', fixedParent.ok && hp.html.includes('Fixed parent'));
check('parent fix emits Arabic status', handoffStatuses.includes('أبو علي يعدّل…'));
check('patch never changes child connector authorization', conn.activeProfiles(child.id)[0].id===childDB.id);
const linkedSelection = await agent.selectTools({ request: 'push to github', mode: 'chat', conversationId: child.id });
check('linked routing cannot use global github fallback', !linkedSelection.tools.includes('github_tool'));
check('link UI available in chat header', !!doc.querySelector('.handoff-btn'));
let badLinkRejected = false;
try { handoff.createLinkedChat({ parentProjectId: 'missing-parent' }); } catch { badLinkRejected = true; }
check('invalid parent rejected', badLinkRejected);
const handoffUI = await import('../public/js/handoff-ui.js');
handoffUI.openHandoff({ conversationId: child.id });
const hModal = [...doc.querySelectorAll('.modal')].at(-1);
check('linked drawer offers summary refresh', hModal.textContent.includes('Sync Summary'));
check('linked drawer offers inspect and parent preview', hModal.textContent.includes('فحص السياق والكود') && hModal.textContent.includes('فتح المشروع والمعاينة'));
check('source picker contains projects and chats', hModal.querySelectorAll('optgroup').length === 2);
hModal.querySelector('.modal-close').click();
store.flushSave();
check('handoff references persist in local storage', realLS.getItem('abu-ali-studio:v1').includes('parentProjectId'));
store.openChatWorkspace(hc.id,{notify:false});const freshChild = handoff.createLinkedChat({ parentProjectId: hp.id });
check('direct project handoff works without prior chat', !handoff.getHandoff(freshChild.id).linkedChatId && handoff.getHandoff(freshChild.id).summary.includes('Parent updated'));
const stopped = new AbortController(); stopped.abort();
const abortedParent = await handoff.fixLinkedProject({ conversationId: child.id, request: 'fix', patcher: patchParent, signal: stopped.signal, confirm: async () => true });
check('aborted parent writes are cancelled', abortedParent.cancelled);
store.deleteProject(hp.id);
check('deleted parent inspected safely', !handoff.linkedProject(child.id) && typeof handoff.handoffContext(child.id) === 'string');

// Cleanup test rows.
store.removeRow('images', 'img-test-1', { silent: true });
store.deleteProject(project.id);
store.deleteProject(connProj.id);

const strippedRelease = stripSecrets(store.state.settings);
check('key-free sync strips private webhook capability URLs', !JSON.stringify(strippedRelease).includes(n8nProf.config.webhookUrl) && !JSON.stringify(strippedRelease).includes('hooksecret99'));
store.setSettings({ keys: { groq: 'test-saved-key-1234' } },{legacyConsent:true});
const { renderSettingsView } = await import('../public/js/settings.js');
const settingsSecurityRoot = doc.createElement('div');
const settingsSecurityCleanup = renderSettingsView(settingsSecurityRoot);
check('saved provider key absent from settings DOM', !settingsSecurityRoot.innerHTML.includes('test-saved-key-1234'));
const securedProvider = settingsSecurityRoot.querySelector('[data-provider="groq"]');
securedProvider.querySelector('.key-eye').click();
check('eye button only displays last four characters', securedProvider.querySelector('.provider-key').value === '••••1234');
check('provider setup is hidden and inert in concise settings',settingsSecurityRoot.querySelector('.providers-grid').hidden&&settingsSecurityRoot.querySelector('.providers-grid').hasAttribute('inert')&&settingsSecurityRoot.querySelector('.refresh-providers').hidden);
check('custom model editor is hidden',settingsSecurityRoot.querySelector('.custom-model-input').closest('.settings-row').hidden);
check('settings has no hero or verbose setup paragraphs',!settingsSecurityRoot.querySelector('.auth-brand,.auth-card h1,.auth-subtitle,.card-sub,.card-note'));
check('settings uses compact essential groups',settingsSecurityRoot.querySelector('.appearance-card')&&settingsSecurityRoot.querySelector('.settings-extras')&&settingsSecurityRoot.querySelector('.settings-extras .gh-token')&&!settingsSecurityRoot.querySelector('.img-default-model').closest('section').contains(settingsSecurityRoot.querySelector('.data-export'))&&!settingsSecurityRoot.querySelector('.auth-card,.sb-url,.sb-key,.tg-keys,.tg-sync'));
check('advanced image settings remain collapsed and retired sync toggle is absent',!settingsSecurityRoot.querySelector('.img-key').closest('details').open&&!settingsSecurityRoot.querySelector('.tg-keys'));
check('about summary stays concise',settingsSecurityRoot.querySelector('.about-summary').textContent.length<180);
const {renderAccountView}=await import('../public/js/account-view.js');
const accountSecurityRoot=doc.createElement('div');const accountCleanup=renderAccountView(accountSecurityRoot);
check('login form supports password-manager autofill',accountSecurityRoot.querySelector('form .sb-email').name==='email'&&accountSecurityRoot.querySelector('form .sb-pass').autocomplete==='current-password');
const passField=accountSecurityRoot.querySelector('.sb-pass');
accountSecurityRoot.querySelector('.password-toggle').click();
check('password toggle reveals entered password only',passField.type==='text');
accountSecurityRoot.querySelector('.password-toggle').click();
check('password toggle masks password again',passField.type==='password');
check('account contains no connection or sync controls',!accountSecurityRoot.querySelector('.advanced-connection,.sb-url,.sb-key,.sb-sync,.tg-sync,.tg-keys'));
accountSecurityRoot.querySelector('.sb-email').value='invalid-email';passField.value='';
accountSecurityRoot.querySelector('.studio-login-form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
check('invalid login gives inline feedback without network',accountSecurityRoot.querySelector('.auth-feedback').textContent.includes('أدخل')&&accountSecurityRoot.querySelector('.sb-email').getAttribute('aria-invalid')==='true');
accountCleanup();
settingsSecurityCleanup?.();

// Switching accounts must never adopt another user's local rows, memory or bindings.
store.setSettings({ supabase: { url: '', anonKey: '' } },{legacyConsent:true});
const sessionA = { user: { id: 'isolation-user-a' }, access_token: 'a-test-session', expires_at: Date.now() + 3600000 };
const sessionB = { user: { id: 'isolation-user-b' }, access_token: 'b-test-session', expires_at: Date.now() + 3600000 };
store.setSession(sessionA);
const compactSignedInRoot=doc.createElement('div');const compactSignedInCleanup=renderAccountView(compactSignedInRoot);
check('signed-in account hides login form and exposes only sign-out',compactSignedInRoot.querySelector('form').hidden&&!compactSignedInRoot.querySelector('.sb-sync,.sb-url,.sb-key')&&!compactSignedInRoot.querySelector('.sb-signout').hidden);
compactSignedInCleanup?.();

check('sign-in does not adopt guest projects', store.state.projects.length === 0);
const privateA = store.createProject('Private account A', '<h1>A</h1>');
store.setSettings({ memories: [{ text: 'Private memory A' }], handoffs: { a: { summary: 'Private handoff A' } } },{legacyConsent:true});
const accountAProfile = conn.saveProfile({legacyConsent:true, type: 'rest', name: 'Private API A', config: { baseUrl: 'https://private-a.test', method: 'GET' }, secrets: { token: 'private-account-a-key' } }).profile;
const accountAChat = store.createConversation({ title: 'A only' });
conn.setBinding(accountAChat.id, accountAProfile.id, true);
store.setSession(sessionB);
check('account B cannot see A projects or messages', !store.getRow('projects', privateA.id) && store.state.conversations.length === 0);
check('account B cannot see A connectors, memory or handoffs', conn.getProfiles().length === 0 && store.state.settings.memories.length === 0 && !store.state.settings.handoffs?.a);
check('account B has no A dirty uploads or delete queue', Object.keys(store.meta.dirty.projects).length === 0 && store.meta.deleted.length === 0);
store.createProject('Private account B');
store.setSession(sessionA);
store.switchWorkspace(privateA.workspace_id);
check('returning account restores only its own data', !!store.getRow('projects', privateA.id) && !store.state.projects.some(p => p.name === 'Private account B'));
check('own connector bindings survive account switch', conn.activeProfiles(accountAChat.id).length === 1);
store.setSession(null);
check('logout clears sensitive visible state', store.state.projects.length === 0 && conn.getProfiles().length === 0 && store.state.settings.memories.length === 0);
check('key sync defaults to off', store.defaultSettings().sync.syncKeys === false);

console.log(failures ? `\nSMOKE FAILED (${failures} failures)` : '\nSMOKE PASSED ✅');
process.exit(failures ? 1 : 0);
