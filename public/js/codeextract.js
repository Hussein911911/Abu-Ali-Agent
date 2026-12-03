/**
 * Robust code-artifact extraction from AI responses (Builder mode).
 *
 * Understands all the shapes models actually emit:
 *   - fenced blocks: ```html / ```css / ```js (any case, ``` or ~~~, CRLF,
 *     info strings, unterminated while streaming)
 *   - filename-as-language fences: ```index.html, ```styles.css …
 *   - custom file tags: <file name="index.html"> … </file>
 *     (also path= / filename= attributes; unterminated while streaming)
 *   - bare HTML documents with no fences at all
 *
 * Returns { html, files, found }:
 *   html  → latest index.html content (or null)
 *   files → { 'styles.css': '…', 'script.js': '…', 'about.html': '…' }
 *   found → true when at least one artifact was extracted
 */

const HTML_EXT = /\.html?$/i;
const CSS_EXT = /\.css$/i;
const JS_EXT = /\.(js|mjs|jsx)$/i;

export function sanitizeFileName(name, fallback = '') {
  let n = String(name || '').trim().replace(/\\/g, '/');
  n = n.replace(/[<>:"|?*\u0000-\u001f]/g, '');
  n = n.split('/').filter((seg) => seg && seg !== '.' && seg !== '..').join('/');
  n = n.slice(0, 120);
  return n || fallback;
}

export function isHtmlLang(lang) {
  return /^(html|htm|xhtml)$/i.test(lang || '') || HTML_EXT.test(lang || '');
}
export function isCssLang(lang) {
  return /^css$/i.test(lang || '') || CSS_EXT.test(lang || '');
}
export function isJsLang(lang) {
  return /^(js|javascript|jsx|mjs)$/i.test(lang || '') || JS_EXT.test(lang || '');
}

function looksLikeHtml(s) {
  return /<!doctype html|<html[\s>]|<head[\s>]|<body[\s>]/i.test(s || '');
}
function looksLikeCss(s) {
  const t = (s || '').trim();
  return !/<[a-z!]/i.test(t) && /[.#@a-z][^{}]*\{[^}]*\}/i.test(t);
}

/** Scan fenced code blocks line-by-line (tolerates streaming / no closing fence). */
function scanFences(src) {
  const items = [];
  const lines = src.split('\n');
  const offsets = [];
  let pos = 0;
  for (const l of lines) { offsets.push(pos); pos += l.length + 1; }
  let i = 0;
  while (i < lines.length) {
    const m = lines[i].match(/^[ \t]*(`{3,}|~{3,})[ \t]*([a-zA-Z0-9_+./-]*)/);
    if (m) {
      const marker = m[1][0];
      const lang = m[2] || '';
      const closeRe = marker === '`' ? /^[ \t]*`{3,}[ \t]*$/ : /^[ \t]*~{3,}[ \t]*$/;
      let j = i + 1;
      while (j < lines.length && !closeRe.test(lines[j])) j++;
      items.push({
        at: offsets[i],
        end: j < lines.length ? offsets[j] + lines[j].length : src.length,
        kind: 'fence',
        lang,
        code: lines.slice(i + 1, j).join('\n'),
        complete: j < lines.length,
      });
      i = j + 1;
    } else i++;
  }
  return items;
}

/** Strip an inner code fence if a <file> body wraps its content in one. */
function unwrapInnerFence(body) {
  const t = body.trim();
  if (/^(`{3,}|~{3,})/.test(t)) {
    const inner = scanFences(t);
    if (inner.length) return inner[0].code;
  }
  return body;
}

/**
 * Main entry: extract every code artifact from a (possibly partial) response.
 */
export function extractCodeArtifacts(text) {
  const out = { html: null, files: {}, found: false };
  if (!text || !String(text).trim()) return out;
  const src = String(text).replace(/\r\n?/g, '\n');

  const takeHtml = (code) => {
    const t = (code || '').trim();
    if (t) { out.html = t; out.found = true; }
  };
  const takeNamed = (name, code) => {
    const t = (code || '').trim();
    if (!t) return;
    const n = sanitizeFileName(name);
    if (!n) { if (looksLikeHtml(t)) takeHtml(t); return; }
    if (HTML_EXT.test(n)) {
      if (n.toLowerCase() === 'index.html') takeHtml(t);
      else { out.files[n] = t; out.found = true; }
    } else {
      out.files[n] = t; out.found = true;
    }
  };
  const appendTyped = (name, code) => {
    const t = (code || '').trim();
    if (!t) return;
    out.files[name] = out.files[name] ? `${out.files[name]}\n\n${t}` : t;
    out.found = true;
  };

  // 1) <file …> tags (with ranges so fences inside them aren't double-counted)
  const tagRanges = [];
  const items = [];
  const tagRe = /<file\b([^>]*)>([\s\S]*?)(?:<\/file\s*>|$)/gi;
  for (const m of src.matchAll(tagRe)) {
    const attrs = m[1] || '';
    const nameM = attrs.match(/(?:name|path|filename|file)\s*=\s*["']([^"']+)["']/i);
    items.push({
      at: m.index,
      kind: 'file',
      name: nameM ? nameM[1] : '',
      code: unwrapInnerFence(m[2] || ''),
    });
    tagRanges.push([m.index, m.index + m[0].length]);
  }

  // 2) fenced blocks outside file tags
  for (const f of scanFences(src)) {
    if (tagRanges.some(([a, b]) => f.at >= a && f.at < b)) continue;
    items.push(f);
  }

  items.sort((a, b) => a.at - b.at);
  for (const it of items) {
    if (it.kind === 'file') {
      if (it.name) takeNamed(it.name, it.code);
      else if (looksLikeHtml(it.code)) takeHtml(it.code);
      continue;
    }
    const lang = it.lang || '';
    const code = it.code || '';
    if (isHtmlLang(lang)) {
      // Mislabelled fence: pure CSS inside ```html → treat as CSS.
      if (looksLikeCss(code) && !/<[a-z!]/i.test(code)) appendTyped('styles.css', code);
      else takeHtml(code);
    } else if (isCssLang(lang)) {
      appendTyped(isCssLang(lang) && lang.includes('.') ? sanitizeFileName(lang, 'styles.css') : 'styles.css', code);
    } else if (isJsLang(lang)) {
      appendTyped(lang.includes('.') ? sanitizeFileName(lang, 'script.js') : 'script.js', code);
    } else if (!lang && looksLikeHtml(code)) {
      takeHtml(code);
    } else if (/^[a-z0-9_./-]+\.(html?|css|js|mjs|json|svg|txt|md)$/i.test(lang)) {
      takeNamed(lang, code);
    }
    // other languages (python, bash, …) are not website files → ignored
  }

  // 3) fallback: bare HTML document, no fences/tags at all
  if (!out.found && items.length === 0 && looksLikeHtml(src)) {
    const start = src.search(/<!doctype html|<html[\s>]/i);
    if (start >= 0) {
      const closeIdx = src.toLowerCase().lastIndexOf('</html>');
      const end = closeIdx >= 0 ? closeIdx + '</html>'.length : src.length;
      takeHtml(src.slice(start, end));
    }
  }

  return out;
}

/** Map a fence language (or filename-lang) to the project file it belongs to.
 *  Returns null for languages that aren't website project files. */
export function fileNameForLang(lang, code = '') {
  const l = (lang || '').toLowerCase();
  if (isHtmlLang(l)) return (l.includes('.') && !/^index\.html?$/i.test(l)) ? sanitizeFileName(l) : 'index.html';
  if (isCssLang(l)) return l.includes('.') ? sanitizeFileName(l, 'styles.css') : 'styles.css';
  if (isJsLang(l)) return l.includes('.') ? sanitizeFileName(l, 'script.js') : 'script.js';
  if (!l && looksLikeHtml(code)) return 'index.html';
  if (/^[a-z0-9_./-]+\.(html?|css|js|mjs|json|svg|txt|md)$/i.test(l)) return sanitizeFileName(l);
  return null;
}

/**
 * Split a response into ordered segments for display:
 *   {type:'prose', text}
 *   {type:'code', lang, name, code, complete}
 * `name` is the project file the block maps to (null → non-project snippet).
 * `complete` is false for unclosed fences / <file> tags (truncation signal).
 */
export function splitCodeSegments(text) {
  const segments = [];
  if (!text || !String(text).trim()) return segments;
  const src = String(text).replace(/\r\n?/g, '\n');

  const tagRanges = [];
  const items = [];
  const tagRe = /<file\b([^>]*)>([\s\S]*?)(<\/file\s*>|$)/gi;
  for (const m of src.matchAll(tagRe)) {
    const attrs = m[1] || '';
    const nameM = attrs.match(/(?:name|path|filename|file)\s*=\s*["']([^"']+)["']/i);
    const code = unwrapInnerFence(m[2] || '');
    const name = nameM ? sanitizeFileName(nameM[1]) : (looksLikeHtml(code) ? 'index.html' : '');
    const lang = /\.css$/i.test(name) ? 'css' : /\.(js|mjs|jsx)$/i.test(name) ? 'js' : /\.html?$/i.test(name) ? 'html' : '';
    items.push({ at: m.index, end: m.index + m[0].length, lang, name, code, complete: Boolean(m[3]) });
    tagRanges.push([m.index, m.index + m[0].length]);
  }
  for (const f of scanFences(src)) {
    if (tagRanges.some(([a, b]) => f.at >= a && f.at < b)) continue;
    items.push({ at: f.at, end: f.end, lang: f.lang, name: fileNameForLang(f.lang, f.code), code: f.code, complete: f.complete });
  }
  items.sort((a, b) => a.at - b.at);

  let cursor = 0;
  for (const it of items) {
    const prose = src.slice(cursor, it.at).trim();
    if (prose) segments.push({ type: 'prose', text: prose });
    segments.push({ type: 'code', lang: it.lang || '', name: it.name || null, code: it.code, complete: it.complete });
    cursor = it.end;
  }
  const tail = src.slice(cursor).trim();
  if (tail) segments.push({ type: 'prose', text: tail });
  return segments;
}

/** Build artifacts from a single rendered code block (manual button path). */
export function artifactsFromCodeBlock(lang, code) {
  const l = (lang || '').toLowerCase();
  if (isHtmlLang(l) || (!l && looksLikeHtml(code))) {
    if (l.includes('.') && !/^index\.html?$/i.test(l)) {
      return { html: null, files: { [sanitizeFileName(l)]: code }, found: true };
    }
    return { html: code, files: {}, found: true };
  }
  if (isCssLang(l)) return { html: null, files: { [l.includes('.') ? sanitizeFileName(l, 'styles.css') : 'styles.css']: code }, found: true };
  if (isJsLang(l)) return { html: null, files: { [l.includes('.') ? sanitizeFileName(l, 'script.js') : 'script.js']: code }, found: true };
  if (/^[a-z0-9_./-]+\.[a-z0-9]+$/i.test(l)) return { html: null, files: { [sanitizeFileName(l)]: code }, found: true };
  return { html: null, files: {}, found: false };
}

/**
 * Compose a project's files into one previewable HTML document:
 * referenced <link>/<script src> tags are inlined; unreferenced CSS/JS files
 * are injected before </head> / </body>. Extra .html pages are left alone.
 */
export function composeProjectHtml(project) {
  let html = project?.html || '';
  const files = project?.files || {};
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const inject = (doc, anchor, snippet) => {
    const i = doc.toLowerCase().lastIndexOf(anchor);
    if (i >= 0) return doc.slice(0, i) + snippet + '\n' + doc.slice(i);
    return doc + '\n' + snippet;
  };
  for (const [name, content] of Object.entries(files)) {
    if (!content || !content.trim()) continue;
    if (CSS_EXT.test(name)) {
      const re = new RegExp(`<link\\b[^>]*href\\s*=\\s*["'](?:\\./)?${escapeRe(name)}["'][^>]*>`, 'i');
      const style = `<style>\n${content}\n</style>`;
      html = re.test(html) ? html.replace(re, () => style) : inject(html, '</head>', style);
    } else if (JS_EXT.test(name)) {
      const safe = content.replace(/<\/script/gi, '<\\/script');
      const re = new RegExp(`<script\\b[^>]*src\\s*=\\s*["'](?:\\./)?${escapeRe(name)}["'][^>]*>\\s*</script>`, 'i');
      const script = `<script>\n${safe}\n</script>`;
      html = re.test(html) ? html.replace(re, () => script) : inject(html, '</body>', script);
    }
  }
  return html;
}
