/**
 * Headless smoke test (jsdom): boots the real app, switches through every
 * tab, and unit-checks the markdown renderer + HTML extractor.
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

// Wire browser globals for the ES modules.
for (const key of ['window', 'document', 'localStorage', 'location', 'history',
  'HTMLElement', 'Element', 'Node', 'CustomEvent', 'Event', 'KeyboardEvent',
  'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  try {
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  } catch { /* some globals are read-only in Node; ignore */ }
}
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
}
globalThis.matchMedia = window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
window.matchMedia = globalThis.matchMedia;

// Mock fetch: config endpoint + block everything else (no network in tests).
const realFetch = globalThis.fetch;
globalThis.fetch = window.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('api/config')) {
    return { ok: true, status: 200, json: async () => ({ supabaseUrl: '', supabaseKey: '' }) };
  }
  if (u.startsWith('http://localhost:3000')) {
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  }
  throw new Error(`[smoke] network blocked: ${u.slice(0, 80)}`);
};

let failures = 0;
const check = (name, cond) => {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.error(`  ✗ ${name}`); }
};

console.log('— unit checks —');
const { renderMarkdown } = await import('../public/js/markdown.js');
const md = renderMarkdown('# Title\n\nSome **bold** and `code`.\n\n```html\n<!doctype html><html><body>Hi</body></html>\n```\n\n- one\n- two\n');
check('markdown heading', md.includes('<h3'));
check('markdown bold', md.includes('<strong>bold</strong>'));
check('markdown code block + builder hook', md.includes('md-codeblock') && md.includes('use-in-builder'));
check('markdown list', md.includes('<li>one</li>'));
check('markdown escapes html', renderMarkdown('<script>alert(1)</script>').includes('&lt;script&gt;'));

const { extractHtml, slugify, b64FromText, b64ToText } = await import('../public/js/util.js');
check('extractHtml complete block', extractHtml('blah\n```html\n<!doctype html><html>x</html>\n```\nend') === '<!doctype html><html>x</html>');
check('extractHtml streaming (unterminated)', extractHtml('```html\n<!doctype html><html>partial') === '<!doctype html><html>partial');
check('extractHtml none', extractHtml('no code here') === null);
check('slugify', slugify('My Café — Baghdad!') === 'my-cafe-baghdad');
check('base64 roundtrip (unicode)', b64ToText(b64FromText('مرحبا — hello ✓')) === 'مرحبا — hello ✓');

console.log('— app boot —');
await import('../public/js/app.js');
await new Promise((r) => setTimeout(r, 250)); // let boot() settle

const doc = window.document;
check('tabs rendered', doc.querySelectorAll('#tabs .tab-btn').length === 4);
check('bottom nav rendered', doc.querySelectorAll('#bottom-nav .bottom-btn').length === 4);
check('chat view mounted', !!doc.querySelector('.chat-panel'));
check('sync pill present', !!doc.querySelector('#sync-pill'));
check('studio handle exposed', !!window.studio);

console.log('— tab switching —');
for (const tab of ['builder', 'images', 'settings', 'chat']) {
  window.studio.switchTab(tab);
  await new Promise((r) => setTimeout(r, 60));
  const markers = {
    builder: '.builder-empty, .builder',
    images: '.images-view',
    settings: '.settings-view',
    chat: '.chat-panel',
  };
  check(`${tab} view renders`, !!doc.querySelector(markers[tab]));
}

console.log('— store + builder flows —');
const store = await import('../public/js/store.js');
const project = store.createProject('Smoke Site', '<!doctype html><html><head><title>t</title></head><body>ok</body></html>');
store.setUI({ projectId: project.id });
window.studio.switchTab('builder');
await new Promise((r) => setTimeout(r, 80));
check('builder mounts with project', !!doc.querySelector('.builder .preview-iframe'));
check('project select lists project', doc.querySelector('.project-select')?.textContent.includes('Smoke Site'));
const iframe = doc.querySelector('.preview-iframe');
check('preview srcdoc has shim + content', iframe && iframe.srcdoc.includes('localStorage') && iframe.srcdoc.includes('ok'));
check('build conversation auto-created', store.state.conversations.some((c) => c.mode === 'build' && c.project_id === project.id));

// image record lifecycle (no network — just store + grid rendering)
store.putRow('images', { id: 'img-test-1', prompt: 'golden falcon', url: 'https://example.com/x.jpg', width: 1024, height: 1024, model: 'flux', seed: 7, status: 'ready', created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
window.studio.switchTab('images');
await new Promise((r) => setTimeout(r, 60));
check('image card renders', !!doc.querySelector('.img-card[data-id="img-test-1"]'));
check('image insert button present', !!doc.querySelector('.img-insert'));

// settings persistence
window.studio.switchTab('settings');
await new Promise((r) => setTimeout(r, 60));
const keyInput = doc.querySelector('.provider-card[data-provider="groq"] .provider-key');
keyInput.value = 'gsk_test_123';
keyInput.dispatchEvent(new window.Event('change', { bubbles: true }));
check('provider key persists to settings', store.state.settings.keys.groq === 'gsk_test_123');
store.flushSave();
check('localStorage persisted', (window.localStorage.getItem('abu-ali-studio:v1') || '').includes('gsk_test_123'));

// cleanup test rows so the smoke run doesn't pollute real state files
store.removeRow('images', 'img-test-1', { silent: true });
store.deleteProject(project.id);

console.log(failures ? `\nSMOKE FAILED (${failures} failures)` : '\nSMOKE PASSED ✅');
process.exit(failures ? 1 : 0);
