/** Ephemeral authenticated capabilities. Never persist flags as user settings. */
import { state, sessionEpoch, emit } from './store.js';
import { runtime } from './security.js';
import { ensureFreshToken } from './supabase.js';

export const AI_PROVIDERS = ['groq', 'gemini', 'openrouter', 'nvidia'];
let generation = 0;
let pendingStatus = null;
export function serverProviderAvailable(provider) {
  return runtime.publicMode && !!state.session?.user?.id && runtime.serverProviders.includes(provider);
}
export function providerConfigured(provider) {
  return (provider !== 'nvidia' && !!state.settings.keys?.[provider]?.trim()) || serverProviderAvailable(provider);
}
export function providerAvailable(provider) {
  if (provider === 'nvidia') return serverProviderAvailable(provider);
  // Execution is authorized by the gateway, never by a cached capability flag.
  return AI_PROVIDERS.includes(provider) && (!!state.settings.keys?.[provider]?.trim() ||
    (runtime.publicMode && !!state.session?.user?.id));
}
// Prefer known capabilities/overrides, but always let the server evaluate
// remaining routes (status can be stale or unavailable).
export function providerOrder(preference = AI_PROVIDERS) {
  const known = p => !!state.settings.keys?.[p]?.trim() || serverProviderAvailable(p);
  return [...preference.filter(known), ...preference.filter(p => !known(p))].filter(providerAvailable);
}
const STATUS_ERRORS = {
  RATE_LIMITER_REQUIRED: 'Cloudflare: اربط API_RATE_LIMITER بخدمة abu-ali-api-limiter ثم أعد النشر. إضافة مفاتيح AI وحدها لا تكفي.',
  LIMITER_UNAVAILABLE: 'خدمة حماية الطلبات في Cloudflare لا تستجيب. راجع ربط API_RATE_LIMITER.',
  AUTH_REQUIRED: 'سجّل دخولك لاستخدام مزوّدي السيرفر.',
  SESSION_EXPIRED: 'انتهت جلسة الدخول؛ سجّل دخولك من جديد.',
  SIGN_IN_REQUIRED: 'جلسة الدخول غير مقبولة عند السيرفر. تأكد أن SUPABASE_URL هو رابط المشروع فقط، ثم أعد تسجيل الدخول.',
  RATE_LIMITED: 'طلبات كثيرة؛ انتظر دقيقة ثم حدّث حالة السيرفر.',
};
export function providerSetupLabel() {
  if (!runtime.publicMode) return 'أضف مفتاح Groq مجاني للبدء';
  if (!state.session) return 'سجّل دخولك لتفعيل ذكاء أبو علي من السيرفر';
  if (runtime.providersStatus === 'loading') return 'جاري فحص اتصال Cloudflare…';
  return runtime.providersError || (runtime.providersStatus === 'ready'
    ? 'مفاتيح AI غير موجودة في بيئة النشر الحالية؛ راجع Secrets في Cloudflare ثم أعد النشر'
    : 'أرسل رسالتك؛ يتحقق السيرفر من المزوّد تلقائياً');
}
export function providerStatusLabel(provider) {
  if (provider !== 'nvidia' && state.settings.keys?.[provider]?.trim()) return 'Personal override saved';
  if (serverProviderAvailable(provider)) return 'Active via Server (Cloudflare)';
  if (runtime.publicMode && !state.session) return 'Sign in to use server providers';
  if (runtime.providersStatus === 'loading') return 'Checking Cloudflare providers…';
  if (runtime.providersStatus === 'unavailable') return runtime.providersError || 'Server status unavailable — check sign-in / API configuration';
  return 'No key yet';
}
export function resetProviderStatus() {
  generation++;
  pendingStatus = null;
  runtime.serverProviders = [];
  runtime.providersError = '';
  runtime.providersStatus = 'idle';
  emit('providers');
}
// Authentication only: discovery is display metadata, not an execution dependency.
export async function ensureProviderAccess() {
  if (runtime.publicMode && !state.session?.user?.id) {
    const error = new Error('سجّل دخولك لاستخدام ذكاء أبو علي من السيرفر');
    error.code = 'SIGN_IN_REQUIRED';
    throw error;
  }
}
export function providerAccessError(provider) {
  const message = runtime.publicMode ? providerSetupLabel() : `Add a personal ${provider || 'AI provider'} API key in Settings.`;
  const error = new Error(message);
  error.code = runtime.publicMode ? 'PROVIDER_UNAVAILABLE' : 'NO_KEY';
  return error;
}
export function refreshProviderStatus() {
  if (pendingStatus) return pendingStatus;
  const task = discoverProviderStatus();
  pendingStatus = task;
  task.finally(() => { if (pendingStatus === task) pendingStatus = null; });
  return task;
}
async function discoverProviderStatus() {
  const current = ++generation;
  const epoch = sessionEpoch;
  const uid = state.session?.user?.id;
  runtime.serverProviders = [];
  runtime.providersError = '';
  if (!runtime.publicMode || !uid) { runtime.providersStatus = 'idle'; emit('providers'); return false; }
  runtime.providersStatus = 'loading'; emit('providers');
  const valid = () => current === generation && epoch === sessionEpoch && uid === state.session?.user?.id;
  try {
    const session = await ensureFreshToken();
    if (!valid()) return false;
    const res = await fetch('/api/providers/status', {
      headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      const error = new Error('Provider status unavailable');
      error.statusCode = Object.hasOwn(STATUS_ERRORS, payload.error) ? payload.error : '';
      throw error;
    }
    const flags = await res.json();
    if (!valid()) return false;
    runtime.serverProviders = AI_PROVIDERS.filter(p => flags[p] === true);
    runtime.providersStatus = 'ready';
    emit('providers');
    return true;
  } catch (error) {
    if (valid()) { runtime.providersError = STATUS_ERRORS[error.statusCode] || ''; runtime.serverProviders = []; runtime.providersStatus = 'unavailable'; emit('providers'); }
    return false;
  }
}
