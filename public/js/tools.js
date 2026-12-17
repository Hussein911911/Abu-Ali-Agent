import {activeWorkspaceId} from './store.js';
import { CONTINUITY_INSTRUCTIONS, budgetTurns, clipContext, textContext } from './conversation-context.js';
import { RESPONSE_STYLE } from './response-style.js';
import { providerAvailable, providerOrder, ensureProviderAccess } from './provider-access.js';
import { runtime } from './security.js';
/**
 * أبو علي — modular toolset.
 *
 * Six specialized tools that the Groq-led orchestrator (agent.js) selects and
 * invokes behind the scenes. Every tool:
 *   • respects configured API keys (degrades gracefully when missing),
 *   • enforces a strict timeout and never blocks the UI,
 *   • reports live Arabic status via onStatus(stage, tag).
 *
 * Pure helpers (applyPatches, parsePatchResponse, extractReadableText, …) are
 * exported separately so they can be unit-tested without network access.
 */
import { state, setSettings } from './store.js';
import { streamChat, visionAnalyze, modelsFor, taskModelFor, PROVIDERS, isGatewayAccessError, retryableAutoError } from './ai.js';
import { pushProject, readRepoFile, listRepoTree } from './github.js';
import { uuid, nowISO } from './util.js';

export const TOOLS = {
  patch_code:        { id: 'patch_code',        label: 'Surgical code patch',      stages: ['editing'] },
  fix_preview_error: { id: 'fix_preview_error', label: 'Preview error auto-fixer', stages: ['inspecting', 'editing'] },
  read_url:          { id: 'read_url',          label: 'URL & docs reader',        stages: ['searching'] },
  memory_store:      { id: 'memory_store',      label: 'Persistent memory',        stages: ['planning', 'thinking'] },
  github_tool:       { id: 'github_tool',       label: 'GitHub repo & files',      stages: ['syncing', 'working'] },
  vision_to_ui:      { id: 'vision_to_ui',      label: 'Vision-to-UI',             stages: ['analyzing', 'working'] },
};
export const TOOL_IDS = Object.keys(TOOLS);

/* ---------------- shared utilities ---------------- */

const hasKey = (p) => providerAvailable(p);

function combinedSignal(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') return AbortSignal.any([a, b]);
  const ctl = new AbortController();
  const on = () => ctl.abort();
  if (a.aborted || b.aborted) ctl.abort();
  else { a.addEventListener('abort', on, { once: true }); b.addEventListener('abort', on, { once: true }); }
  return ctl.signal;
}

function withTimeout(ms, external) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  return { signal: combinedSignal(external, ctl.signal), done: () => clearTimeout(timer) };
}

/** Pick a code engine for tool-internal generation (NVIDIA Qwen → Gemini → OpenRouter → Groq). */
export function codeEngine() {
  for (const p of providerOrder(['nvidia', 'gemini', 'openrouter', 'groq'])) {
    if (hasKey(p)) { const m = taskModelFor(p,'code'); if (m) return { provider: p, model: m }; }
  }
  return null;
}

// Tool-internal streams are buffered, so retry only before any token arrives.
async function streamToolCode(options, preferred) {
  const candidates = [preferred, ...providerOrder(['nvidia', 'gemini', 'openrouter', 'groq'])
    .filter(p => p !== preferred.provider).map(provider => ({ provider, model: taskModelFor(provider,'code') }))];
  let lastError;
  for (const engine of candidates.filter(e => e.model)) {
    let started = false;
    const attempt=withTimeout(20_000,options.signal);
    try {
      const result = await streamChat({ ...options, ...engine, signal:attempt.signal, onToken: () => { started = true; } });
      Object.assign(preferred, engine);
      return result;
    } catch (error) {
      const failure=attempt.signal.aborted&&!options.signal?.aborted?Object.assign(new Error('Code provider timed out.'),{code:'TIMEOUT'}):error;
      if (options.signal?.aborted || started || !retryableAutoError(failure)) throw failure;
      lastError = failure;
    } finally {attempt.done();}
  }
  throw lastError || new Error('No code engine available');
}

function formatFiles(files, cap = 14000) {
  let out = '';
  for (const [name, content] of Object.entries(files || {})) {
    const block = `\n<file name="${name}">\n${content || ''}\n</file>\n`;
    if (out.length + block.length > cap) { out += `\n<file name="${name}">…(truncated)…</file>\n`; continue; }
    out += block;
  }
  return out;
}

/* ================= 1. patch_code ================= */

const PATCH_SYSTEM = `You are أبو علي's surgical patch engine. Given the current project files and a LOCALIZED edit request, output ONLY a JSON array of precise search/replace patches:
[{"file":"index.html","search":"<exact existing snippet>","replace":"<new snippet>"}]
Rules: "search" MUST match the existing file verbatim (including whitespace and case). Change ONLY what the request asks; preserve every other feature, style and data. Keep each patch minimal and unambiguous. If the edit truly cannot be expressed as search/replace, output []. No prose, no code fences — raw JSON only.`;

/** Robustly parse a patch JSON array out of a model response. */
export function parsePatchResponse(text) {
  if (!text) return [];
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const tryParse = (str) => { try { return JSON.parse(str); } catch { return null; } };
  let data = tryParse(s);
  if (!data) {
    const arr = s.match(/\[[\s\S]*\]/);
    if (arr) data = tryParse(arr[0]);
  }
  if (!data) {
    const obj = s.match(/\{[\s\S]*\}/);
    if (obj) data = tryParse(obj[0]);
  }
  if (data && !Array.isArray(data) && Array.isArray(data.patches)) data = data.patches;
  if (!Array.isArray(data)) return [];
  return data
    .filter((p) => p && typeof p.search === 'string' && typeof p.replace === 'string')
    .map((p) => ({ file: String(p.file || 'index.html'), search: p.search, replace: p.replace }));
}

/**
 * Apply search/replace patches to a files map. Replaces the FIRST occurrence of
 * each search string, preserving everything else. Returns the new files plus
 * applied/missed lists so the caller can fall back to full generation.
 */
export function applyPatches(files, patches) {
  const out = { ...(files || {}) };
  const applied = [];
  const missed = [];
  for (const p of patches || []) {
    const name = p.file || 'index.html';
    const content = out[name];
    if (typeof content !== 'string' || !p.search) { missed.push({ file: name, search: p.search }); continue; }
    const idx = content.indexOf(p.search);
    if (idx < 0) { missed.push({ file: name, search: p.search }); continue; }
    out[name] = content.slice(0, idx) + p.replace + content.slice(idx + p.search.length);
    applied.push({ file: name, search: p.search });
  }
  return { files: out, applied, missed };
}

/** Generate + apply surgical patches. Falls back (ok:false) when nothing matches. */
export async function patchCodeTool({ request, files, engine, signal, onStatus }) {
  await ensureProviderAccess();
  const eng = engine || codeEngine();
  if (!eng) return { ok: false, fallback: true, reason: 'NO_ENGINE', files };
  onStatus?.('editing', 'Patch');
  const t = withTimeout(95_000, signal);
  try {
    const { text } = await streamToolCode({
      provider: eng.provider, model: eng.model, system: PATCH_SYSTEM,
      messages: [{ role: 'user', content: `Current files:${formatFiles(files)}\n\nEdit request: ${request}\n\nReturn the JSON patch array.` }],
      signal: t.signal,
    }, eng);
    const patches = parsePatchResponse(text);
    if (!patches.length) return { ok: false, fallback: true, reason: 'NO_PATCHES', files };
    const res = applyPatches(files, patches);
    if (!res.applied.length || res.missed.length) {
      return { ok: false, fallback: true, reason: 'UNMATCHED', files, missed: res.missed };
    }
    return { ok: true, files: res.files, applied: res.applied, engine: eng };
  } catch (e) {
    if (signal?.aborted || e?.name === 'AbortError') throw e;
    return { ok: false, fallback: true, reason: e?.code || 'ERROR', message: e?.message, files };
  } finally { t.done(); }
}

/* ================= 2. fix_preview_error ================= */

const FIX_SYSTEM = `You are أبو علي's preview debugger. You receive a runtime/console error from the live preview and the current project files. Diagnose the root cause and output ONLY a JSON array of minimal search/replace patches that fix it:
[{"file":"index.html","search":"<exact existing snippet>","replace":"<fixed snippet>"}]
"search" must match the file verbatim. Fix the actual bug; preserve all other features and data. If a full rewrite is unavoidable, output []. Raw JSON only, no prose.`;

/** Normalize a raw preview error payload into a stable shape + signature. */
export function normalizePreviewError(raw) {
  const r = typeof raw === 'string' ? { message: raw } : (raw || {});
  const message = String(r.message || r.reason || 'Unknown preview error').slice(0, 500);
  const stack = String(r.stack || '').slice(0, 2000);
  const line = r.lineno ?? r.line ?? null;
  const col = r.colno ?? r.col ?? null;
  const source = String(r.source || r.filename || '').slice(0, 300);
  const signature = `${message}|${source}|${line}|${col}`;
  return { message, stack, line, col, source, signature };
}

/** Inspect a preview error and patch the files to fix it. */
export async function fixPreviewErrorTool({ error, files, engine, signal, onStatus }) {
  await ensureProviderAccess();
  const eng = engine || codeEngine();
  const err = normalizePreviewError(error);
  if (!eng) return { ok: false, fallback: true, reason: 'NO_ENGINE', files, error: err };
  onStatus?.('inspecting', 'Fix');
  const t = withTimeout(95_000, signal);
  try {
    const { text } = await streamToolCode({
      provider: eng.provider, model: eng.model, system: FIX_SYSTEM,
      messages: [{ role: 'user', content: `Preview runtime error:\n${err.message}\n${err.stack}\n(at ${err.source}:${err.line}:${err.col})\n\nCurrent files:${formatFiles(files)}\n\nReturn the JSON patch array that fixes this error.` }],
      signal: t.signal,
    }, eng);
    onStatus?.('editing', 'Fix');
    const patches = parsePatchResponse(text);
    const res = applyPatches(files, patches);
    if (!res.applied.length) return { ok: false, fallback: true, reason: 'NO_PATCH', files, error: err };
    return { ok: true, files: res.files, applied: res.applied, error: err, engine: eng };
  } catch (e) {
    if (signal?.aborted || e?.name === 'AbortError') throw e;
    return { ok: false, fallback: true, reason: e?.code || 'ERROR', message: e?.message, files, error: err };
  } finally { t.done(); }
}

/* ================= 3. read_url ================= */

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
export function extractUrls(text) {
  const seen = new Set();
  const out = [];
  for (const m of String(text || '').matchAll(URL_RE)) {
    const u = m[0].replace(/[.,;:]+$/, '');
    if (!seen.has(u)) { seen.add(u); out.push(u); }
  }
  return out.slice(0, 3);
}

/** Extract clean readable text from HTML (strips chrome/scripts/styles). */
export function extractReadableText(html, baseUrl = '') {
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.querySelectorAll('script,style,noscript,nav,footer,header,aside,iframe,svg,form,button').forEach((n) => n.remove());
    const title = (doc.querySelector('title')?.textContent || '').trim();
    const main = doc.querySelector('main,article,[role="main"]') || doc.body;
    const text = (main?.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
    return { title, text: text.slice(0, 6000), url: baseUrl };
  } catch {
    const text = String(html || '')
      .replace(/<(script|style|nav|footer|header|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = (String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || '';
    return { title, text: text.slice(0, 6000), url: baseUrl };
  }
}

/** Fetch a URL and extract readable text; reader-proxy fallback; never throws. */
export async function readUrlTool({ url, signal, onStatus, timeout = 12_000 }) {
  onStatus?.('searching', 'Read');
  const t = withTimeout(timeout, signal);
  const attempt = async (target, isReader) => {
    const res = await fetch(target, { signal: t.signal, headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.text();
    if (isReader) {
      const text = body.replace(/\s+/g, ' ').trim();
      if (!text) throw new Error('empty reader');
      return { ok: true, url, title: '', text: text.slice(0, 6000), via: 'reader' };
    }
    const { title, text } = extractReadableText(body, url);
    if (!text) throw new Error('empty document');
    return { ok: true, url, title, text, via: 'fetch' };
  };
  try {
    return await attempt(url, false);
  } catch (e) {
    if (signal?.aborted) return { ok: false, url, error: 'aborted' };
    try { return await attempt(`https://r.jina.ai/${url}`, true); }
    catch { return { ok: false, url, error: e?.message || 'blocked or offline' }; }
  } finally { t.done(); }
}

/* ================= 4. memory_store ================= */

const MEMORY_CAP = 100;
const PREF_RE = /(?:\b(?:always|prefer|i like|my brand|remember|from now on|use)\b|دائما|دائماً|أفضل|افضل|تذكر|احفظ|من الآن|استخدم)/i;

export function recallMemories({ projectId } = {}) {
  const mems = state.settings.memories || [];
  return mems.filter((m) => (m.workspace_id||'primary')===activeWorkspaceId()&&(!m.project_id || m.project_id === projectId));
}

export function formatMemories(mems) {
  if (!mems?.length) return '';
  return mems.map((m) => `- [${m.kind || 'note'}] ${m.text}`).join('\n');
}

/** Persist a memory (deduped, capped). Syncs via the settings row. */
export function remember({ kind = 'preference', text, projectId = null } = {}) {
  const t = String(text || '').trim().slice(0, 500);
  if (!t) return null;
  const pid = projectId || null;
  const mems = [...(state.settings.memories || [])];
  if (mems.some((m) => (m.workspace_id||'primary')===activeWorkspaceId()&&m.text === t && (m.project_id || null) === pid)) return null;
  const entry = { workspace_id:activeWorkspaceId(), id: uuid(), kind, text: t, project_id: pid, created_at: nowISO() };
  mems.push(entry);
  while (mems.length > MEMORY_CAP) mems.shift();
  setSettings({ memories: mems });
  return entry;
}

/** Heuristically pull durable preferences/rules out of a user message. */
export function detectPreferences(text) {
  const t = String(text || '');
  const out = [];
  const explicit = t.match(/(?:remember|تذكر|احفظ)\s*[:：]?\s*([^\n.]{4,200})/i);
  if (explicit) out.push({ kind: 'rule', text: explicit[1].trim() });
  if (PREF_RE.test(t)) {
    for (const sentence of t.split(/[\n.!?؟]+/)) {
      const s = sentence.trim();
      if (s.length >= 6 && s.length <= 200 && PREF_RE.test(s)) out.push({ kind: 'preference', text: s });
    }
  }
  return out.slice(0, 4);
}

/** Recall relevant memories + auto-save new preferences. Returns prompt suffix. */
export async function memoryTool({ request, projectId, onStatus }) {
  onStatus?.('planning', 'Memory');
  for (const p of detectPreferences(request)) remember({ kind: p.kind, text: p.text, projectId });
  const recalled = recallMemories({ projectId });
  onStatus?.('thinking', 'Memory');
  const block = formatMemories(recalled);
  return {
    recalled,
    systemSuffix: block ? `\n\nPersistent user memories (honor these across sessions):\n${block}` : '',
  };
}

/* ================= 5. github_tool ================= */

const GH_PUSH_RE = /(push|commit|publish|deploy|ادفع|ارفع|انشر|زامن|sync)\b.*\b(github|repo|repository|مستودع|github)|(?:github|repo|repository|مستودع).*\b(push|commit|publish|ادفع|ارفع|انشر|زامن)/i;
const GH_READ_RE = /(read|inspect|structure|tree|list|files?|اقرأ|افحص|هيكل|شجرة|ملفات|استعرض).*\b(github|repo|repository|مستودع)|(?:github|repo|repository|مستودع).*\b(read|inspect|structure|tree|list|files?|اقرأ|افحص|هيكل|شجرة|ملفات)/i;

export function detectGithubAction(text) {
  const t = String(text || '');
  if (GH_PUSH_RE.test(t)) return 'push';
  if (GH_READ_RE.test(t)) return /structure|tree|هيكل|شجرة|list|استعرض/i.test(t) ? 'list' : 'read';
  return null;
}

export async function githubTool({ action, project, path, ref, signal, onStatus }) {

  const repo = project?.github_repo || null;
  onStatus?.('syncing', 'GitHub');
  const t = withTimeout(30_000, signal);
  try {
    if (action === 'push') {
      if (!project) return { ok: false, error: 'NO_PROJECT', message: 'ماكو مشروع نشط للدفع.' };
      const res = await pushProject(project, { onStatus: () => {} });
      onStatus?.('working', 'GitHub');
      return { ok: true, action: 'push', url: res.url, repo: project.github_repo };
    }
    if (!repo) return { ok: false, error: 'NO_REPO', message: 'ماكو مستودع مرتبط بالمشروع — ادفعه أول مرة.' };
    if (action === 'list') {
      const tree = await listRepoTree({ repo, ref: ref || 'HEAD', signal: t.signal });
      return { ok: true, action: 'list', repo, tree };
    }
    const file = await readRepoFile({ repo, path: path || '', ref, signal: t.signal });
    return { ok: true, action: 'read', repo, file };
  } catch (e) {
    if (signal?.aborted) throw e;
    if(t.signal.aborted)return {ok:false,error:'VISION_TIMEOUT',message:'Image analysis timed out. Try a smaller image. / انتهت مهلة تحليل الصورة.'};
    return { ok: false, error: e?.code || 'ERROR', message: e?.message };
  } finally { t.done(); }
}

/* ================= 6. vision_to_ui ================= */

const VISION_SYSTEM = `You are أبو علي's vision-to-UI analyst. Inspect the attached screenshot or UI sketch and produce a precise, build-ready brief for a front-end engineer: layout structure, sections, exact color palette (hex), typography, spacing, components, iconography, and responsive behavior. Be concrete and faithful to the image. Output a concise brief (no code).`;

/** Best available vision engine: Gemini → Groq vision → OpenRouter vision. */
function visionEngines() {
  return providerOrder(['gemini', 'groq', 'openrouter']).map(provider => ({
    provider, model: provider === 'gemini' ? modelsFor(provider)[0]?.id :
      provider === 'groq' ? 'meta-llama/llama-4-scout-17b-16e-instruct' : 'google/gemma-4-31b-it:free',
  })).filter(engine => engine.model);
}
export function visionEngine() { return visionEngines()[0] || null; }

export async function visionToUiTool({ imageDataUrl, request, signal, onStatus, general=false,history=[], provider, model }) {
  await ensureProviderAccess();
  const eng = provider?{provider,model}:visionEngine();
  if (!eng) return { ok: false, error: 'NO_VISION', message: 'ماكو موديل رؤية متاح — أضف مفتاح Gemini أو Groq.' };
  if (!imageDataUrl) return { ok: false, error: 'NO_IMAGE' };
  onStatus?.('analyzing', 'Vision');
  const t = withTimeout(125_000, signal);
  try {
    let brief, lastError;
    for (const candidate of (provider?[{provider,model}]:visionEngines())) {
      const attempt=withTimeout(40_000,t.signal);
      try {
        brief = await visionAnalyze({
          ...candidate, imageDataUrl, history: budgetTurns(history,{maxChars:16000,maxTurnChars:4000,maxTurns:20}), system: general?`Inspect the image carefully and answer the user accurately. State uncertainty; do not invent unseen details.
${RESPONSE_STYLE}
${CONTINUITY_INSTRUCTIONS}`:`${VISION_SYSTEM}
${CONTINUITY_INSTRUCTIONS}`, signal: attempt.signal,
          prompt: general?clipContext(textContext(request||'Describe this image.'),8000):`Analyze this UI image and describe it for recreation as a responsive website.${request ? ` User note: ${clipContext(textContext(request),8000)}` : ''}`,
        });
        Object.assign(eng, candidate);
        lastError = null;
        break;
      } catch (error) {
        const failure=attempt.signal.aborted&&!t.signal.aborted?Object.assign(new Error('Vision provider timed out.'),{code:'TIMEOUT'}):error;
        if (t.signal.aborted || !retryableAutoError(failure)) throw failure;
        lastError = failure;
      } finally {attempt.done();}
    }
    if (lastError) throw lastError;
    onStatus?.('working', 'Vision');
    const out = (brief || '').trim();
    if (!out) return { ok: false, error: 'EMPTY', message: 'ما كدرت أحلل الصورة.' };
    return { ok: true, brief: out, engine: eng };
  } catch (e) {
    if (signal?.aborted) throw e;
    if(t.signal.aborted)return {ok:false,error:'VISION_TIMEOUT',message:'Image analysis timed out. Try a smaller image. / انتهت مهلة تحليل الصورة.'};
    return { ok: false, error: e?.code || 'ERROR', message: e?.message };
  } finally { t.done(); }
}
