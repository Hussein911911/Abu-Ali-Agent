/** Exact courtesy turns only. No task, factual answer, tool result or permission. */
export const normalizeIntent=value=>String(value||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').trim();
export function greetingReply(value){
 const text=normalizeIntent(value);if(!text||text.length>120)return null;
 const compact=text.toLowerCase().replace(/[\s!?؟.,،؛:]+/g,'');
 if(/^(?:السلامعليكم|سلامعليكم)(?:ورحمةالله)?(?:وبركاته)?$/.test(compact))return 'أبو علي: وعليكم السلام ورحمة الله، حيّاك!';
 if(/^(?:hello|hi|hey)$/.test(compact))return 'Abu Ali: Hi! What would you like to work on?';
 if(/^(?:ها(?:باشا|باشه|باشة|بشا|حبيبي|غالي)|هلا|هلو|مرحبا|اهلا)(?:يا)?(?:باشا|باشه|حبيبي|غالي|بيك|ابوعلي)?$/.test(compact))return 'أبو علي: هلا بيك، شنو تحب نسوي اليوم؟';
 return null;
}

/** Short information requests are not authorization to build or operate tools. */
export function simpleInquiry(value){
 const text=normalizeIntent(value);
 if(!text||text.length>280||/https?:|```|^\//i.test(text))return false;
 if(!/^(?:شنو|شلون|ليش|كيف|ما هو|ما هي|ماهو|ماهي|متى|وين|اريد اعرف|اريد افهم|ممكن تشرح|ممكن توضح|تكدر تشرح|عندي سوال|عندي سؤال|اشرح|what\b|why\b|when\b|where\b|how\b|explain\b|can you explain\b)/i.test(text))return false;
 if(/(?:نفذ|نفّذ|طبق|عدّل|عدل|اصلح|صلح|مشروعي|مستودعي|موقعي|بياناتي|حسابي|خطوة بخطوة|معماري|قارن|مقارنة|برهن|متعدد المستخدمين|مدفوعات|صلاحيات|\b(?:fix|debug|patch|refactor|implement|execute|deploy|my (?:project|repo|website|database|backend|account)|architecture|architectural|compare|proof|prove|step.by.step|deep reasoning|workflow|authentication|payments?|checkout)\b)/i.test(text))return false;
 // Explicit second imperative must not be swallowed by a question prefix.
 if(/(?:وبعدها|وبعدين|ثم|و(?:ابني|انشئ|سوي|ارسم|صمم)|\b(?:and then|then build|then create)\b)/i.test(text))return false;
 return true;
}
