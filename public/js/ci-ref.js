/** A UI hint only; the server still validates selected repo, branch SHA and consent. */
export function safeCIRef(value){return typeof value==='string'&&value.length>0&&value.length<=160&&/^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(value)&&!value.includes('..')&&!value.includes('//')&&!value.endsWith('/')&&!value.endsWith('.lock')&&!value.startsWith('refs/')&&!/(?:gh[pousr]_|github_pat_|gsk_|nvapi-|eyJ|token|secret|(?:\d{1,3}\.){3}\d{1,3})/i.test(value);}
export function ciCommandRef(detail){const match=String(detail||'').match(/^--ref ([^\s]+)$/);return match&&safeCIRef(match[1])?match[1]:null;}
export function ciDraft(ref){return safeCIRef(ref)?'/ci --ref '+ref:'/ci ';}
