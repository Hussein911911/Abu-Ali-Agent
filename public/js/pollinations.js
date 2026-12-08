import { imageBlobSource, verifyImageSource } from './image-rendering.js';
/** Image generation: authenticated binary backend in public mode; direct BYOK
 * only for local development. Invalid/non-image responses never become success. */
import { runtime } from './security.js';
import { ensureFreshToken } from './supabase.js';
import { state, sessionEpoch } from './store.js';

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

  return `https://gen.pollinations.ai/image/${enc}?${params}`;
}

/**
 * Generate one image. Resolves {url, blob|null}.
 * Throws Error with .retryAfter (seconds) on 402/429 rate limits.
 */
export async function generateImage(opts, { signal } = {}) {
  const epoch=sessionEpoch;
  const timeout=AbortSignal.timeout(90000);
  const combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let res;
  try {
    if(runtime.publicMode){
      const session=await ensureFreshToken();
      const key=state.settings.image?.key?.trim();
      res=await fetch('/api/images/generate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`,...(key?{'X-Image-Key':key}:{})},body:JSON.stringify(opts),signal:combined});
    } else res=await fetch(buildImageUrl(opts),{signal:combined,headers:state.settings.image?.key?{Authorization:`Bearer ${state.settings.image.key}`}:{}});
    if(!res.ok){
      const code=runtime.publicMode?(await res.json().catch(()=>({}))).error:'';
      const payloadErrors={INVALID_IMAGE_RESPONSE:'IMAGE_PAYLOAD_INVALID: Server rejected the image MIME or file signature.',IMAGE_PAYLOAD_EMPTY:'IMAGE_PAYLOAD_EMPTY: Provider returned no image bytes.',IMAGE_TOO_LARGE:'IMAGE_TOO_LARGE: Provider image exceeds 8 MiB.'};
      const error=new Error(payloadErrors[code]|| (code==='IMAGE_TIMEOUT'?'Image generation timed out. Please retry. / انتهت مهلة توليد الصورة.':code==='IMAGE_PROVIDER_NOT_CONFIGURED'?'Image generation is not configured. Ask the administrator to set POLLINATIONS_API_KEY. / توليد الصور يحتاج إعداد السيرفر.':res.status===401?'Sign in again before generating an image.':res.status===429||res.status===402?'Image provider limit reached. Please try later.':'Image generation failed. Check the provider/model and retry. / تعذّر توليد الصورة.'));
      if(res.status===429||res.status===402){error.code='RATE_LIMIT';error.retryAfter=Math.min(Number(res.headers.get('Retry-After'))||45,180);}
      throw error;
    }
    if(!/^image\/(png|jpeg|webp|gif)(?:;|$)/i.test(res.headers.get('Content-Type')||''))throw new Error('IMAGE_MIME_INVALID: Expected PNG/JPEG/WebP/GIF image bytes, but received a non-image response. / المزوّد ما رجّع بيانات صورة.');
    if(epoch!==sessionEpoch)throw new Error('Session changed. Generate the image again after signing in.');
    const blob=await res.blob();
    const url=await imageBlobSource(blob,res.headers.get('Content-Type'));
    await verifyImageSource(url,{signal:combined});
    if(epoch!==sessionEpoch)throw new Error('Session changed.');
    return {url,blob};
  } catch(error){
    if(signal?.aborted)throw error;
    if(timeout.aborted||error.name==='TimeoutError')throw new Error('Image generation timed out. Please retry. / انتهت مهلة توليد الصورة.');
    throw error;
  }
}
