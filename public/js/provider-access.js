/** Ephemeral authenticated capabilities. Never persist flags as user settings. */
import { state, sessionEpoch, emit } from './store.js';
import { runtime } from './security.js';
import { ensureFreshToken } from './supabase.js';

export const AI_PROVIDERS = ['groq', 'gemini', 'openrouter'];
let generation = 0;
export function serverProviderAvailable(provider) {
  return runtime.publicMode && !!state.session?.user?.id && runtime.serverProviders.includes(provider);
}
export function providerAvailable(provider) {
  return !!state.settings.keys?.[provider]?.trim() || serverProviderAvailable(provider);
}
export function providerStatusLabel(provider) {
  if (state.settings.keys?.[provider]?.trim()) return 'Personal override saved';
  if (serverProviderAvailable(provider)) return 'Active via Server (Cloudflare)';
  if (runtime.publicMode && !state.session) return 'Sign in to use server providers';
  if (runtime.providersStatus === 'loading') return 'Checking Cloudflare providers…';
  if (runtime.providersStatus === 'unavailable') return 'Server status unavailable — check sign-in / API configuration';
  return 'No key yet';
}
export function resetProviderStatus() {
  generation++;
  runtime.serverProviders = [];
  runtime.providersStatus = 'idle';
  emit('providers');
}
export async function refreshProviderStatus() {
  const current = ++generation;
  const epoch = sessionEpoch;
  const uid = state.session?.user?.id;
  runtime.serverProviders = [];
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
    if (!res.ok) throw new Error('Provider status unavailable');
    const flags = await res.json();
    if (!valid()) return false;
    runtime.serverProviders = AI_PROVIDERS.filter(p => flags[p] === true);
    runtime.providersStatus = 'ready';
    emit('providers');
    return true;
  } catch {
    if (valid()) { runtime.serverProviders = []; runtime.providersStatus = 'unavailable'; emit('providers'); }
    return false;
  }
}
