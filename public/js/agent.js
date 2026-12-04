/**
 * أبو علي (Abu Ali) — the unified agent.
 *
 * Groq is the PRIMARY engine / orchestrator: it plans, enhances prompts and
 * answers fast chat directly. Specialized work is delegated behind the scenes:
 *   • Web Builder / complex code  → Gemini, then OpenRouter, then Groq
 *   • Image generation            → the built-in Pollinations image tool
 * Every chain only contains providers the user has actually configured, and
 * falls back automatically on rate limits / missing keys / network errors so
 * the agent never gets stuck.
 */
import { state } from './store.js';
import { PROVIDERS, modelsFor, streamChat } from './ai.js';
import {
  TOOLS, extractUrls, detectGithubAction, memoryTool, readUrlTool,
  visionToUiTool, githubTool, patchCodeTool,
} from './tools.js';

export const AGENT_NAME = 'أبو علي';
export const AUTO = 'auto';

/** Live Arabic status stages shown while أبو علي works. */
export const AGENT_STAGES = {
  planning: 'أبو علي يخطط…',
  thinking: 'أبو علي يفكر…',
  writing: 'أبو علي يكتب…',
  working: 'أبو علي يعمل…',
  editing: 'أبو علي يعدّل…',
  inspecting: 'أبو علي يفحص…',
  searching: 'أبو علي يبحث…',
  syncing: 'أبو علي يزامن…',
  analyzing: 'أبو علي يحلل الصورة…',
};

export const hasKey = (p) => !!(state.settings.keys || {})[p];
export const configuredProviders = () => ['groq', 'gemini', 'openrouter'].filter(hasKey);

function pickModel(provider, kind) {
  const list = modelsFor(provider);
  if (kind === 'plan' && provider === 'groq') {
    return (list.find((m) => /20b/i.test(m.id)) || list[0])?.id;
  }
  return list[0]?.id;
}

/**
 * Ordered engine chain for a task kind ('chat' | 'code' | 'plan').
 * Groq leads chat & planning; Gemini leads code (OpenRouter/Groq fall back).
 */
export function engineChain(kind = 'chat') {
  const pref = kind === 'code' ? ['gemini', 'openrouter', 'groq'] : ['groq', 'openrouter', 'gemini'];
  return pref.filter(hasKey).map((p) => ({ provider: p, model: pickModel(p, kind) })).filter((e) => e.model);
}

/* ---------------- routing ---------------- */

const IMAGE_RE = /(ارسم|ارسم\s?لي|رسمة|صورة|صوره|صور\s?لي|صمم\s?لي\s?صورة|generate\s+(an?\s+)?image|draw\s|paint\s|illustration|logo\s+design|picture\s+of|image\s+of|photo\s+of|poster\s+of)/i;
const CODE_RE = /(موقع|صفحة\s?(ويب|انترنت)|website|web\s?site|landing\s?page|web\s?app|html|css|javascript|dashboard|portfolio|تطبيق\s?ويب|صفحة\s?هبوط)/i;
const BUILD_VERB_RE = /(build|make|create|design|develop|code|اصنع|ابني|بني|سوي|سوّي|صمم|أنشئ|انشئ|اكتب|طور|برمج)/i;

/** Decide which tool handles a request. Builder mode is always code. */
export function routeRequest(text, mode = 'chat') {
  const t = String(text || '');
  if (mode === 'build') return 'code';
  if (IMAGE_RE.test(t)) return 'image';
  if (CODE_RE.test(t) && BUILD_VERB_RE.test(t)) return 'code';
  return 'chat';
}

/* ---------------- planning / prompt enhancement (Groq) ---------------- */

const CODE_PLAN_SYSTEM = `You are the planning engine of أبو علي (Abu Ali), running on Groq.
Rewrite the user's website/app request into a precise, rich build brief for a code-generation engine.
Specify layout, sections, color palette, typography, interactions, responsive behavior and real content.
Preserve the user's language and intent. Output ONLY the enhanced brief — no preamble, no code, at most 180 words.`;

const IMAGE_PLAN_SYSTEM = `You are the planning engine of أبو علي (Abu Ali), running on Groq.
Rewrite the user's image request into a single vivid English image-generation prompt:
subject, style, lighting, composition, mood and quality tags. Output ONLY the prompt, at most 80 words.`;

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

/**
 * Groq quickly plans/enhances a specialized request. Never throws and never
 * blocks: on any failure (no key, rate limit, timeout) it returns null and the
 * caller proceeds with the original prompt.
 */
export async function planAndEnhance({ kind, request, signal }) {
  if (!hasKey('groq')) return null;
  const model = pickModel('groq', 'plan');
  if (!model) return null;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 12_000);
  try {
    const { text } = await streamChat({
      provider: 'groq', model,
      system: kind === 'image' ? IMAGE_PLAN_SYSTEM : CODE_PLAN_SYSTEM,
      messages: [{ role: 'user', content: request }],
      signal: combinedSignal(signal, timeout.signal),
      onToken: () => {},
    });
    const out = (text || '').trim();
    return out || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- streaming with automatic engine fallback ---------------- */

/**
 * Stream a response through the best configured engine, falling back to the
 * next one if the current engine has no key, is rate-limited, times out or is
 * unreachable — but only BEFORE any token has streamed (never duplicate text).
 * Resolves { text, finishReason, engine:{provider,model} }.
 */
export async function agentStream({ kind = 'chat', system, messages, signal, onStatus, onToken, onEngine }) {
  const chain = engineChain(kind);
  if (!chain.length) {
    const e = new Error('أبو علي يحتاج مفتاح API واحد على الأقل — أضف مفتاح Groq المجاني من الإعدادات (Settings → AI Providers).');
    e.code = 'NO_KEY';
    throw e;
  }
  let lastErr = null;
  for (let i = 0; i < chain.length; i++) {
    const { provider, model } = chain[i];
    let gotTokens = false;
    try {
      onEngine?.({ provider, model, fallback: i > 0 });
      onStatus?.('thinking', PROVIDERS[provider]?.label);
      const res = await streamChat({
        provider, model, system, messages, signal,
        onToken: (t) => { gotTokens = true; onToken?.(t); },
      });
      return { ...res, engine: { provider, model } };
    } catch (err) {
      lastErr = err;
      // User abort, or text already streamed → do not retry (would duplicate).
      if (signal?.aborted || err?.name === 'AbortError' || gotTokens) throw err;
      if (i < chain.length - 1) {
        onStatus?.('planning', 'Fallback');
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/* ---------------- modular tool selection (Groq-led) ---------------- */

const LOCALIZED_RE = /(change|tweak|adjust|update|fix|rename|replace|color|colour|font|text|spacing|margin|padding|button|section|غير|غيّر|عدل|عدّل|أضف|اضف|اصلح|أصلح|لون|اللون|نص|النص|زر|قسم|خط|مسافة)/i;
const FULL_BUILD_RE = /(build|create|make|design|from scratch|ابني|اصنع|صمم|أنشئ|من الصفر)/i;
export function isLocalizedEdit(text) {
  const t = String(text || '');
  return LOCALIZED_RE.test(t) && !FULL_BUILD_RE.test(t);
}

const TOOL_SELECT_SYSTEM = `You are أبو علي's tool router, running on Groq. Choose which tools to invoke for the user's request. Available tools:
- patch_code: localized edits to existing project files (color/text/section/function tweaks)
- read_url: the user includes a URL or asks to reference an external page/docs
- memory_store: recall/save user preferences, design conventions or project rules
- github_tool: read/inspect/push the user's GitHub repository
- vision_to_ui: the user attached a screenshot/sketch to recreate as UI
- fix_preview_error: repair a runtime error in the live preview
Respond with ONLY raw JSON: {"tools":["..."],"github_action":"push|read|list|null","patch":true|false}. Prefer the minimal set. memory_store is usually helpful.`;

function parseToolPlan(text) {
  if (!text) return null;
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    return {
      tools: Array.isArray(j.tools) ? j.tools.filter((t) => TOOLS[t]) : [],
      github_action: ['push', 'read', 'list'].includes(j.github_action) ? j.github_action : null,
      patch: typeof j.patch === 'boolean' ? j.patch : null,
    };
  } catch { return null; }
}

async function groqSelectTools({ request, mode, attachment, urls, hasContent, signal }) {
  if (!hasKey('groq')) return null;
  const model = pickModel('groq', 'plan');
  if (!model) return null;
  const t = new AbortController();
  const timer = setTimeout(() => t.abort(), 7_000);
  try {
    const { text } = await streamChat({
      provider: 'groq', model, system: TOOL_SELECT_SYSTEM,
      messages: [{ role: 'user', content: `mode=${mode}; attached_image=${!!attachment}; urls=${JSON.stringify(urls)}; project_has_content=${!!hasContent}\nRequest: ${request}` }],
      signal: combinedSignal(signal, t.signal), onToken: () => {},
    });
    return parseToolPlan(text);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

/**
 * Select the tools for a request. Heuristics give an instant, reliable baseline
 * (critical tools like vision/read_url are never missed); Groq then refines the
 * selection when configured. Never blocks — falls back to heuristics on error.
 */
export async function selectTools({ request, mode = 'chat', attachment, projectId, hasContent, signal }) {
  const urls = extractUrls(request);
  const ghAction = detectGithubAction(request);
  const heuristic = new Set(['memory_store']);
  if (attachment) heuristic.add('vision_to_ui');
  if (urls.length) heuristic.add('read_url');
  if (ghAction) heuristic.add('github_tool');
  const localized = mode === 'build' && hasContent && isLocalizedEdit(request);
  if (localized) heuristic.add('patch_code');

  const selected = new Set(heuristic);
  let githubAction = ghAction;
  let patch = localized;

  // Groq refines the selection only when tools are actually in play; plain chat
  // stays instant (no extra round-trip). Heuristics remain the safety net.
  const hasSignals = urls.length || attachment || ghAction || localized;
  const plan = hasSignals ? await groqSelectTools({ request, mode, attachment, urls, hasContent, signal }) : null;
  if (plan) {
    for (const id of plan.tools) selected.add(id);
    if (plan.github_action) githubAction = plan.github_action;
    if (plan.patch != null) patch = plan.patch && !!hasContent && mode === 'build';
    if (attachment) selected.add('vision_to_ui');
    if (urls.length) selected.add('read_url');
    if (githubAction) selected.add('github_tool');
  }
  return { tools: [...selected], urls, githubAction, patch };
}

/**
 * Run the pre-generation tool pipeline and return augmentations for the main
 * response: memory system suffix, reference/vision/github context, an optional
 * surgical patch result, and github action results. Each tool degrades gracefully.
 */
export async function prepareTools({ request, mode, route, projectId, project, attachment, signal, onStatus }) {
  const hasContent = !!(project && ((project.html && project.html.trim()) || Object.keys(project.files || {}).length));
  const sel = await selectTools({ request, mode, attachment, projectId, hasContent, signal });
  const result = {
    tools: sel.tools, urls: sel.urls, githubAction: sel.githubAction, patch: sel.patch,
    systemSuffix: '', contextBlock: '', visionBrief: null, githubResult: null, patchResult: null,
  };

  if (sel.tools.includes('memory_store')) {
    const mem = await memoryTool({ request, projectId, onStatus });
    result.systemSuffix += mem.systemSuffix;
  }
  if (sel.tools.includes('read_url')) {
    for (const u of sel.urls) {
      const r = await readUrlTool({ url: u, signal, onStatus });
      if (r.ok) result.contextBlock += `\n\nReference content from ${u}${r.title ? ` (${r.title})` : ''}:\n${r.text}`;
    }
  }
  if (sel.tools.includes('vision_to_ui') && attachment) {
    const v = await visionToUiTool({ imageDataUrl: attachment, request, signal, onStatus });
    if (v.ok) { result.visionBrief = v.brief; result.contextBlock += `\n\nUI design brief (from the attached image):\n${v.brief}`; }
    else result.visionError = v.message;
  }
  if (sel.tools.includes('github_tool') && sel.githubAction) {
    const g = await githubTool({ action: sel.githubAction, project, signal, onStatus });
    result.githubResult = g;
    if (g.ok && g.action === 'read' && g.file?.type === 'file') {
      result.contextBlock += `\n\nGitHub file ${g.repo}/${g.file.path}:\n${g.file.content}`;
    } else if (g.ok && g.action === 'list') {
      result.contextBlock += `\n\nGitHub repo structure (${g.repo}):\n${g.tree.map((t) => t.path).join('\n')}`;
    }
  }
  // Surgical patch for localized build edits (after context is gathered).
  if (sel.patch && mode === 'build' && route === 'code' && hasContent) {
    const files = { 'index.html': project.html || '', ...(project.files || {}) };
    result.patchResult = await patchCodeTool({ request: request + (result.contextBlock || ''), files, signal, onStatus });
  }
  return result;
}
