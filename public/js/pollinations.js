/**
 * Pollinations image generation.
 * Two endpoints:
 *  - gen.pollinations.ai/image/{prompt}  → modern API, many models, optional key
 *  - image.pollinations.ai/prompt/{prompt} → classic free API (rate-limited)
 * Images are fetched as blobs when CORS allows (enables instant download +
 * Supabase Storage backup); otherwise we fall back to direct <img> loading.
 */
import { state } from './store.js';

export const IMAGE_MODELS = [
  { id: 'flux', label: 'Flux — balanced quality (default)' },
  { id: 'turbo', label: 'Turbo — fastest' },
  { id: 'gptimage', label: 'GPT Image' },
  { id: 'kontext', label: 'Kontext' },
  { id: 'seedream', label: 'Seedream' },
  { id: 'nanobanana', label: 'Nano Banana' },
  { id: 'nanobanana-pro', label: 'Nano Banana Pro' },
];

let liveModels = null;
export async function fetchImageModels() {
  const res = await fetch('https://gen.pollinations.ai/image/models');
  if (!res.ok) throw new Error(`Could not load model list (${res.status})`);
  const j = await res.json();
  const arr = Array.isArray(j) ? j : (j.models || j.data || []);
  liveModels = arr.map((m) => (typeof m === 'string' ? { id: m, label: m } : { id: m.id || m.name, label: m.description ? `${m.id || m.name} — ${m.description}` : (m.id || m.name) })).filter((m) => m.id);
  return liveModels;
}
export function imageModels() {
  return liveModels?.length ? liveModels : IMAGE_MODELS;
}

export function buildImageUrl({ prompt, width, height, seed, model, enhance, negative }) {
  const cfg = state.settings.image;
  const enc = encodeURIComponent(prompt.trim());
  const params = new URLSearchParams();
  params.set('width', String(width || 1024));
  params.set('height', String(height || 1024));
  if (seed != null && seed !== '') params.set('seed', String(seed));
  params.set('nologo', 'true');
  if (cfg.endpoint === 'classic') {
    params.set('model', model || 'flux');
    return `https://image.pollinations.ai/prompt/${enc}?${params}`;
  }
  params.set('model', model || 'flux');
  if (enhance) params.set('enhance', 'true');
  if (negative) params.set('negative_prompt', negative);
  if (cfg.key) params.set('key', cfg.key);
  return `https://gen.pollinations.ai/image/${enc}?${params}`;
}

/**
 * Generate one image. Resolves {url, blob|null}.
 * Throws Error with .retryAfter (seconds) on 402/429 rate limits.
 */
export async function generateImage(opts, { signal } = {}) {
  const url = buildImageUrl(opts);
  let res;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    // Network/CORS failure → let the browser load it via <img> instead.
    return { url, blob: null };
  }
  if (res.status === 402 || res.status === 429) {
    const retryAfter = Number(res.headers.get('Retry-After')) || 45;
    const err = new Error('Free image limit reached (one image every ~45s per IP). Add a free Pollinations key in Settings for unlimited generation.');
    err.retryAfter = Math.min(retryAfter, 180);
    err.code = 'RATE_LIMIT';
    throw err;
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 200); } catch { /* noop */ }
    if (res.status === 401 || res.status === 403) throw new Error('Pollinations rejected the key/model. Check the key in Settings, or try the "flux" model.');
    throw new Error(`Image generation failed (${res.status}). ${detail}`);
  }
  const ct = res.headers.get('Content-Type') || '';
  if (!ct.startsWith('image/')) {
    // Some error pages come back as JSON/HTML with 200.
    const text = await res.text().catch(() => '');
    if (/rate|limit|payment/i.test(text)) {
      const err = new Error('Free image limit reached — wait ~45 seconds or add a Pollinations key in Settings.');
      err.retryAfter = 45; err.code = 'RATE_LIMIT';
      throw err;
    }
    return { url, blob: null };
  }
  const blob = await res.blob();
  return { url, blob };
}
