/** Shared safe presentation. Never pass raw Error objects to logs/UI. */
export const runtime = { publicMode: typeof location !== 'undefined' && !['localhost', '127.0.0.1'].includes(location.hostname), serverProviders: [], githubOAuth: false };
export function scrub(value, secrets = [], maxLength = 2000) {
  let s = String(value?.message || value || 'Request failed');
  for (const key of secrets.filter(Boolean).map(String).sort((a,b) => b.length-a.length)) s = s.split(key).join('[REDACTED]');
  return s.replace(/https?:\/\/[^\s<>"']+/g, raw => {
    try { const u = new URL(raw); return u.origin + (/(?:token|key|webhook|bot\d+:|deploy_hook)/i.test(u.pathname) ? '/[REDACTED]' : u.pathname); } catch { return '[URL]'; }
  }).replace(/(?:Bearer|Basic)\s+[\w.+/=:~-]+/gi, '[REDACTED AUTH]')
    .replace(/\b(?:ghp|gho|github_pat|gsk|sk|sb_secret|sb_publishable)_[\w-]+/g, '[REDACTED]')
    .replace(/((?:authorization|api[-_]?key|client[-_]?secret|password|token)["']?\s*[:=]\s*["']?)[^\s,;"'<>]+/gi, '$1[REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g, '[REDACTED]')
    .replace(/bot\d+:[\w-]+/g, 'bot[REDACTED]').slice(0, maxLength);
}
export const maskKey = value => value ? '••••' + String(value).slice(-4) : '';
