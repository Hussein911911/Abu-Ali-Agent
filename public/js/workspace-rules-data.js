/** Plain project preferences only. Never copy credentials into this channel. */
export const WORKSPACE_RULES_LIMIT=3000;
export const WORKSPACE_RULE_PRESETS=[
 {label:'Mobile-first',text:'صمّم Mobile-first على 360px و390px و430px بدون تجاوز أفقي، مع أزرار واضحة وسهلة اللمس.'},
 {label:'React + TypeScript',text:'استخدم React وTypeScript حيث يناسب المشروع، وحافظ على الأنواع والاختبارات والميزات الموجودة.'},
 {label:'عربي مختصر',text:'جاوب بالعربي العراقي بصورة مختصرة وواضحة، واذكر النتيجة والخطوة التالية بدون حشو.'},
];
export function validateWorkspaceRules(value){
 if(typeof value!=='string')throw new Error('القواعد لازم تكون نصاً.');
 const text=value.trim();
 if(text.length>WORKSPACE_RULES_LIMIT)throw new Error('الحد الأقصى 3000 حرف.');
 // Reject recognizable credentials and opaque token-like strings. This is not a vault.
 if(/(?:\b(?:nvapi-|sk-|gsk_|ghp_|gho_|github_pat_|sb_secret_|AIza)[A-Za-z0-9_-]+|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|\b(?:Bearer|Basic)\s+\S+|(?:api[_ -]?key|token|password|secret)\s*[:=]\s*\S+|\b[A-Za-z0-9_-]{40,}\b)/i.test(text))throw new Error('لا تضع مفاتيح أو توكنات أو كلمات مرور ضمن قواعد المشروع.');
 return text;
}
export function safeWorkspaceRules(value){try{return validateWorkspaceRules(value);}catch{return '';}}
