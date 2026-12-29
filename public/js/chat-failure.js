/** Fixed, safe diagnostics only. Never display provider bodies, URLs, keys or traces. */
export function chatFailure(error,{offline=false,partial=false}={}){
 const code=String(error?.code||'');const status=Number(error?.upstreamStatus||error?.status);
 let reason;
 if(offline)reason='الجهاز غير متصل بالإنترنت. اتصل بالنت وبعدين جهّز المحاولة من جديد.';
 else if(['AUTH_REQUIRED','SIGN_IN_REQUIRED','SESSION_EXPIRED'].includes(code))reason='جلسة الدخول منتهية أو غير صالحة. سجّل دخولك من جديد؛ ما تغيّرت رسالتك.';
 else if(/^AUTH_/.test(code))reason='تعذّر التحقق من جلسة الدخول. جرّب لاحقاً أو راجع إعداد تسجيل الدخول.';
 else if(code==='RATE_LIMITED'||status===429)reason='وصلنا حدّ الطلبات. انتظر شوي قبل إعادة المحاولة.';
 else if(code==='TIMEOUT'||code==='PROVIDER_TIMEOUT'||code==='VISION_TIMEOUT'||status===408||status===504)reason='انتهت مهلة انتظار الرد. جرّب مرة ثانية بعد قليل أو اختَر نموذجاً آخر من الإعدادات المتقدمة.';
 else if(code==='NETWORK'||error instanceof TypeError)reason='انقطع الاتصال أثناء طلب الرد. تأكد من الشبكة ثم حاول مجدداً.';
 else if(code==='CODE_NOT_RETURNED')reason='وصل رد نصّي بدون ملفات كود؛ ما اعتبرت الموقع مبنياً. الرد محفوظ، وتقدر تجهّز طلب بناء جديد بدون رفع خارجي.';
 else if(code==='CONTENT_BLOCKED')reason='الخدمة أوقفت الرد وفق قيود المحتوى. راجع صياغة الطلب؛ ما اكتملت المهمة.';
 else if(code==='EMPTY_RESPONSE')reason='الخدمة أنهت الطلب بدون نص قابل للعرض. ما اعتبرت المهمة مكتملة؛ جهّز محاولة جديدة أو اختَر نموذجاً آخر.';
 else if(code==='PROVIDER_INVALID_RESPONSE')reason='وصلت استجابة بصيغة غير متوقعة بدل تدفّق الرد. راجع حالة الخدمة أو جرّب لاحقاً.';
 else if(code==='PROVIDER_STREAM_ERROR'&&!status)reason='الخدمة بدأت الاتصال ثم أرسلت خطأ أثناء تدفّق الرد. ما وصل رمز سبب تفصيلي؛ جرّب لاحقاً أو اختَر نموذجاً آخر.';
 else if(code==='VISION_UNSUPPORTED')reason='النموذج المختار ما يدعم تحليل الصور. اختَر Auto أو نموذج يدعم الصور ثم أعد إرفاق الصورة.';
 else if(code==='NO_KEY'||code==='PROVIDER_UNAVAILABLE'||code==='NO_PROVIDER'||code==='NO_VISION')reason='ماكو اتصال ذكاء متاح حالياً أو الإعداد غير جاهز. راجع حالة الاتصال بالإعدادات.';
 else if(status===401||status===403)reason='الخدمة رفضت التفويض أو الصلاحية. راجع حالة الربط؛ ما أگدر أؤكد أن المفتاح صالح.';
 else if(status===404)reason='النموذج أو مسار الخدمة مو متاح. راجع الاختيار والإعدادات.';
 else if(status>=500&&status<=599)reason='الخدمة رجّعت خطأ مؤقت. حاول لاحقاً؛ إذا تكرر راجع إعداد الاتصال.';
 else reason='تعذّر إكمال الرد. السبب الدقيق مو متاح بهالاستجابة؛ راجع الاتصال وحالة الخدمة.';
 return 'أبو علي: '+reason+(partial?' النص الجزئي محفوظ؛ الإكمال يحتاج طلب جديد.':'')+' ما أعدت إرسال المهمة تلقائياً.';
}
