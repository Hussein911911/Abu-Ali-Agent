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
