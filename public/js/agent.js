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

export const AGENT_NAME = 'أبو علي';
export const AUTO = 'auto';

/** Live Arabic status stages shown while أبو علي works. */
export const AGENT_STAGES = {
  planning: 'أبو علي يخطط…',
  thinking: 'أبو علي يفكر…',
  writing: 'أبو علي يكتب…',
  working: 'أبو علي يعمل…',
  editing: 'أبو علي يعدّل…',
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
