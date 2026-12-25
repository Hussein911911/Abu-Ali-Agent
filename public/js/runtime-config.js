/** Public deployment configuration is ephemeral, never account-synced. */
import { runtime } from './security.js';

export function setServerConfig(config) {
  const url = String(config.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/(?:rest|auth|storage)\/v1$/, '');
  const key = String(config.supabaseKey || '').trim();
  // Only public credentials may cross this boundary. Server secrets stay in env.
  let allowed = key.startsWith('sb_publishable_');
  if (!allowed) {
    try { allowed = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'; } catch { /* invalid public key */ }
  }
  runtime.serverSupabase = Object.freeze({ url, key: allowed ? key : '' });
  runtime.githubOAuth = config.githubOAuth === true;
}

export async function loadServerConfig() {
  const response = await fetch('/api/config', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Cloudflare configuration unavailable. Retry shortly.');
  const config = await response.json();
  if (config.publicMode !== true) throw new Error('Cloudflare configuration invalid.');
  setServerConfig(config);
  if (!runtime.serverSupabase.url || !runtime.serverSupabase.key) throw new Error('أبو علي: تسجيل الدخول غير متاح لأن إعدادات Supabase ناقصة أو غير صالحة بهذا النشر. مسؤول الموقع يحتاج يضبط SUPABASE_URL وSUPABASE_ANON_KEY (مفتاح anon أو publishable فقط) ببيئة Cloudflare المطابقة للرابط: Production للموقع الرئيسي أو Preview لرابط المعاينة، وبعدها يعيد النشر. لا ترسل كلمة المرور أو المفاتيح بالدردشة.');
}
