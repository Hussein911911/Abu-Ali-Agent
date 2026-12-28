import { confirmedConnectorWrite } from './connector-writes.js';
import { runtime } from './security.js';
import { ensureFreshToken } from './supabase.js';
/**
 * External Connectors System — أبو علي Studio.
 *
 * A modular registry of external services (GitHub, Supabase, Cloudflare,
 * n8n/Webhooks, Telegram, custom REST APIs) with:
 *   • multiple saved accounts/profiles per connector type,
 *   • per-conversation bindings (Chat A ≠ Chat B),
 *   • secret masking + redaction (tokens never reach logs/errors/messages),
 *   • one-tap confirmation gating for every external write/deploy action,
 *   • strict timeouts and graceful, Arabic-first error handling.
 *
 * Storage lives in settings.connectors → persisted locally (quota-aware)
 * and secret-free metadata syncs through app-safe-v2. Legacy secrets remain
 * device-local; server credentials never enter these settings.
 */
import { state, setSettings, activeWorkspaceId, getRow, sessionEpoch } from './store.js';
import { uuid, nowISO, b64ToText, b64FromText, clamp } from './util.js';

/* ================= catalog ================= */

export const CONNECTOR_CATALOG = {
  github: {
    id: 'github', name: 'GitHub', nameAr: 'جيت هَب', icon: 'github', color: '#c9d1d9',
    desc: 'Repos, files, commits & pull requests',
    descAr: 'مستودعات، ملفات، коммиты وطلبات دمج (PRs)',
    dashboardUrl: 'https://github.com/settings/tokens?type=beta',
    dashboardLabel: 'إنشاء توكن Fine-grained',
    guide: 'اربط GitHub من Connect واختر المستودع. كل رفع ينشئ فرع عمل وطلب دمج بعد تأكيدك؛ الربط اليدوي للقراءة فقط.',
    securityNote: 'الكتابة تحتاج OAuth وتأكيد السيرفر؛ لا رفع مباشر إلى الفرع الافتراضي ولا دمج تلقائي.',
    capabilities: 'inspect repo tree, read files, list commits/PRs, create_branch (abu-ali/name), create_pull_request (head,title), push project via feature branch + PR; merge requires separate explicit confirmation; local/manual profiles are read-only; no shell/npm/container execution',
    fields: [
      { key: 'name', label: 'اسم الحساب', required: true, placeholder: 'حسابي الشخصي' },
      { key: 'repo', label: 'المستودع الافتراضي (owner/name)', config: true, placeholder: 'hussein/my-site' },
      { key: 'token', label: 'Personal Access Token', secret: true, required: true, placeholder: 'github_pat_…' },
    ],
    actions: {
      ci: {labelAr:'حالة GitHub Actions — قراءة فقط',write:false},
      tree: { labelAr: 'استعراض هيكل المستودع', write: false },
      read: { labelAr: 'قراءة ملف من المستودع', write: false },
      commits: { labelAr: 'عرض آخر الـ commits', write: false },
      prs: { labelAr: 'عرض طلبات الدمج المفتوحة', write: false },
      merge_pull_request: {labelAr:'دمج PR بعد مراجعة رقم الطلب وSHA',write:true},
      create_branch: {labelAr:'إنشاء فرع عمل',write:true},
      create_pull_request: {labelAr:'فتح طلب دمج',write:true},
      push: {
        labelAr: 'دفع ملفات المشروع', write: true,
        describe: (p, prof) => `دفع ملفات المشروع إلى ${p.repo || prof.config.repo || 'المستودع'} — قد يستبدل ملفات موجودة هناك`,
      },
    },
  },
  supabase: {
    id: 'supabase', name: 'Supabase', nameAr: 'سوبابيس', icon: 'database', color: '#3ecf8e',
    desc: 'Tables, queries, storage & schema inspection',
    descAr: 'جداول، استعلامات، تخزين وفحص السكيمة',
    dashboardUrl: 'https://supabase.com/dashboard/projects',
    dashboardLabel: 'اختيار المشروع من لوحة Supabase',
    guide: 'افتح لوحة Supabase واختر مشروعك → Settings → API، وانسخ Project URL والمفتاح العام (publishable / anon).',
    securityNote: 'استخدم المفتاح العام anon/publishable فقط — ممنوع مفتاح service_role لأنه يتجاوز كل الحماية.',
    capabilities: 'inspect tables/schema, select rows, list buckets, insert rows; update requires values + exact filter column=eq.value + integer limit 1..25; delete requires same filter and limit; protected tables denied; no arbitrary SQL, existing-table migrations, RLS disabling or service_role session; new owner-protected app_ tables only via separate /database review UI, never from this tool planner',
    fields: [
      { key: 'name', label: 'اسم المشروع', required: true, placeholder: 'مشروع المتجر' },
      { key: 'url', label: 'Project URL', config: true, required: true, placeholder: 'https://xxxx.supabase.co' },
      { key: 'anonKey', label: 'Publishable / anon key', secret: true, required: true, placeholder: 'sb_publishable_… أو eyJ…' },
    ],
    actions: {
      tables: { labelAr: 'فحص الجداول والسكيمة', write: false },
      select: { labelAr: 'قراءة صفوف من جدول', write: false },
      storage: { labelAr: 'استعراض حاويات التخزين', write: false },
      update: {labelAr:'تحديث صفوف بفلتر وحدّ صريح',write:true},
      insert: {
        labelAr: 'إضافة صفوف إلى جدول', write: true,
        describe: (p) => `إضافة ${Array.isArray(p.rows) ? p.rows.length : 1} صف إلى جدول «${p.table || '?'}» في قاعدة البيانات`,
      },
      delete: {
        labelAr: 'حذف صفوف من جدول', write: true,
        describe: (p) => `حذف صفوف من جدول «${p.table || '?'}» بالفلتر ${p.filter || '(غير محدد)'} — لا يمكن التراجع`,
      },
    },
  },
  cloudflare: {
    id: 'cloudflare', name: 'Cloudflare', nameAr: 'كلودفلير', icon: 'cloud', color: '#f6821f',
    desc: 'Pages deployments, Workers, KV/R2 status',
    descAr: 'نشرات Pages، وWorkers، وحالة KV/R2',
    dashboardUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    dashboardLabel: 'إنشاء API Token محدود',
    guide: 'اضغط ربط Cloudflare الآمن، أدخل Account ID وAPI Token محدود الصلاحيات؛ يُحفظ مشفّراً في السيرفر. اختر هدفاً لهذه المساحة. النشر يحتاج تأكيدك.',
    securityNote: 'استخدم API Token محدود الصلاحيات — ممنوع Global API Key لأنه يفتح حسابك بالكامل.',
    capabilities: 'list Pages projects and Workers, deployments with status/branch/commit/created_at, env_names with masked values; trigger_deployment for selected Pages project only, optional deploymentId retries a failed deployment; no Worker deploy',
    fields: [
      { key: 'name', label: 'اسم الحساب', required: true, placeholder: 'حسابي على Cloudflare' },
      { key: 'accountId', label: 'Account ID', config: true, required: true, placeholder: 'a1b2c3d4…' },
      { key: 'apiToken', label: 'API Token (scoped)', secret: true, required: true, placeholder: 'توكن محدود الصلاحيات' },
      { key: 'deployHookUrl', label: 'Pages Deploy Hook URL (اختياري)', config: true, sensitive: true, placeholder: 'https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/…' },
    ],
    actions: {
      trigger_deployment:{labelAr:'نشر أو إعادة محاولة Pages',write:true},
      env_names:{labelAr:'أسماء المتغيرات (القيم محجوبة)',write:false},
      pages: { labelAr: 'عرض مشاريع Pages', write: false },
      deployments: { labelAr: 'مراجعة آخر النشرات', write: false },
      workers: { labelAr: 'عرض Workers', write: false },
      kv: { labelAr: 'عرض KV namespaces', write: false },
      r2: { labelAr: 'عرض R2 buckets', write: false },
      deploy: {
        labelAr: 'تشغيل نشر جديد', write: true,
        describe: (p, prof) => `تشغيل نشر جديد عبر Deploy Hook${p.project ? ` لمشروع «${p.project}»` : ''} — سيُعاد بناء الموقع ونشره`,
      },
    },
  },
  n8n: {
    id: 'n8n', name: 'n8n / Webhooks', nameAr: 'n8n / ويب هوك', icon: 'bolt', color: '#ff6d5a',
    desc: 'Custom workflow triggers & REST APIs',
    descAr: 'تشغيل تدفقات أتمتة وويب هوك مخصصة',
    dashboardUrl: 'https://app.n8n.cloud/login',
    dashboardLabel: 'فتح لوحة n8n',
    guide: 'من n8n افتح الـ Workflow → عقدة Webhook → انسخ رابط الـ Production URL. لو عندك نسخة ذاتية الاستضافة افتح لوحتك الخاصة وانسخ الرابط منها.',
    securityNote: 'رابط الويب هوك نفسه سرّ — لا تشاركه. أضف هيدر مصادقة إذا كان التدفق محمياً.',
    capabilities: 'trigger an n8n workflow / any webhook with a JSON payload, GET or POST, optional auth header',
    fields: [
      { key: 'name', label: 'اسم التدفق', required: true, placeholder: 'تنبيهات الطلبات' },
      { key: 'webhookUrl', label: 'Webhook URL', config: true, sensitive: true, required: true, placeholder: 'https://n8n.example.com/webhook/…' },
      { key: 'method', label: 'HTTP Method', config: true, placeholder: 'POST', default: 'POST' },
      { key: 'headerName', label: 'اسم هيدر المصادقة (اختياري)', config: true, placeholder: 'Authorization' },
      { key: 'headerValue', label: 'قيمة الهيدر (اختياري)', secret: true, placeholder: 'Bearer …' },
    ],
    actions: {
      trigger: {
        labelAr: 'تشغيل التدفق',
        write: (p, prof) => String(p.method || prof.config.method || 'POST').toUpperCase() !== 'GET',
        describe: (p, prof) => `تشغيل ويب هوك «${prof.name}» (${String(p.method || prof.config.method || 'POST').toUpperCase()}) — إجراء خارجي قد ينفذ أتمتة حقيقية`,
      },
    },
  },
  telegram: {
    id: 'telegram', name: 'Telegram', nameAr: 'تليجرام', icon: 'send', color: '#2aabee',
    desc: 'Bot notifications & alerts',
    descAr: 'تنبيهات وإشعارات عبر بوت تليجرام',
    dashboardUrl: 'https://t.me/BotFather',
    dashboardLabel: 'إنشاء بوت عبر BotFather',
    guide: 'راسل @BotFather في تليجرام → /newbot → انسخ التوكن. لمعرفة chat_id راسل بوتك ثم استخدم إجراء «آخر التحديثات» هنا، أو راسل @userinfobot.',
    securityNote: 'توكن البوت يسيطر على البوت بالكامل — احفظه هنا فقط ولا تنشره بأي مكان.',
    capabilities: 'send notification messages to a chat, read recent updates (to discover chat ids), check bot identity',
    fields: [
      { key: 'name', label: 'اسم البوت', required: true, placeholder: 'بوت التنبيهات' },
      { key: 'chatId', label: 'Chat ID', config: true, placeholder: '123456789 أو @channel' },
      { key: 'botToken', label: 'Bot Token', secret: true, required: true, placeholder: '123456:ABC-DEF…' },
    ],
    actions: {
      send: {
        labelAr: 'إرسال رسالة تنبيه', write: true,
        describe: (p, prof) => `إرسال رسالة تليجرام إلى ${p.chat_id || prof.config.chatId || 'المحادثة'}: «${String(p.text || '').slice(0, 80)}»`,
      },
      updates: { labelAr: 'قراءة آخر التحديثات', write: false },
      me: { labelAr: 'فحص هوية البوت', write: false },
    },
  },
  rest: {
    id: 'rest', name: 'Custom REST API', nameAr: 'REST API مخصص', icon: 'link', color: '#8b7bff',
    desc: 'Any external app: Base URL, auth header, methods',
    descAr: 'أي تطبيق خارجي: رابط أساسي، هيدر مصادقة، وطرق HTTP',
    dashboardUrl: null, // resolved from the profile's base URL
    dashboardLabel: 'فتح لوحة التطبيق',
    guide: 'أضف أي خدمة خارجية: الرابط الأساسي (Base URL)، اسم هيدر المصادقة وقيمته (Bearer غالباً)، ووصف القدرات حتى يعرف أبو علي متى يستخدمها.',
    securityNote: 'استخدم مفتاحاً محدود الصلاحيات من لوحة التطبيق الخارجي — لا مفتاح إدارة كامل.',
    capabilities: 'call the configured REST endpoint with GET/POST/PUT/PATCH/DELETE and the saved auth header',
    fields: [
      { key: 'name', label: 'اسم التطبيق', required: true, placeholder: 'API المتجر' },
      { key: 'baseUrl', label: 'Base URL', config: true, required: true, placeholder: 'https://api.example.com/v1' },
      { key: 'method', label: 'HTTP Method الافتراضية', config: true, placeholder: 'GET', default: 'GET' },
      { key: 'authHeader', label: 'اسم هيدر المصادقة', config: true, placeholder: 'Authorization', default: 'Authorization' },
      { key: 'authPrefix', label: 'بادئة القيمة', config: true, placeholder: 'Bearer ', default: 'Bearer ' },
      { key: 'token', label: 'Token / API Key (اختياري)', secret: true, placeholder: 'المفتاح السري' },
      { key: 'capabilities', label: 'وصف القدرات (ليش يستخدمه أبو علي؟)', config: true, placeholder: 'إدارة الطلبات والمخزون للمتجر' },
    ],
    actions: {
      call: {
        labelAr: 'استدعاء الـ API',
        write: (p, prof) => !['GET', 'HEAD'].includes(String(p.method || prof.config.method || 'GET').toUpperCase()),
        describe: (p, prof) => `استدعاء ${String(p.method || prof.config.method || 'GET').toUpperCase()} على ${prof.config.baseUrl}${p.path || ''} — إجراء خارجي`,
      },
    },
  },
};

export const CONNECTOR_TYPES = Object.keys(CONNECTOR_CATALOG);

/* ================= profiles (multi-account) ================= */

const connState = () => state.settings.connectors || { profiles: [], bindings: {} };

export function getProfiles(type) {
  const all = (connState().profiles || []).filter(p=>(p.workspace_id||'primary')===activeWorkspaceId());
  return type ? all.filter((p) => p.type === type) : [...all];
}
export function getProfile(id) {
  return getProfiles().find((p) => p.id === id) || null;
}

/** Decode a JWT payload safely (for role checks only — never trust it). */
function jwtRole(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return json?.role || null;
  } catch { return null; }
}

/** Validate a profile before saving. Arabic, actionable errors. */
export function validateProfile(type, { name, config = {}, secrets = {} }, { editing = false } = {}) {
  const cat = CONNECTOR_CATALOG[type];
  if (!cat) return { ok: false, error: 'نوع كونكتر غير معروف.' };
  if (!String(name || '').trim()) return { ok: false, error: 'أدخل اسماً للحساب.' };
  for (const f of cat.fields) {
    if (!f.required || (type==='cloudflare'&&config.serverSide) || f.key === 'name' || (type === 'github' && config.authMode === 'oauth' && f.key === 'token')) continue;
    const val = f.secret ? secrets[f.key] : config[f.key];
    if (!String(val || '').trim() && !editing) {
      return { ok: false, error: `حقل «${f.label}» مطلوب.` };
    }
  }
  const urlOk = (u) => /^https?:\/\/[^\s]+$/i.test(String(u || '').trim());
  if (type === 'supabase') {
    if (config.url && !urlOk(config.url)) return { ok: false, error: 'رابط Supabase غير صالح — مثال: https://xxxx.supabase.co' };
    const key = String(secrets.anonKey || '').trim();
    if (key) {
      if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
        return { ok: false, error: 'ممنوع مفتاح service_role! استخدم المفتاح العام anon/publishable فقط — مفتاح service_role يتجاوز كل الحماية.' };
      }
    }
  }
  if (type === 'cloudflare') {
    const tok = String(secrets.apiToken || '').trim();
    if (tok && /^[a-f0-9]{37}$/i.test(tok)) {
      return { ok: false, error: 'هذا شكل Global API Key — ممنوع! أنشئ API Token محدود الصلاحيات من My Profile → API Tokens.' };
    }
    if (config.deployHookUrl && !urlOk(config.deployHookUrl)) return { ok: false, error: 'رابط Deploy Hook غير صالح.' };
  }
  if (type === 'n8n' && config.webhookUrl && !urlOk(config.webhookUrl)) {
    return { ok: false, error: 'رابط الويب هوك غير صالح — يجب أن يبدأ بـ https://' };
  }
  if (type === 'rest' && config.baseUrl && !urlOk(config.baseUrl)) {
    return { ok: false, error: 'الرابط الأساسي غير صالح — مثال: https://api.example.com/v1' };
  }
  if (type === 'telegram') {
    const tok = String(secrets.botToken || '').trim();
    if (tok && !/^\d+:[A-Za-z0-9_-]{20,}$/.test(tok)) {
      return { ok: false, error: 'توكن البوت غير صالح — الشكل الصحيح: 123456789:ABC-DEF… من @BotFather.' };
    }
  }
  return { ok: true };
}

/**
 * Create or update a profile. Empty secret fields on edit keep the stored
 * value (the UI never re-displays raw secrets). New profiles auto-bind to
 * the conversation passed in `bindTo`.
 */
export function saveProfile({ id, type, name, config = {}, secrets = {}, bindTo = null, legacyConsent=false } = {}) {
  if(type==='cloudflare'&&!config.serverSide)return {ok:false,error:'استخدم ربط Cloudflare الآمن؛ لا تُحفظ التوكنات في المتصفح.'};
  const existing = id ? getProfile(id) : null;
  const mergedSecrets = { ...(existing?.secrets || {}) };
  for (const [k, v] of Object.entries(secrets)) {
    if (type!=='cloudflare'&&String(v || '').trim()) mergedSecrets[k] = String(v).trim();
  }
  const mergedConfig = type==='cloudflare'?{...existing?.config,serverSide:true,project:config.project,kind:config.kind}:{ ...(existing?.config || {}), ...config };
  const check = validateProfile(type, { name, config: mergedConfig, secrets: mergedSecrets }, { editing: !!existing });
  if (!check.ok) return check;
  const profile = {
    id: existing?.id || `cp-${uuid()}`,
    type,
    workspace_id:activeWorkspaceId(),
    name: String(name).trim(),
    config: mergedConfig,
    secrets: mergedSecrets,
    created_at: existing?.created_at || nowISO(),
    updated_at: nowISO(),
  };
  const profiles = [...(connState().profiles || [])];
  const i = profiles.findIndex((p) => p.id === profile.id);
  if (i >= 0) profiles[i] = profile; else profiles.push(profile);
  const patch = { connectors: { profiles } };
  if (bindTo && !existing) {
    const bindings = { ...(connState().bindings || {}) };
    bindings[bindTo] = [...new Set([...bindingsFor(bindTo).filter(pid=>!(config.oauth||config.serverSide)||getProfile(pid)?.type!==type), profile.id])];
    patch.connectors.bindings = bindings;
  }
  if(config.oauth||config.serverSide){patch.connectors.workspaceBindings={...(connState().workspaceBindings||{}),[activeWorkspaceId()]:[...new Set([...(connState().workspaceBindings?.[activeWorkspaceId()]||[]).filter(pid=>getProfile(pid)?.type!==type),profile.id])]};}
  try{setSettings(patch,{legacyConsent});}catch{ return {ok:false,error:'أبو علي: حفظ سر محلي يحتاج موافقة واضحة؛ استخدم OAuth أو وافق على الربط اليدوي لهذا الجهاز.'};}
  return { ok: true, profile };
}

export function deleteProfile(id) {
  const profiles = (connState().profiles || []).filter((p) => p.id !== id);
  const bindings = {};
  for (const [cid, ids] of Object.entries(connState().bindings || {})) {
    bindings[cid] = (ids || []).filter((x) => x !== id);
  }
  setSettings({ connectors: { profiles, bindings } },{legacyConsent:true});
}

/* ================= per-conversation bindings ================= */

export function bindingsFor(convId) {
  if(convId && !getRow('conversations',convId))return [];
  const own=(connState().bindings||{})[convId];
  const ids=own || (state.settings.handoffs?.[convId]?[]:(connState().workspaceBindings||{})[activeWorkspaceId()]||[]);
  return ids.filter((id) => getProfile(id));
}
export function isBound(convId, profileId) {
  return bindingsFor(convId).includes(profileId);
}
export function setBinding(convId, profileId, on) {
  if (!convId || !getRow('conversations',convId) || !getProfile(profileId)) return;
  const bindings = { ...(connState().bindings || {}) };
  const cur = new Set(bindingsFor(convId));
  if (on) cur.add(profileId); else cur.delete(profileId);
  bindings[convId] = [...cur];
  setSettings({ connectors: { bindings } });
}
/** Target metadata is retained separately from per-chat enablement. */
export function selectedConnectorProfile(convId,type){
 if(!getRow('conversations',convId)||!CONNECTOR_CATALOG[type])return null;
 const id=connState().targets?.[convId]?.[type];
 if(id)return getProfile(id)?.type===type?getProfile(id):null;
 return getProfiles(type).find(p=>isBound(convId,p.id))||null;
}
export function selectConnectorProfile(convId,profileId,{enabled=false}={}){
 const profile=getProfile(profileId);if(!profile||!getRow('conversations',convId))return false;
 const ids=bindingsFor(convId).filter(id=>getProfile(id)?.type!==profile.type);
 if(enabled)ids.push(profile.id);
 setSettings({connectors:{bindings:{...(connState().bindings||{}),[convId]:ids},targets:{...(connState().targets||{}),[convId]:{...connState().targets?.[convId],[profile.type]:profile.id}}}});
 return true;
}
export function setConnectorEnabled(convId,type,enabled){
 if(!getRow('conversations',convId)||!CONNECTOR_CATALOG[type])return false;
 const chosen=selectedConnectorProfile(convId,type);
 if(enabled&&!chosen)return false;
 if(chosen)return selectConnectorProfile(convId,chosen.id,{enabled});
 const ids=bindingsFor(convId).filter(id=>getProfile(id)?.type!==type);
 setSettings({connectors:{bindings:{...(connState().bindings||{}),[convId]:ids}}});return true;
}
/** Only these profiles are exposed to أبو علي for this conversation. */
export function activeProfiles(convId) {
  return bindingsFor(convId).map(getProfile).filter(Boolean);
}

/* ================= secret masking & redaction ================= */

export function maskSecret(value) {
  const v = String(value || '');
  if (!v) return '';
  return '••••' + v.slice(-4);
}

/** Every sensitive string a profile carries (secrets + capability URLs). */
export function profileSecretValues(profile) {
  const vals = Object.values(profile?.secrets || {}).filter(Boolean).map(String);
  const cat = CONNECTOR_CATALOG[profile?.type];
  for (const f of cat?.fields || []) {
    if (f.sensitive && profile?.config?.[f.key]) vals.push(String(profile.config[f.key]));
  }
  return vals;
}

/**
 * Scrub tokens from any text before it reaches the UI, a toast, an error
 * message or the console. Known secret values first, then generic shapes
 * (Bearer headers, Telegram bot URLs, common token prefixes).
 */
export function redactSecrets(text, profiles = []) {
  let out = String(text ?? '');
  const vals = [...new Set(profiles.flatMap(profileSecretValues))]
    .filter((v) => v.length >= 6)
    .sort((a, b) => b.length - a.length);
  for (const v of vals) out = out.split(v).join('••••');
  out = out
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1••••')
    .replace(/bot\d+:[A-Za-z0-9_-]{10,}/g, 'bot••••')
    .replace(/\b(?:ghp|gho|github_pat|gsk|sb_publishable|sb_secret)_[A-Za-z0-9_]{6,}\b/g, '••••')
    .replace(/(apikey["']?\s*[:=]\s*["']?)[A-Za-z0-9._-]{8,}/gi, '$1••••');
  return out;
}

/* ================= orchestrator support ================= */

/** System-prompt block describing ONLY this conversation's connectors. */
export function connectorSystemSuffix(profiles) {
  if (!profiles?.length) return '';
  const lines = profiles.map((p) => {
    const cat = CONNECTOR_CATALOG[p.type];
    const acts = Object.entries(cat.actions)
      .map(([id, a]) => `${id}(${typeof a.write === 'function' ? 'read/write' : a.write ? 'write' : 'read'})`).join(', ');
    const extra = p.type === 'rest' && p.config.capabilities ? ` — ${p.config.capabilities}` : '';
    const target = p.config.repo || p.config.url || p.config.baseUrl || p.config.chatId || '';
    return `- ${cat.name} «${p.name}» (id=${p.id})${target ? ` [${target}]` : ''}: ${cat.capabilities}${extra}. Actions: ${acts}.`;
  });
  return `\n\nActive external connectors for THIS conversation (only these may be used, never invent others):\n${lines.join('\n')}\nConnector results appear in the context when executed. Write/deploy actions always require the user's one-tap confirmation. Never ask for or reveal raw tokens.`;
}

const tableFromText = (t) => (t.match(/(?:جدول|table)\s+([A-Za-z_][A-Za-z0-9_]*)/i) || [])[1] || '';

/**
 * Instant heuristic routing over the conversation's ACTIVE profiles only.
 * Returns {profileId, action, params} or null. Groq refines this later.
 */
export function detectConnectorRequest(text, profiles) {
  const t = String(text || '');
  if (!t.trim() || !profiles?.length) return null;
  for (const p of profiles) {
    const has = (re) => re.test(t);
    if (p.type === 'supabase' && has(/(supabase|سوبابيس|سوبربيس|قاعدة البيانات|الجداول|جداول|tables?|schema|سكيمة|استعلام|query|صفوف|rows|باكت|buckets|حاويات)/i)) {
      if(has(/(update|حدّث|حدث|عدّل|عدل)/i))return {profileId:p.id,action:'update',params:{table:tableFromText(t),filter:(t.match(/([A-Za-z_]+=eq\.[A-Za-z0-9_-]+)/)||[])[1]||'',limit:parseInt((t.match(/(?:limit|حد)\s*[:=]?\s*(\d+)/i)||[])[1],10),values:{}}};
      if (has(/(احذف|امسح|delete|remove)/i)) {
        return { profileId: p.id, action: 'delete', params: { table: tableFromText(t), limit:parseInt((t.match(/(?:limit|حد)\s*[:=]?\s*(\d+)/i)||[])[1],10), filter: (t.match(/([A-Za-z_]+=(?:eq|neq|gt|lt|gte|lte|like|ilike|is)\.[^\s]+)/i) || [])[1] || '' } };
      }
      if (has(/(أضف|اضف|insert|أدخل صف)/i)) {
        return { profileId: p.id, action: 'insert', params: { table: tableFromText(t), rows: [] } };
      }
      if (has(/(باكت|buckets?|حاويات|storage|تخزين)/i)) return { profileId: p.id, action: 'storage', params: {} };
      const table = tableFromText(t);
      if (table || has(/(صفوف|rows|استعلام|query|select)/i)) {
        const limit = clamp(parseInt((t.match(/(\d+)\s*(?:صف|rows?)/i) || [])[1] || '10', 10) || 10, 1, 50);
        return { profileId: p.id, action: 'select', params: { table, limit } };
      }
      return { profileId: p.id, action: 'tables', params: {} };
    }
    if (p.type === 'github' && has(/(github|جيت\s?ه[بب]|جيتهب|ريبو|مستودع|repo\b)/i)) {
      if(has(/(create_pull_request|open.*pull request|افتح.*طلب دمج)/i))return {profileId:p.id,action:'create_pull_request',params:{repo:p.config.repo||'',head:(t.match(/abu-ali\/[a-z0-9-]+/)||[])[0],title:'Abu Ali Studio change'}};
      if(has(/(create_branch|create.*branch|أنشئ.*فرع|انشئ.*فرع)/i))return {profileId:p.id,action:'create_branch',params:{repo:p.config.repo||'',branch:(t.match(/abu-ali\/[a-z0-9-]+/)||[])[0]}};
      if (has(/(ادفع|ارفع|push|commit|زامن|انشر)/i)) return { profileId: p.id, action: 'push', params: { repo: p.config.repo || '' } };
      const readPath = (t.match(/(?:اقرأ|اقرا|read|ملف)\s+([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)/i) || [])[1];
      if (readPath) return { profileId: p.id, action: 'read', params: { path: readPath, repo: p.config.repo || '' } };
      if (has(/(commits?|كوميت|التزامات|آخر التعديلات)/i)) return { profileId: p.id, action: 'commits', params: { repo: p.config.repo || '' } };
      if (has(/(pull\s?requests?|\bprs?\b|طلبات الدمج)/i)) return { profileId: p.id, action: 'prs', params: { repo: p.config.repo || '' } };
      return { profileId: p.id, action: 'tree', params: { repo: p.config.repo || '' } };
    }
    if (p.type === 'cloudflare' && has(/(cloudflare|كلود\s?فلير|كلاود\s?فلير|pages|workers|\bkv\b|\br2\b|deploy|نشر|انشر)/i)) {
      if (has(/(انشر|طلق النشر|شغل النشر|trigger\s+deploy|deploy\s+now|new\s+deploy)/i)) return { profileId: p.id, action: 'trigger_deployment', params: {} };
      if(has(/(env|متغيرات)/i))return {profileId:p.id,action:'env_names',params:{}};
      if (has(/(workers?)/i)) return { profileId: p.id, action: 'workers', params: {} };
      if (has(/(\bkv\b)/i)) return { profileId: p.id, action: 'kv', params: {} };
      if (has(/(\br2\b)/i)) return { profileId: p.id, action: 'r2', params: {} };
      if (has(/(deployments?|نشرات|النشر|آخر نشر)/i)) return { profileId: p.id, action: 'deployments', params: {} };
      return { profileId: p.id, action: 'pages', params: {} };
    }
    if (p.type === 'telegram' && has(/(telegram|تليجرام|تليكرام|تليغرام|بوت التنبيهات)/i)) {
      if (has(/(updates?|تحديثات|chat\s?id|معرف المحادثة)/i)) return { profileId: p.id, action: 'updates', params: {} };
      if (has(/(أرسل|ارسل|ابعث|send|نبه|تنبيه|alert|notify)/i)) {
        const msg = (t.match(/[:：]\s*([\s\S]+)$/) || [])[1] || t;
        return { profileId: p.id, action: 'send', params: { text: msg.trim(), chat_id: p.config.chatId || '' } };
      }
      return { profileId: p.id, action: 'me', params: {} };
    }
    if (p.type === 'n8n' && has(/(n8n|webhook|ويب\s?هوك|workflow|تدفق|أتمتة|اتمتة)/i)) {
      let payload = {};
      const jm = t.match(/\{[\s\S]*\}/);
      if (jm) { try { payload = JSON.parse(jm[0]); } catch { /* keep {} */ } }
      return { profileId: p.id, action: 'trigger', params: { payload } };
    }
    if (p.type === 'rest') {
      const named = p.name && t.toLowerCase().includes(String(p.name).toLowerCase());
      if (named || has(/(استدعي|نادي|call\s+the\s+api|rest\s?api)/i)) {
        return { profileId: p.id, action: 'call', params: {} };
      }
    }
  }
  return null;
}

/* ================= safe execution ================= */

function combineSignals(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') return AbortSignal.any([a, b]);
  const ctl = new AbortController();
  const on = () => ctl.abort();
  if (a.aborted || b.aborted) ctl.abort();
  else { a.addEventListener('abort', on, { once: true }); b.addEventListener('abort', on, { once: true }); }
  return ctl.signal;
}

/** fetch with a strict timeout; never leaks URLs with embedded tokens. */
async function timedFetch(url, opts = {}, { ms = 20_000, signal, profiles = [] } = {}) {
  const t = new AbortController();
  const timer = setTimeout(() => t.abort(), ms);
  try {
    const res = await fetch(url, { ...opts, signal: combineSignals(signal, t.signal) });
    return res;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e?.name === 'AbortError') {
      const err = new Error('انتهت مهلة الاتصال بالخدمة الخارجية — حاول مرة ثانية.');
      err.code = 'TIMEOUT';
      throw err;
    }
    const err = new Error(redactSecrets(e?.message || 'تعذّر الاتصال بالخدمة الخارجية.', profiles));
    err.code = 'NETWORK';
    throw err;
  } finally { clearTimeout(timer); }
}

async function readBody(res, cap = 4000) {
  try {
    const text = await res.text();
    return text.length > cap ? text.slice(0, cap) + '…' : text;
  } catch { return ''; }
}

async function expectOk(res, profiles, label) {
  if (res.ok) return;
  const body = redactSecrets(await readBody(res, 600), profiles);
  const err = new Error(`${label}: فشل الطلب (HTTP ${res.status})${body ? ` — ${body}` : ''}`);
  err.status = res.status;
  throw err;
}

const trimBase = (u) => String(u || '').replace(/\/+$/, '');
const encodePath = (p) => String(p || '').split('/').map(encodeURIComponent).join('/');

/* ---- GitHub executor (per-profile credentials, independent of Settings) ---- */
async function execGithub(profile, action, params, { signal, project, profiles }) {
  const H = {
    Authorization: `Bearer ${profile.secrets.token || ''}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const repo = params.repo || profile.config.repo;
  if (!repo || !repo.includes('/')) throw new Error('حدد المستودع (owner/name) في إعدادات الكونكتر أو بالطلب.');
  const api = async (path, opts = {}) => {
    if (runtime.publicMode && profile.config.authMode === 'oauth') {
      const session = await ensureFreshToken();
      return timedFetch('/api/connectors/github/request?workspaceId='+encodeURIComponent(activeWorkspaceId()), {method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`}, body:JSON.stringify({path,method:opts.method || 'GET',body:opts.body})}, {ms:30000,signal,profiles});
    }
    return timedFetch(`https://api.github.com${path}`, {
    ...opts,
    headers: { ...H, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { ms: 30_000, signal, profiles });
  };

  if(action==='ci'){
    if(!profile.config.oauth)throw new Error('اربط GitHub OAuth أولاً.');
    const session=await ensureFreshToken();const response=await timedFetch('/api/connectors/github/ci?'+new URLSearchParams({workspaceId:activeWorkspaceId(),repo}),{headers:{Authorization:'Bearer '+session.access_token}},{ms:20000,signal,profiles});
    await expectOk(response,profiles,'GitHub Actions');const data=await response.json();return {data,summary:JSON.stringify(data)};
  }
  if (action === 'tree') {
    const res = await api(`/repos/${repo}/git/trees/HEAD?recursive=1`);
    await expectOk(res, profiles, 'GitHub');
    const j = await res.json();
    const paths = (j.tree || []).map((e) => e.path).slice(0, 200);
    return { data: paths, summary: `هيكل المستودع ${repo}:\n${paths.join('\n')}` };
  }
  if (action === 'read') {
    if (!params.path) throw new Error('حدد مسار الملف المطلوب قراءته.');
    const res = await api(`/repos/${repo}/contents/${encodePath(params.path)}`);
    await expectOk(res, profiles, 'GitHub');
    const j = await res.json();
    const content = j.encoding === 'base64' ? b64ToText(String(j.content || '').replace(/\n/g, '')) : (j.content || '');
    return { data: { path: j.path, content }, summary: `ملف ${repo}/${j.path}:\n${String(content).slice(0, 4000)}` };
  }
  if (action === 'commits') {
    const res = await api(`/repos/${repo}/commits?per_page=5`);
    await expectOk(res, profiles, 'GitHub');
    const j = await res.json();
    const rows = (j || []).map((c) => `${String(c.sha).slice(0, 7)} — ${c.commit?.message?.split('\n')[0] || ''}`);
    return { data: rows, summary: `آخر commits في ${repo}:\n${rows.join('\n')}` };
  }
  if (action === 'prs') {
    const res = await api(`/repos/${repo}/pulls?state=open&per_page=10`);
    await expectOk(res, profiles, 'GitHub');
    const j = await res.json();
    const rows = (j || []).map((p) => `#${p.number} — ${p.title}`);
    return { data: rows, summary: rows.length ? `طلبات الدمج المفتوحة في ${repo}:\n${rows.join('\n')}` : `لا توجد طلبات دمج مفتوحة في ${repo}.` };
  }
  throw new Error('إجراء GitHub غير معروف.');
}

/* ---- Supabase executor (anon/publishable key only) ---- */
async function execSupabase(profile, action, params, { signal, profiles }) {
  const base = trimBase(profile.config.url);
  const key = profile.secrets.anonKey || '';
  if(key.startsWith('sb_secret_')||jwtRole(key)==='service_role')throw new Error('ممنوع استخدام مفتاح service_role أو secret.');
  // New publishable keys are apikey values, not JWT bearer tokens. Never send
  // the Studio user's JWT to a different selected project's origin.
  const H = { apikey: key, ...(!key.startsWith('sb_publishable_') ? { Authorization: `Bearer ${key}` } : {}) };
  const req = (url, opts = {}) => timedFetch(url, {
    ...opts,
    headers: { ...H, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { ms: 20_000, signal, profiles });

  if (action === 'tables') {
    const res = await req(`${base}/rest/v1/`, { headers: { Accept: 'application/openapi+json' } });
    await expectOk(res, profiles, 'Supabase');
    const j = await res.json();
    let tables = Object.keys(j.definitions || j.components?.schemas || {});
    if (!tables.length) tables = Object.keys(j.paths || {}).map((p) => p.replace(/^\//, '')).filter(Boolean);
    const host = base.replace(/^https?:\/\//, '');
    return { data: tables, summary: tables.length ? `جداول قاعدة البيانات (${host}):\n${tables.join(', ')}` : `ما لقيت جداول ظاهرة بالمفتاح العام (${host}).` };
  }
  if (action === 'select') {
    if (!params.table) throw new Error('حدد اسم الجدول للاستعلام.');
    const limit = clamp(parseInt(params.limit, 10) || 10, 1, 50);
    const res = await req(`${base}/rest/v1/${encodeURIComponent(params.table)}?select=*&limit=${limit}`);
    await expectOk(res, profiles, 'Supabase');
    const rows = await res.json();
    return { data: rows, summary: `صفوف جدول ${params.table} (${Array.isArray(rows) ? rows.length : 0}):\n${JSON.stringify(rows).slice(0, 3500)}` };
  }
  if (action === 'storage') {
    const res = await req(`${base}/storage/v1/bucket`);
    await expectOk(res, profiles, 'Supabase');
    const j = await res.json();
    const names = (j || []).map((b) => `${b.name}${b.public ? ' (عام)' : ' (خاص)'}`);
    return { data: names, summary: names.length ? `حاويات التخزين:\n${names.join('\n')}` : 'ماكو حاويات تخزين بهذا المشروع.' };
  }
  throw new Error('إجراء Supabase غير معروف.');
}

/* ---- Cloudflare executor (scoped API token only) ---- */
async function execCloudflare(profile,action,params,{signal,profiles}){
 if(!profile.config.serverSide)throw new Error('أعد ربط Cloudflare عبر الربط الآمن للسيرفر.');
 const session=await ensureFreshToken();
 const resource=['pages','workers'].includes(action);
 const response=await timedFetch('/api/connectors/cloudflare/'+(resource?'resources':'read?action='+encodeURIComponent(action))+(resource?'?':'&')+'workspaceId='+encodeURIComponent(activeWorkspaceId()),{headers:{Authorization:'Bearer '+session.access_token}},{ms:30000,signal,profiles});
 await expectOk(response,profiles,'Cloudflare');const result=await response.json();
 return resource?{data:result.resources.filter(r=>r.kind===(action==='pages'?'pages':'worker')),summary:JSON.stringify(result.resources)}:{...result,summary:result.summary+'\n'+JSON.stringify(result.data)};
}

/* ---- n8n / webhook executor ---- */
async function execN8n(profile, action, params, { signal, profiles }) {
  if (action !== 'trigger') throw new Error('إجراء n8n غير معروف.');
  const url = profile.config.webhookUrl;
  if (!url) throw new Error('أضف رابط الويب هوك بإعدادات الكونكتر.');
  const method = String(params.method || profile.config.method || 'POST').toUpperCase();
  const headers = { 'Content-Type': 'application/json' };
  if (profile.secrets.headerValue) headers[profile.config.headerName || 'Authorization'] = profile.secrets.headerValue;
  const res = await timedFetch(url, {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(params.payload || {}),
  }, { ms: 25_000, signal, profiles });
  await expectOk(res, profiles, 'n8n');
  const body = redactSecrets(await readBody(res, 1500), profiles);
  return { data: body, summary: `شغّلت الويب هوك «${profile.name}» (${method}) ✓ — رد الخدمة:\n${body || '(بدون محتوى)'}` };
}

/* ---- Telegram executor ---- */
async function execTelegram(profile, action, params, { signal, profiles }) {
  const token = profile.secrets.botToken || '';
  const tg = async (method, body) => {
    const res = await timedFetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }, { ms: 20_000, signal, profiles });
    await expectOk(res, profiles, 'Telegram');
    const j = await res.json();
    if (!j.ok) throw new Error(redactSecrets(`Telegram: ${j.description || 'فشل الطلب'}`, profiles));
    return j.result;
  };
  if (action === 'send') {
    const chatId = params.chat_id || profile.config.chatId;
    if (!chatId) throw new Error('حدد Chat ID بإعدادات الكونكتر أو بالطلب (استخدم «آخر التحديثات» لاكتشافه).');
    if (!String(params.text || '').trim()) throw new Error('ماكو نص للرسالة.');
    await tg('sendMessage', { chat_id: chatId, text: String(params.text).slice(0, 4000) });
    return { data: true, summary: `أرسلت رسالة تليجرام إلى ${chatId} ✓` };
  }
  if (action === 'updates') {
    const r = await tg('getUpdates');
    const rows = (r || []).slice(-5).map((u) => {
      const c = u.message?.chat || u.channel_post?.chat;
      return c ? `chat_id=${c.id} (${c.title || c.username || c.first_name || '?'})` : 'تحديث بدون محادثة';
    });
    return { data: rows, summary: rows.length ? `آخر تحديثات البوت:\n${rows.join('\n')}` : 'ماكو تحديثات — راسل البوت أولاً ثم جرّب مرة ثانية.' };
  }
  if (action === 'me') {
    const r = await tg('getMe');
    return { data: r, summary: `البوت شغال ✓ — @${r.username} (${r.first_name})` };
  }
  throw new Error('إجراء Telegram غير معروف.');
}

/* ---- Custom REST executor ---- */
async function execRest(profile, action, params, { signal, profiles }) {
  if (action !== 'call') throw new Error('إجراء REST غير معروف.');
  const base = trimBase(profile.config.baseUrl);
  if (!base) throw new Error('أضف Base URL بإعدادات الكونكتر.');
  const path = params.path ? (String(params.path).startsWith('/') ? params.path : `/${params.path}`) : '';
  const method = String(params.method || profile.config.method || 'GET').toUpperCase();
  const headers = {};
  if (profile.secrets.token) {
    headers[profile.config.authHeader || 'Authorization'] = `${profile.config.authPrefix ?? 'Bearer '}${profile.secrets.token}`;
  }
  const isWrite = !['GET', 'HEAD'].includes(method);
  if (isWrite) headers['Content-Type'] = 'application/json';
  const res = await timedFetch(`${base}${path}`, {
    method, headers,
    body: isWrite && params.body != null ? JSON.stringify(params.body) : undefined,
  }, { ms: 25_000, signal, profiles });
  await expectOk(res, profiles, profile.name || 'REST');
  const body = redactSecrets(await readBody(res, 3500), profiles);
  return { data: body, summary: `${method} ${profile.name} → HTTP ${res.status} ✓\n${body || '(بدون محتوى)'}` };
}

const EXECUTORS = {
  github: execGithub, supabase: execSupabase, cloudflare: execCloudflare,
  n8n: execN8n, telegram: execTelegram, rest: execRest,
};

/** Live Arabic status label per connector/action (exact أبو علي phrasing). */
export function connectorStatus(type, action) {
  if (type === 'github' && action === 'push') return 'أبو علي يزامن مع GitHub…';
  if (type === 'cloudflare') return 'أبو علي يراجع Cloudflare…';
  const name = CONNECTOR_CATALOG[type]?.name || 'الخدمة';
  return `أبو علي يتصل بـ ${name}…`;
}

/**
 * Run one connector action with full safety:
 *   write/deploy → one-tap confirmation FIRST (denied by default),
 *   live Arabic statuses, strict timeout, redacted errors, never throws.
 * `confirm(details) → Promise<boolean>` is provided by the chat panel.
 */
export async function runConnectorAction({ profile, action, params = {}, project, signal, onStatus, confirm } = {}) {
  if(profile?.type==='cloudflare'&&action==='deploy')action='trigger_deployment';
  if(profile && (profile.workspace_id||'primary')!==activeWorkspaceId())return {ok:false,message:'أبو علي: الهدف يتبع مساحة عمل أخرى.'};
  const epoch=sessionEpoch;
  const cat = CONNECTOR_CATALOG[profile?.type];
  const act = cat?.actions?.[action];
  if (!cat || !act) return { ok: false, message: 'إجراء كونكتر غير معروف.' };
  const profiles = [profile];
  const write = typeof act.write === 'function' ? !!act.write(params, profile) : !!act.write;
  try {
    if (write && ['github','supabase','cloudflare'].includes(profile.type)) {
      onStatus?.(connectorStatus(profile.type,action),cat.name);
      return await confirmedConnectorWrite({profile,action,params,project,confirm,signal});
    }
    if (write) {
      const description = act.describe ? act.describe(params, profile) : act.labelAr;
      const approved = confirm ? await confirm({ description, type: profile.type, action, profileName: profile.name, appName: cat.name }) : false;
      if (!approved) {
        return { ok: false, cancelled: true, write, message: 'أبو علي انتظر تأكيدك للإجراء الخارجي — تم الإلغاء بأمان.' };
      }
    }
    if (signal?.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
    onStatus?.(connectorStatus(profile.type, action), cat.name);
    onStatus?.('أبو علي يشغّل الأداة…', cat.name);
    const out = await EXECUTORS[profile.type](profile, action, params, { signal, project, profiles });
    if(epoch!==sessionEpoch)throw new DOMException('Workspace changed','AbortError');
    return { ok: true, type: profile.type, action, write, name: profile.name, ...out };
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    return { ok: false, type: profile.type, action, write, message: redactSecrets(e?.message || 'صار خطأ غير متوقع بالكونكتر.', profiles) };
  }
}
