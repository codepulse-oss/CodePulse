<div align="center" dir="rtl">

<h1>CodePulse</h1>

<p><strong>منصة ذكية لمراجعة الكود والأمان وجودة الظهور</strong></p>
<p>تحليل شجرة الاعتماديات AST محلياً · كشف الثغرات والاعتماديات CVE · تدقيق التطابق عبر الطبقات · تدقيق SEO و GEO للذكاء الاصطناعي · تحقق مغلق الحلقات</p>

<p dir="ltr">
  <a href="./README.md">English</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.ar.md"><strong>العربية</strong></a> ·
  <a href="./README.fr.md">Français</a>
</p>

<p dir="ltr">
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag" alt="أحدث إصدار" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-emerald.svg" alt="MIT SDK" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>تحميل تطبيق سطح المكتب</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>موسوعة التوثيق (Wiki)</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>تطبيق GitHub</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>سياسة الخصوصية</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>شروط الاستخدام</strong></a>
</p>

</div>

<div dir="rtl">

---

## لماذا CodePulse؟

يجمع **CodePulse** بين **تحليل AST عبر Tree-sitter WASM**، و**الفحص الحتمي SAST مع 7 عائلات فحص موسّعة**، و**فحص ثغرات المكتبات OSV CVE**، و**رادار التطابق عبر الطبقات (`DB ↔ API ↔ UI`)**، و**تدقيق SEO و GEO لمحركات البحث والذكاء الاصطناعي**، و**المناظرة الهجومية ثنائية الأدوار عبر مفتاحك الخاص (BYOK)** ضمن واجهة سطح مكتب هادئة تدعم خط **Cairo** العربي محلياً بالكامل.

- **تشغيل محلي كامل دون أي خادم خارجي:** يعمل على جهازك (Windows و macOS و Linux) أو داخل حاوية Docker مع تشفير المفاتيح محلياً عبر `safeStorage`.
- **مفتاح ذكاء اصطناعي واحد (BYOK):** يدعم **Google Gemini** و **OpenAI** و **Anthropic Claude** و **OpenRouter** و **Ollama** المحلي أو أي نقطة متوافقة.
- **توفير 95% من التوكنز ودقة 100%:** تقليص السياق عبر AST من `4,892` إلى `258` توكن مع `100.0%` دقة واستدعاء في [AACR-Bench](benchmarks/run-eval.ts).
- **تحكم كامل بمزامنة GitHub:** ميزة `autoScanOpenPrsOnPoll` معطّلة افتراضياً؛ ينبّهك التطبيق بتحديثات طلبات الدمج وينتظر ضغطك على **Review Now** دون استهلاك رصيدك في الخلفية.

---

## وضع الفحص الشامل المتكامل (`comprehensive`) وأوضاع التحليل

| الوضع | الهدف | استهلاك التوكنز | المحركات المُشغّلة |
| --- | --- | --- | --- |
| **`comprehensive`** *(الأساسي)* | **الفحص الشامل المتكامل** للكود والأمان والأداء والظهور | متكيّف | شجرة AST + فحص SAST + الفاحصات السبع الموسّعة + ثغرات OSV CVE + رادار الطبقات + SEO و GEO + مناظرة وفحص هجومي |
| **`debate`** *(الافتراضي للـ PR)* | مراجعة دقيقة مع إسقاط الإنذارات الخاطئة | متوسط | AST + SAST + مناظرة `Finder` ضد `Skeptic` + التحقق من دقة السطور |
| **`adversarial`** | اختبار اختراق وتزامن ومخاطر مالية | متوسط–عالٍ | تدقيق استغلال الثغرات، سباقات TOCTOU، ومسارات الفشل المفتوح |
| **`security`** | تركيز أمني على OWASP والأسرار والثغرات | منخفض–متوسط | SAST + أدوات خارجية اختيارية + OSV + إعدادات البيئة و CI |
| **`seo-geo`** | تدقيق محركات البحث وظهور الذكاء الاصطناعي | 0–منخفض | فحص `CP-SEO-*` و `CP-GEO-*` (`llms.txt` و JSON-LD وروبوتات AI) |
| **`deep`** | مراجعة معمارية متعددة المراحل | عالٍ | حزم مترابطة + رادار التطابق عبر الطبقات + OSV |
| **`fast`** | بوابة فحص سريعة بدون ذكاء اصطناعي | **0** | فحص AST + قواعد SAST الحتمية فقط |
| **`docs`** | توليد توثيق معماري حي بالـ Mermaid | منخفض | `ARCHITECTURE.md` و `API_CATALOG.md` و `DATABASE_ERD.md` و `RBAC_MATRIX.md` |

### عائلات الكشف الشاملة (`v1.3.0`)
- **الأمان والمصادقة (`Security & Auth`):** مفاتيح API المكشوفة، حقن SQL و PostgREST `.or()`، ثغرات XSS/RCE، المصادقة المفتوحة (`jwt.decode`)، وحقن الأوامر.
- **المالية والتزامن:** حسابات العملات العائمة (`parseFloat`)، الحالات المشتركة المتغيرة في العمليات غير المتزامنة.
- **ثغرات المكتبات (`OSV CVE`):** فحص `package.json` و `requirements.txt` و `Cargo.toml` و `go.mod`.
- **رادار التطابق عبر الطبقات:** كشف اختلاف أعمدة SQL/Prisma عن واجهات TypeScript، ومسارات التعديل الحساسة غير المحمية، ونداءات الواجهة لمسارات خلفية غير موجودة.
- **الأداء و N+1:** استدعاءات `await` داخل `.map()` والحلقات، استعلامات `SELECT *` بدون `WHERE`/`LIMIT`، دوال `useEffect` دون تنظيف، و `fetch()` دون مهلة `AbortSignal`.
- **الاعتمادية (`Reliability`):** كتل `catch {}` الفارغة، شروط السماح المفتوحة `|| true`، ومقارنة الأسرار عبر `===` بدلاً من `timingSafeEqual`.
- **إمكانية الوصول (`Accessibility`):** صور `<img>` بلا `alt`، عناصر تفاعلية بلا دعم لوحة المفاتيح، وحقول إدخال بلا تسمية، ووسم `<html>` بلا `lang`.
- **البيئة والـ Docker و CI:** متغيرات `NEXT_PUBLIC_*`/`VITE_*` الحساسة، إعدادات `CORS *` مع بيانات الاعتماد، حاويات Docker بصلاحية `root` أو وسم `:latest`، وتشغيل `curl | bash` أو صلاحيات `write-all` في GitHub Actions.
- **الكود الميت ودعم اللغات (`Dead Code & i18n/RTL`):** استيرادات نسبية مكسورة، بقاء `debugger;`, كود ميت بعد `return`، خصائص CSS اتجاهية ثابتة في واجهات RTL، ومفاتيح ترجمة ناقصة.

---

## التثبيت والتشغيل (`v1.3.0`)

حمّل المثبّتات الرسمية مباشرة من [**إصدارات GitHub (`v1.3.0`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v1.3.0):

- **ويندوز (`x64`):** `CodePulse-Setup-1.3.0-x64.exe` (مع شريط النظام والتحديث التلقائي ورسالة خيار إبقاء أو حذف البيانات في `%APPDATA%\CodePulse` عند إلغاء التثبيت) و `CodePulse-Portable-1.3.0-x64.exe`، أو عبر **Scoop / WinGet**.
- **ماك (`arm64` و `x64`):** حزم `CodePulse-1.3.0-arm64.dmg` و `CodePulse-1.3.0-x64.dmg` (راجع [قسم ماك في الـ Wiki](https://github.com/ymorningstar/CodePulse/wiki/Installation-and-Setup#macos-troubleshooting) لخطوة التشغيل الأول).
- **لينكس (`x64`):** حزم `.deb` و `.rpm` و `.AppImage` و `.tar.gz`.

```bash
npx codepulse install     # ربط وكلاء البرمجة (Antigravity, Cursor, Claude Code, Codex, Windsurf, OpenCode)
npx codepulse ui          # فتح لوحة التحكم المحلية على http://127.0.0.1:4310
docker compose up -d      # استضافة خادم Docker مع نقطة /mcp
```

---

## الخصوصية والشروط والترخيص
- [**سياسة الخصوصية (`PRIVACY.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md) · [**شروط الاستخدام (`TERMS.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md) · [**إعداد القياس الاختياري**](./docs/TELEMETRY_SETUP.md)
- النواة مرخّصة تحت [`AGPL-3.0-only`](./LICENSE)، وحزم SDK والقوالب تحت [`MIT`](./templates/LICENSE).

</div>
