/**
 * Compact, dependency-free Markdown renderer for chat messages.
 * Supports: fenced code blocks (with copy / open-in-builder hooks), headings,
 * bold/italic/strikethrough, inline code, links, images, lists, blockquotes,
 * tables and horizontal rules. All HTML is escaped before inline transforms.
 */
import { esc, b64FromText } from './util.js';
import { splitCodeSegments } from './codeextract.js';
import { icon } from './icons.js';

function safeUrl(url) {
  const u = String(url || '').trim();
  if (/^(https?:|mailto:|#|\/|\.\/|\.\.\/)/i.test(u)) return u;
  if (/^data:image\//i.test(u)) return u;
  return '';
}

function inline(text) {
  // Protect literal code before normalizing prose. Do this per inline field,
  // not on the whole source: newlines must not split table rows/list items.
  const codes = [];
  let raw = String(text).replace(/`([^`\n]+)`/g, (_, c) => {
    codes.push(esc(c));
    return `\u0000${codes.length - 1}\u0000`;
  });
  raw = raw.replace(/<br\s*\/?\s*>/gi, '\n');
  let s = esc(raw);
  // Protect rendered image elements from subsequent inline markup transforms.
  const images=[];
  // images
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, url) => {
    const u = safeUrl(url);
    if(!u)return alt;
    images.push(`<img src="${u}" alt="${alt}" class="md-img" loading="lazy" decoding="async">`);
    return `\u0001${images.length-1}\u0001`;
  });
  // links
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const u = safeUrl(url);
    return u ? `<a href="${u}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
  });
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?;:]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?;:]|$)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/\n/g, '<br>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code class="md-code">${codes[Number(i)]}</code>`);
  s=s.replace(/\u0001(\d+)\u0001/g,(_,i)=>images[Number(i)]);
  return s;
}

function codeBlockHtml(lang, raw, opts = {}) {
  const b64 = b64FromText(raw);
  const l = (lang || '').toLowerCase();
  const isHtml = /^(html|htm|xhtml)$/.test(l) || /\.html?$/.test(l) || /^\s*(<!doctype html|<html)/i.test(raw);
  const isCssJs = /^(css|js|javascript|jsx|mjs)$/.test(l) || /\.(css|js|mjs|jsx)$/.test(l);
  const actionBtn = isHtml
    ? `<button class="mini-btn use-in-builder" type="button">⚡ Preview in workspace</button>`
    : (isCssJs && opts.builderButtons
      ? `<button class="mini-btn use-in-builder" type="button">⚡ Add to project</button>`
      : '');
  return `<div class="md-codeblock" data-code="${b64}" data-lang="${esc(lang || 'text')}">
    <div class="md-codeblock-head">
      <span class="md-codeblock-lang">${esc(lang || 'code')}</span>
      <span class="md-codeblock-actions">
        ${actionBtn}
        <button class="mini-btn copy-code" type="button">Copy</button>
      </span>
    </div>
    <pre><code>${esc(raw)}</code></pre>
  </div>`;
}

function renderTable(rows) {
  const cells = (line) => line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  let html = '<div class="md-table-wrap" role="region" aria-label="جدول قابل للتمرير / Scrollable table" tabindex="0"><table class="md-table"><thead><tr>';
  html += head.map((h) => `<th dir="auto" scope="col">${inline(h)}</th>`).join('');
  html += '</tr></thead><tbody>';
  for (const r of body) {
    html += '<tr>' + head.map((_, i) => `<td dir="auto">${inline(r[i] ?? '')}</td>`).join('') + '</tr>';
  }
  return html + '</tbody></table></div>';
}

/* ================= Builder-mode rendering =================
 * Code never dumps into the chat stream: each block becomes a compact
 * artifact card (file name, size, saved/incomplete status, quick actions).
 * Non-project snippets (python, bash, …) collapse into <details>.
 */

function fmtBytes(n) {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

function artifactCardHtml(seg, { streaming, inlinePreview = false }) {
  const name = seg.name;
  const ext = /\.css$/i.test(name) ? 'css' : /\.(js|mjs|jsx)$/i.test(name) ? 'js' : 'html';
  const ic = ext === 'css' ? 'spark' : ext === 'js' ? 'code' : 'globe';
  const size = fmtBytes(new TextEncoder().encode(seg.code || '').length);
  const b64 = b64FromText(seg.code || '');
  let status;
  if (!seg.complete && streaming) status = `<span class="spinner"></span> writing… ${size}`;
  else if (!seg.complete) status = `<span class="artifact-warn">${icon('alert')} cut short — may be incomplete</span>`;
  else status = `Ready · ${size} ✓`;
  const previewBtn = ext === 'html' ? `<button class="mini-btn artifact-preview" type="button">${icon('eye')} Preview</button>` : '';
  const live = inlinePreview && ext === 'html' && seg.complete && (seg.code || '').length < 200000;
  return `<div class="artifact-card artifact-${ext} ${seg.complete ? '' : 'artifact-partial'}${live ? ' has-inline-preview' : ''}" data-status="${seg.complete ? 'ready' : streaming ? 'writing' : 'incomplete'}" role="group" aria-label="File ${esc(name)}" data-file="${esc(name)}" data-lang="${esc(seg.lang)}" data-code="${b64}">
    <div class="artifact-row">
    <span class="artifact-icon">${icon(ic)}</span>
    <button type="button" class="artifact-info ${ext === 'html' ? 'artifact-preview' : 'artifact-code'}" title="Open ${esc(name)}"><b>${esc(name)}</b><small>${status}</small></button>
    <span class="artifact-actions">
      ${previewBtn}
      <button class="mini-btn artifact-code" type="button">${icon('code')} Code</button>
      <button class="mini-btn artifact-copy" type="button" title="Copy file contents">${icon('copy')}</button>
    </span>
    </div>
    ${live ? `<iframe class="artifact-inline-preview" sandbox="allow-scripts" referrerpolicy="no-referrer" loading="lazy" title="${esc(name)} — معاينة حية" srcdoc="${esc(seg.code || '')}"></iframe>` : ''}
  </div>`;
}

function collapsedSnippetHtml(seg) {
  const b64 = b64FromText(seg.code || '');
  const size = fmtBytes(new TextEncoder().encode(seg.code || '').length);
  return `<details class="md-codeblock code-collapse" data-code="${b64}" data-lang="${esc(seg.lang || 'text')}">
    <summary>${icon('code')} ${esc(seg.lang || 'code')} snippet · ${size}${seg.complete ? '' : ' · ⚠ cut short'}
      <button class="mini-btn copy-code" type="button">Copy</button>
    </summary>
    <pre><code>${esc(seg.code || '')}</code></pre>
  </details>`;
}

export function renderBuilderMessage(text, { streaming = false, inlinePreview = false } = {}) {
  if (!text) return '';
  const segs = splitCodeSegments(text);
  if (!segs.some((s) => s.type === 'code')) return renderMarkdown(text);
  const parts = [];
  for (const s of segs) {
    if (s.type === 'prose') parts.push(renderMarkdown(s.text));
    else parts.push(s.name ? artifactCardHtml(s, { streaming, inlinePreview }) : collapsedSnippetHtml(s));
  }
  return parts.join('\n');
}

export function renderMarkdown(text, opts = {}) {
  if (!text) return '';
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  let para = [];

  const flushPara = () => {
    if (para.length) {
      out.push(`<p dir="auto">${para.map(inline).join('<br>')}</p>`);
      para = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    // fenced code block (``` or ~~~, info strings tolerated, unterminated while streaming)
    const fence = line.match(/^\s*(?:`{3,}|~{3,})[ \t]*([a-zA-Z0-9_+./-]*)/);
    if (fence) {
      flushPara();
      const lang = fence[1] || '';
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*(?:`{3,}|~{3,})\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++; // skip closing fence (or EOF)
      out.push(codeBlockHtml(lang, buf.join('\n'), opts));
      continue;
    }

    if (/^\s*$/.test(line)) { flushPara(); i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { flushPara(); const n = h[1].length; out.push(`<h${n + 2} class="md-h" dir="auto">${inline(h[2])}</h${n + 2}>`); i++; continue; }

    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { flushPara(); out.push('<hr class="md-hr">'); i++; continue; }

    if (/^\s*&gt;|^\s*>/.test(line)) {
      flushPara();
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      out.push(`<blockquote dir="auto">${buf.map(inline).join('<br>')}</blockquote>`);
      continue;
    }

    // table
    if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1]) && /-/.test(lines[i + 1])) {
      flushPara();
      const rows = [line];
      i++;
      while (i < lines.length && /\|/.test(lines[i]) && !/^\s*$/.test(lines[i])) { rows.push(lines[i]); i++; }
      out.push(renderTable(rows));
      continue;
    }

    // lists (single level + 2-space nested)
    const ul = line.match(/^(\s*)[-*+]\s+(.*)$/);
    const ol = line.match(/^(\s*)\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      const tag = ordered ? 'ol' : 'ul';
      const items = [];
      while (i < lines.length) {
        const m = ordered ? lines[i].match(/^(\s*)\d+[.)]\s+(.*)$/) : lines[i].match(/^(\s*)[-*+]\s+(.*)$/);
        if (!m) break;
        items.push({ indent: m[1].length, text: m[2] });
        i++;
      }
      let html = `<${tag} dir="auto">`;
      let openSub = false;
      for (let k = 0; k < items.length; k++) {
        const it = items[k];
        const next = items[k + 1];
        if (it.indent >= 2 && k > 0) {
          if (!openSub) { html += `<${tag} dir="auto">`; openSub = true; }
          html += `<li dir="auto">${inline(it.text)}</li>`;
          if (!next || next.indent < 2) { html += `</${tag}></li>`; openSub = false; }
        } else {
          if (openSub) { html += `</${tag}></li>`; openSub = false; }
          html += `<li dir="auto">${inline(it.text)}`;
          if (next && next.indent >= 2) { /* sub-list opens on next iteration */ }
          else html += '</li>';
        }
      }
      if (openSub) html += `</${tag}></li>`;
      html += `</${tag}>`;
      out.push(html);
      continue;
    }

    para.push(line);
    i++;
  }
  flushPara();
  return out.join('\n');
}
