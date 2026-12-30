import {normalizeIntent} from './conversation-intent.js';
/** Intent helpers only. Never authorize a remote action from conversational text. */
export function mergeFollowUp(value){
 const text=normalizeIntent(value).replace(/[.!؟?،]+$/g,'').trim();
 return /^(?:(?:تمام|زين|يلا|هسه|اوكي)\s+)*(?:(?:سوي|سويلي|اعمل|نفذ)\s+)?(?:ادمج|دمج|merge)(?:\s+(?:التغييرات|الموقع|المشروع|الكود|الفرع|هسه|الان|now|it|changes))?$/i.test(text);
}
export function taskFollowUp(value){
 const text=normalizeIntent(value).trim();
 if(mergeFollowUp(text))return true;
 return /^(?:انت\s+)?(?:مو\s+)?(?:سويت|بنيت|خلصت|كملت|جهزت|وين|شنو صار|شصار|هل انتهيت|did you|have you|where is|is it done|continue|كمل|كملها|كمّل|نفس|عدله|عدّل|غير|غيّر)\b/i.test(text)||/^(?:انت\s+)?(?:مو\s+)?(?:سويت|بنيت|خلصت|كملت|جهزت|وين|شنو صار|شصار|كمل|كملها|نفس|عدله|عدل|غير)(?:\s|$)/i.test(text);
}
export function projectEvidence(project){
 const names=project?[...(project.html?.trim()?['index.html']:[]),...Object.entries(project.files||{}).filter(([name,value])=>name!=='index.html'&&typeof value==='string'&&value.trim()).map(([name])=>name)]:[];
 return '\n[Application evidence — scoped current project]\n'+(names.length?`Saved local project exists: ${names.length} non-empty files. This proves saved source only, not successful browser rendering, tests, a GitHub branch, an open PR, merge or deployment. Do not restart discovery when asked whether this site was built. Distinguish existing files from verified behavior.`:'No non-empty saved files are linked to this conversation. Prior plans or assistant code blocks are not proof of a saved or deployed website. Explain this distinction without claiming no remote PR exists.')+' For merge requests inspect the selected repository/open PRs through the confirmation workflow. No local diff is not proof there is nothing on GitHub to merge. Never invent a PR, commit or deployment.\n[End application evidence]';
}

/** Exact status questions: evidence answer, not a fresh build request. */
export function siteStatusInquiry(value){
 const text=normalizeIntent(value).replace(/[؟?!.،]/g,'').trim();
 return /^(?:انت\s+)?(?:مو\s+)?(?:سويت|بنيت|خلصت|كملت|جهزت)\s+(?:الموقع|المشروع)(?:\s+(?:لو لا|او لا|بعد|لو بعد))?$/.test(text)||/^(?:وين|اين)\s+(?:الموقع|المعاينه|المعاينة)$/.test(text);
}

/**
 * Imperative edit requests aimed at the linked site ("كبر الخط"،
 * "غيّر لون الخلفية"، "اضف قسم تواصل"). Pure text intent only: callers must
 * still require a linked project with saved files and no analysis-only or
 * status-question framing before routing these to code.
 */
export function siteEditRequest(value){
 const text=normalizeIntent(value).trim();
 if(!text||text.startsWith('/'))return false;
 const verb=/(?:عدّل|عدل|غيّر|غير|بدّل|بدل|كبّر|كبر|صغّر|صغر|أضف|اضف|إحذف|احذف|شيل|لوّن|لون|حرّك|حرك|رتّب|رتب|وسّع|وسع|قصّر|قصر|زوّد|زود|نقّص|نقص|حوّل|حول|edit|change|update|add|remove|delete|resize|recolor|restyle|move)/i.test(text);
 if(!verb)return false;
 const siteNoun=/(?:الموقع|المشروع|الصفحة|الصفحه|الواجهة|الواجهه|الخلفية|الخط|الحجم|اللون|الألوان|الالوان|التصميم|القسم|الأزرار|الازرار|العنوان|القائمة|المحتوى|الشكل|المظهر|html|css)/i.test(text);
 return siteNoun||text.split(/\s+/).length<=6;
}
/** A short imperative continues the local website task, not any external write. */
export function implementationFollowUp(value){
 const text=normalizeIntent(value).replace(/[؟?!.،]/g,'').trim();
 return /^(?:(?:تمام|يلا|هسه|اوكي)\s+)*(?:ابني|ابنيه|ابنيها|ابدا البناء|نفذ التصميم|نفذ الخطه|نفذ الخطة|build it|build|implement it|start building)(?:\s+(?:هسه|الان|now|please|الموقع))?$/i.test(text);
}
export function hasWebsiteTask(rows,project){
 if(project?.html?.trim())return true;
 return rows.slice(-20).some(row=>/(?:موقع|صفحة|صفحه|واجهة|واجهه|website|landing page|HTML)/i.test(String(row.content||'').slice(0,12000)));
}
/** Status only: never authorize push/merge or route these questions to inference. */
export function githubSaveInquiry(value){
 const text=normalizeIntent(value).trim();
 const github=/(?:github|git\s*hub|كيتهب|كيت\s*هب|جيت\s*هب|جتهب|غيت\s*هب|گيت\s*هب|گيتهاب|جيتهاب)/i;
 if(!github.test(text)||text.length>240)return false;
 if(/(?:ارفع|ادفع|احفظ|خزن|ادمج|انشر|push|upload|merge|deploy)(?:\s|$)/i.test(text))return false;
 return /(?:هل|محفوظ|موجود|انحفظ|انحفض|حفظته|حفضته|رفعت|saved|is .*on|did you|have you|لو لا)/i.test(text);
}
