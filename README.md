# Menuat Instagram

صور منشورات حساب إنستقرام @menuat.site (1080×1350).

## النشر التلقائي

`.github/workflows/publish.yml` ينشر كل يوم الساعة 8 مساءً تقريباً بتوقيت السعودية (ما ينشر إلا بين 7:45 و11 الليل، لأن GitHub يأخّر التشغيل المجدول ساعات)، وينشر أول منشور في `posts.json` ما انتشر للحين (منشور واحد باليوم كحد أقصى، والريلز ما تنحسب).

- **منشور جديد:** ارفع الصورة للمستودع وأضف `{ "image": "...", "caption": "..." }` في آخر `posts.json`. أول سطر من الكابشن هو اللي يميّز المنشور، فلازم يكون مختلف عن باقي المنشورات.
- **تجربة بدون نشر:** Actions ← Publish daily Instagram post ← Run workflow، وخلّ «dry run» مفعّل.
- **إعداد لمرة وحدة:** Settings ← Secrets and variables ← Actions ← New repository secret، باسم `IG_ACCESS_TOKEN` وقيمته توكن إنستقرام طويل المدى (من Meta for Developers ← تطبيقك ← Instagram ← API setup with Instagram login ← Generate token). السكربت يجدد التوكن بعد كل نشر.
- السكربت يعرف نوع التوكن لحاله: توكن Instagram Login (يبدأ بـ IGAA) أو Facebook Login (يبدأ بـ EAA).
- لو فشل النشر، GitHub يرسل إيميل لصاحب المستودع، والسبب يطلع في صفحة التشغيل.
