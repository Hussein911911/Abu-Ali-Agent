/** Product facts, not authorization, discovery results or a claim of a live runner. */
export const ENVIRONMENT_CAPABILITIES = `Execution environment facts:
- This Studio has browser-side project files, code generation, surgical patches and sandboxed HTML/JS preview. It is NOT a persistent remote terminal, container, package manager, arbitrary process runner or full server-side app runtime.
- A connected GitHub/Supabase profile is a selected binding, NOT proof that a read succeeded or that upstream permissions allow every advertised action. Use actual tool results for verified access claims.
- GitHub tools support bounded repository inspection and confirmed feature-branch/file/PR operations. CI uses only the existing allowlisted manual studio-check.yml workflow through explicit /ci confirmation. No arbitrary shell, silent workflow installation or automatic CI dispatch.
- Supabase tools inspect exposed schema/data and perform supported, confirmed row writes under publishable-key/RLS restrictions. A separate /database review screen can create up to five NEW app_ tables from supabase/schema.json using OAuth management permission, explicit confirmation and the Studio single-use ledger. Types are allowlisted and owner-only authenticated RLS is generated server-side; no anonymous access, arbitrary SQL, existing-table changes or service_role keys. A schema file is a draft until the create_tables operation succeeds. This does not wire a frontend or implement a public booking backend.
- Production app backends, dependency installation, persistent processes, remote preview ports and isolated full-stack execution require a separately provisioned execution service; none is configured by this code. Never claim Arena-equivalent sandbox access.
- Propose frontend-only restaurant demos with mock data honestly. Do not call a mock checkout, local storage or preview a working production backend/payment integration.
- No test, deployed URL, command output, successful database read or changed repository file may be invented. Read-only questions do not authorize actions. External writes, merges, dispatch and deployment retain their independent explicit confirmations.`;

/** Exact self-capability questions only: never swallow a task or execute a connector. */
export function isCapabilityQuestion(value){
 const text=String(value||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').trim().replace(/[؟?!.,،]+$/g,'').trim();
 return /^(?:(?:شنو|ما هي|ماهي)\s+(?:صلاحياتك|صلاحيتك|صلاحيتتك|قدراتك|امكانياتك)|شنو\s+(?:تكدر|تگدر)\s+تسوي|عندك\s+(?:ترمنال|تيرمنال|terminal))$/i.test(text);
}
export function capabilityReply(profiles=[]){
 const types=new Set(profiles.map(p=>p.type));
 const lines=['أبو علي: أگدر أجهّز وأعدّل ملفات المشروع وأعرض واجهة تجريبية بالمعاينة. بس بيئتي حالياً مو ترمنال أو حاوية تطوير كاملة مثل Arena.'];
 if(types.has('github'))lines.push('• GitHub مفعّل لهذه المحادثة: فحص الملفات والمستودع. '+(profiles.some(p=>p.type==='github'&&p.config?.oauth)?'تعديلات عبر فرع وطلب دمج تحتاج تأكيدك وصلاحية OAuth.':'الربط اليدوي للقراءة فقط؛ الكتابة تحتاج OAuth.')+' نجاح الوصول والصلاحيات الفعلية يحتاج نتيجة فحص، مو مجرد الربط.');
 if(types.has('supabase'))lines.push('• Supabase مفعّل لهذه المحادثة: فحص الجداول المتاحة وقراءة/تعديل الصفوف ضمن RLS والصلاحيات والتأكيد. إنشاء جداول جديدة محدودة متاح من /database بعد مراجعة مخطط المشروع وتأكيد مستقل وصلاحية OAuth؛ مو SQL حر ولا تعديل جداول موجودة، ومو ربط تلقائي للواجهة.');
 if(types.has('cloudflare'))lines.push('• Cloudflare مفعّل لهذه المحادثة: فحص الموارد المدعومة، والنشر يحتاج تأكيد مستقل.');
 if(!types.size)lines.push('• ماكو كنِكتر مفعّل لهذه المحادثة؛ اختيار هدف وحده مو تفعيل.');
 lines.push('• الفحوصات الخارجية متاحة عبر /ci إذا workflow المدعوم موجود ومأذون، وبعد موافقتك؛ ما شغّلت فحص هسه.');
 lines.push('• ما أگدر أشغّل npm أو سيرفر دائم داخل Pages. تجربة مطعم ببيانات وهمية ممكنة؛ باكند حقيقي وبيئة كاملة يحتاجان تجهيز إضافي.');
 return lines.join('\n\n');
}
export function incompleteReplyNotice(reason){
 const value=String(reason||'').toLowerCase();
 if(['length','max_tokens','max_output_tokens'].includes(value))return 'أبو علي: الرد غير مكتمل لأن المزوّد وصل حدّ الإخراج. اكتب «كمل الرد» إذا تريد أكمّله؛ ما نفّذت إجراء إضافي.';
 if(value&& !['stop','end_turn','stop_sequence','completed'].includes(value))return 'أبو علي: المزوّد أنهى الرد بسبب حدّ أو قيد؛ ممكن يكون الرد غير مكتمل. ما أگدر أعتبره جواباً كاملاً.';
 return '';
}
