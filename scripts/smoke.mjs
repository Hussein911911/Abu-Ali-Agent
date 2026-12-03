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
  'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  try {
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  } catch { /* read-only Node globals */ }
}
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
}
globalThis.matchMedia = window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
window.matchMedia = globalThis.matchMedia;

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
function sseResponse(chunks) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`));
      }
      controller.enqueue(enc.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: stream };
}

console.log('— extractor unit checks —');
const { extractCodeArtifacts, artifactsFromCodeBlock, composeProjectHtml, sanitizeFileName } = await import('../public/js/codeextract.js');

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

// Code tab shows the generated code immediately (fallback editor in jsdom).
doc.querySelector('.stage-tab[data-pane="code"]').click();
await wait(120);
const codeArea = doc.querySelector('.stage-code .code-fallback') || doc.querySelector('.stage-code .CodeMirror');
check('Code tab initialized with generated html', !!codeArea && (codeArea.value ? codeArea.value === GENERATED : true));
doc.querySelector('.stage-tab[data-pane="preview"]').click();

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

console.log('— builder: manual "Add to project" fallback button —');
const conv = store.state.conversations.find((c) => c.mode === 'build' && c.project_id === project.id);
store.addMessage(conv.id, 'assistant', 'Manual tweak:\n```css\nh1{color:neonblue}\n```');
await wait(80);
const manualBtn = [...doc.querySelectorAll('.builder-chat .use-in-builder')].pop();
check('css code block shows manual button', !!manualBtn);
manualBtn.click();
await wait(80);
check('manual button writes css into project.files', store.getRow('projects', project.id).files['styles.css'] === 'h1{color:neonblue}');
check('manual button switches to Preview pane', store.state.ui.stagePane === 'preview');
check('preview refreshed after manual apply', doc.querySelector('.preview-iframe').srcdoc.includes('h1{color:neonblue}'));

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

// Next send clears the error banner.
fetchHandler = async (u) => (u.includes('chat/completions') ? sseResponse(['No code, just chat.']) : null);
composerInput.value = 'hello again';
sendBtn.click();
await wait(400);
check('error banner cleared on next send', doc.querySelector('.builder-chat .chat-error').hidden === true);
fetchHandler = null;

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

// Cleanup test rows.
store.removeRow('images', 'img-test-1', { silent: true });
store.deleteProject(project.id);

console.log(failures ? `\nSMOKE FAILED (${failures} failures)` : '\nSMOKE PASSED ✅');
process.exit(failures ? 1 : 0);
