<div align="center">

<img src="./docs/logo.svg" width="96" alt="شعار CodePulse" />

<h1>CodePulse <code>v3.1.7</code></h1>

<p><strong>خزنة ذكاء اصطناعي متعددة الملفات (15 مزوّداً + <code>Pollinations.ai</code> المجاني بدون مفتاح) · 7 واجهات استخبارات وتهديدات عامة مجانية · واجهة هادئة بعمودين · 20 ثيماً · موثوقية SLSA وVirusTotal</strong></p>
<p>مسار تحليل مترابط من 4 مراحل + Agent-2 · خريطة <code>PageRank</code> المرجحة · 36 لغة Tree-sitter WASM + <code>@ast-grep/napi</code> + <code>oxlint</code> · تكامل FIRST EPSS + CISA KEV + CVE.org + Google <code>deps.dev</code> + OpenSSF Scorecard + Google DoH/RDAP · استوديو SEO/GEO ومؤشرات Core Web Vitals لسطح المكتب والجوال · وضع العزل الصارم <code>Strict Air-Gap</code> · <code>17</code> أداة MCP</p>

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.ar.md"><strong>العربية</strong></a> ·
  <a href="./README.fr.md">Français</a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CodePulse CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/release.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/release.yml/badge.svg" alt="سير عمل الإصدار" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag&logo=github" alt="أحدث إصدار" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases"><img src="https://img.shields.io/github/downloads/ymorningstar/CodePulse/total?color=22c55e&logo=github" alt="التنزيلات" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/v/@codepulse-oss/cli?label=npm&logo=npm" alt="إصدار npm" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/badge/npx-%40codepulse--oss%2Fcli-cb3837?logo=npm&logoColor=white" alt="npx @codepulse-oss/cli" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/l/@codepulse-oss/cli?color=2563eb" alt="رخصة npm" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/pkgs/container/codepulse"><img src="https://img.shields.io/badge/Docker-ghcr.io%2Fymorningstar%2Fcodepulse-2496ED?logo=docker&logoColor=white" alt="صورة Docker" /></a>
  <a href="https://github.com/ymorningstar/CodePulse"><img src="https://img.shields.io/github/stars/ymorningstar/CodePulse?style=flat&logo=github&color=f59e0b" alt="نجوم GitHub" /></a>
</p>
<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Windows-NSIS%20%7C%20Portable-0078D6?logo=windows&logoColor=white" alt="Windows" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/badge/macOS-arm64%20%7C%20x64%20DMG-000000?logo=apple&logoColor=white" alt="macOS" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Linux-AppImage%20%7C%20deb%20%7C%20rpm-FCC624?logo=linux&logoColor=black" alt="Linux" /></a>
  <a href="./extensions/vscode-codepulse"><img src="https://img.shields.io/badge/VS%20Code%20%2F%20Cursor-Extension%203.1.7-007ACC?logo=visualstudiocode&logoColor=white" alt="إضافة VS Code" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><img src="https://img.shields.io/badge/Git%20Hosts-GitHub%20%7C%20GitLab%20%7C%20Bitbucket-6e56cf" alt="منصات Git" /></a>
  <a href="https://github.com/apps/codepulsebot"><img src="https://img.shields.io/badge/GitHub%20App-codepulsebot-238636?logo=github&logoColor=white" alt="codepulsebot" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-Stdio%20%26%20%2Fmcp%20HTTP-0ea5e9" alt="بروتوكول MCP" /></a>
</p>
<p>
  <img src="https://img.shields.io/badge/Node-%3E%3D22.0.0-339933?logo=nodedotjs&logoColor=white" alt="Node &gt;=22" />
  <img src="https://img.shields.io/badge/لغات%20الواجهة-EN%20%7C%20ES%20%7C%20AR%20%7C%20FR-7c3aed" alt="لغات الواجهة" />
  <a href="./benchmarks/run-public-cves.ts"><img src="https://img.shields.io/badge/Public%20CVE%20Bench-100%25%20F1-10b981" alt="اختبار CVE" /></a>
  <a href="https://www.virustotal.com/"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/ymorningstar/CodePulse/main/docs/badges/virustotal.json" alt="فحص VirusTotal لويندوز" /></a>
  <a href="./docs/RELEASE_SIGNING.md"><img src="https://img.shields.io/badge/SLSA-Build%20Provenance-16a34a?logo=github&logoColor=white" alt="شهادة بناء SLSA" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/security/policy"><img src="https://img.shields.io/badge/Security%20Policy-SECURITY.md-16a34a?logo=github&logoColor=white" alt="سياسة الأمان" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="رخصة AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-10b981.svg" alt="رخصة MIT" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>تحميل تطبيق سطح المكتب</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>موسوعة التوثيق Wiki</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>تطبيق GitHub</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>سياسة الخصوصية</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>شروط الاستخدام</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse"><strong>ادعمنا بنجمة ⭐</strong></a>
</p>

<br />

<img src="./docs/screenshots/cockpit-overview.svg" width="92%" alt="نظرة عامة على واجهة CodePulse v3.1.7" />

</div>

<div dir="rtl">

---

## ما الجديد في الإصدار `v3.1.7`؟

يقدّم إصدار **CodePulse `v3.1.7`** **خزنة ملفات الذكاء الاصطناعي المشفّرة (15 مزوّداً + `Pollinations.ai` المجاني بدون مفتاح)**، ويدمج **7 واجهات برمجية عامة مجانية لاستخبارات التهديدات وسلاسل التوريد والنطاقات**، ويعيد بناء شاشة الإعدادات مع **البحث الفوري، وتحجيم الواجهة/الفروقات، وصحة SQLite (`VACUUM`/`Prune`)، ووضع العزل الصارم `Strict Air-Gap`**، إلى جانب توثيق سلسلة الإمداد عبر **SLSA Build Provenance والفحص الآلي عبر VirusTotal API v3**:

1. **خزنة الملفات المتعددة + 15 مزوّد ذكاء اصطناعي + الوضع المجاني بدون مفتاح (`Pollinations.ai`):**
   - احفظ واستنسخ واختبر وفعّل عدة ملفات ذكاء اصطناعي مسمّاة ومشفّرة محلياً (**DPAPI / Keychain / libsecret**) مع عزل كامل لمفتاح API والترويسات المخصصة ودرجة الحرارة وحدود الإخراج والمهلة الزمنية، بالإضافة إلى **مبدّل بنقرة واحدة** داخل درج المساعد (`Ctrl+L`) وشريط الحالة السفلي.
   - دعم متكامل لـ **15 مزوّداً** (`pollinations-free`, `gemini`, `openai`, `anthropic`, `groq`, `cerebras`, `deepseek`, `mistral`, `xai`, `together`, `github-models`, `openrouter`, `ollama`, `lmstudio`, `openai-compatible`) مع **اكتشاف تلقائي على 4 منافذ محلية** (`11434`, `1234`, `8080`, `1337`). عند تفعيل `pollinations-free` يُقفَل جدار الخصوصية وإخفاء المسارات إلزامياً بعد إقرار مستخدم لمرة واحدة.
2. **استثمار عميق لـ 7 واجهات استخبارات عامة مجانية (مخبأة في SQLite لمدة 24 ساعة ومحمية بـ Air-Gap):**
   - **أولوية FIRST EPSS + CISA KEV:** شارات **`CISA KEV`** للثغرات المستغلة فعلياً، ونسبة احتمال الاستغلال EPSS، وترقية الخطورة تلقائياً إلى `critical`، وخيار فرز **"المستغلة فعلياً أولاً (KEV+EPSS)"** في الواجهة وتقارير SARIF v2.1 وHTML وMarkdown.
   - **Google `deps.dev` + OpenSSF Scorecard وسجل `CVE.org` الرسمي:** تقييم `0–10` لأمان المستودع والمكتبات في تبويب **Security Trends & SBOM**، ونافذة تفصيلية لـ CVSS/CWE عند النقر على أي شارة `CVE-YYYY-NNNN`.
   - **فحص Google DoH DNS + `RDAP.org` (`<30 يوماً`) + مدقق W3C Nu:** التحقق من سجلات `SPF` و`DMARC` و`CAA` و`IPv6` وتنبيه انتهاء صلاحية النطاق في أقل من 30 يوماً داخل **SEO, GEO & Page Vitals**.
3. **ترقية شاشة الإعدادات وشارة `#versionPill` التفاعلية وتوثيق Windows SmartScreen / SLSA / VirusTotal:**
   - تتلوّن شارة `#versionPill` بلون الثيم النشط عبر كافة الثيمات الـ 20 (`.pill-version`) مع تنبيه برتقالي واضح `.pill-update-available` (`#f97316`) عند توفر تحديث؛ وبحث مباشر في الإعدادات، وتحجيم الواجهة (`90%–115%`)، وخيار تعطيل تسريع GPU، و`VACUUM` + تنظيف المهام، وتوليد شهادات **SLSA v2** و**VirusTotal API v3** ([دليل التوقيع والاعتماد](./docs/RELEASE_SIGNING.md)).

### أبرز ما جاء في الإصدار السابق (`v3.1.6`)

يُكمل **CodePulse `v3.1.6`** مراجعة جودة وأمان شاملة وفق **12 معياراً هندسياً للمؤسسات**، ويقدّم معالج تهيئة تفاعلياً من **6 مراحل** مع **تشخيص أعطال ذكي يحترم الخصوصية**:

1. **معالج الإعداد الموجّه من 6 مراحل (`الترحيب ← الإعداد ← تخطّي خطوة / الاستكمال لاحقاً ← جولة تفاعلية`):**
   - بطاقة ترحيب تتضمن مبدّل اللغة المباشر (`EN / AR RTL / ES / FR`) وأزرار المظاهر السريعة (`Obsidian`, `Sakura`, `Blush`, `Light`)، وأزرار **`تخطّي هذه الخطوة ←`** و**`الاستكمال لاحقاً`** التي تحفظ التقدم في SQLite وتُظهر شارة **`الإعداد X/5 · استكمال ◂`** الهادئة مع جولة سريعة للتعرف على كافة مناطق الواجهة.
2. **قياس خصوصي متكامل وتشخيص أعطال محلي وسحابي اختياري (`~/.codepulse/crash.log`):**
   - أحداث تلقائية (`app_heartbeat` كل 24 ساعة، و`finding_dismissed`، و`report_exported`، و`crash_report` منزوع المسارات والأسرار بالكامل)؛ مع ترقية Cloudflare Worker [`infra/telemetry-worker/`](./infra/telemetry-worker/) بمخطط ترحيل `0002_v316_metrics.sql`، ولوحة تحكم محمية **`/dashboard`** وإحصاءات **`/stats`** موسعة، وزر **`اختبار الاتصال المباشر`** وفحص `codepulse doctor`.
3. **تحصين شامل لسطح المكتب وSQLite وأدوات MCP:**
   - تفعيل `sandbox: true` في Electron ومعالجة تعافٍ تلقائي عند `render-process-gone`، وضبط `PRAGMA busy_timeout = 5000` ونقطة حفظ WAL عند الإغلاق، وتشديد التحقق عبر Zod في خادم MCP.

### أبرز تحديثات الإصدار السابق (`v3.1.5`)

يرتقي إصدار **CodePulse `v3.1.5`** بالواجهة الهادئة وتجربة سطح المكتب وأدوات الأداء والسيو مع الحفاظ على **100%** من جميع المحركات والمزايا السابقة:

1. **إعادة تصميم هادئة من عمودين + 20 ثيماً مصمماً بعناية (بما في ذلك `Sakura Pink` 🌸 و`Blush Rose Light` 🌷):**
   - شريط جانبي قابل للطي بعرض `248px` (`Ctrl+B`)، شريط سياق نظيف مع درج خيارات قابل للطي `+ Scan Options ▾`، درج **المساعد الذكي (`Ctrl+L`)**، و**وضع التركيز Zen (`Ctrl+Shift+Z`)**.
   - **20 ثيماً كاملاً** (`All / Dark / Light` في شبكة `4×5`) تشمل **Sakura Pink** الداكن و**Blush Rose Light** الفاتح و**Catppuccin** و**Gruvbox** و**Synthwave** و**Oceanic** و**Forest** و**Crimson** و**Solarized Day** و**High-Contrast OLED**.
2. **استوديو `SEO, GEO & Page Vitals` المزدوج (`Ctrl+5`):**
   - يعمل لكلٍ من **فحص الكود المصدري للمشروع** (مع مولدات نقرة واحدة لملفات `robots.txt` و`sitemap.xml` و`llms.txt` و`JSON-LD`) و**فحص أي رابط موقع حي أو خريطة Sitemap بدون الحاجة لربط مستودع** مع قياس إلزامي لمؤشرات **Core Web Vitals** لسطح المكتب (`1440×900`) والجوال (`390×844`) (`LCP`, `CLS`, `INP/TBT`, `FCP`, `TTFB`) ومصفوفة **8 روبوتات ذكاء اصطناعي** وحماية SSRF صارمة.
3. **7 ميزات إنتاجية احترافية وقوائم نظام Desktop كاملة وتسريع CI/Release (`~6–9 دقائق`):**
   - **تصدير تقارير `.html` تفاعلية مستقلة بدون إنترنت**، **الاكتشاف التلقائي لنماذج `Ollama` (`11434`) و`LM Studio` (`1234`)**، **وضع المراقبة `Watch Mode` والفحص المجدول**، **طبيب CI (`CI Medic`)** لتشخيص إخفاقات GitHub Actions، **مدير الاستثناءات البصري `.codepulseignore`**، زر **`؟ اشرح ببساطة`** بـ **4 لغات**، **النسخ الاحتياطي واستعادة SQLite المشفرة/المطهرة بدون مفاتيح**، شريط قوائم Electron كامل **`File / Edit / Scan / View / Window / Help`**، وعارض التقارير المحفوظة **`Ctrl+Shift+O`**.

### ما تم إنجازه في `v3.1.4`

يكمل إصدار **CodePulse `v3.1.4`** تدقيقاً شاملاً عنصراً بعنصر عبر **39 أداة وقدرة مفتوحة المصدر** ([مصفوفة الـ 39 قدرة](./docs/wiki/Benchmark-and-OSS-Stack.md) · [تقرير الاختبارات المعيارية](./docs/BENCHMARK_REPORT.md)):

1. **مؤشرات التعقيد البرمجي AST ومختبر `@ast-grep` الحي وآلة زمن الأسرار:**
   - حساب التعقيد الدوري والمعرفي (`Cyclomatic` & `Cognitive`) في **Main Audit** مع شارة `[High Complexity]` وأداة MCP الجديدة **`find_hotspots`**.
   - إضافة **مختبر قواعد `@ast-grep/napi` الحي** دون استهلاك توكنز و**ماسح تاريخ التعديلات للأسرار (`codepulse secrets --history`)** وفحوصات Docker لـ `CP-IAC-DOCKER-004` / `005`.
2. **تحسينات تفاعلية في الرسوم والمحرر وتطبيق سطح المكتب:**
   - مؤشرات التحذير داخل **Monaco Diff**، فقاعات قابلة للنقر + **تصدير PNG** + **تدقيق تراخيص SBOM (`CP-LIC-CONFLICT`)** في **ECharts**، فلاتر الأسهم والحلقات الحمراء في `@xyflow`، وضع ملء الشاشة والتكبير لـ **Mermaid**، سجل آخر 5 أوامر في `Ctrl+K`، منشن `@symbol`/`@cve`، وإضافة **سحب وإفلات المجلدات (`webUtils.getPathForFile`)** في Electron.
3. **بروتوكول MCP متكامل (`17` أداة + `3` Resources + `3` Prompts) وإغلاق خيوط GitHub تلقائياً:**
   - إضافة أداة `find_hotspots` وموارد `codepulse://repo/{id}/findings|pagerank|sbom` وقوالب أوامر جاهزة مع إغلاق خيوط المراجعة تلقائياً بعد نجاح التحقق.

### ما تم إنجازه في `v3.1.4`

1. **خط أنابيب مترابط حقيقي من 4 مراحل (دون أي اقتطاع صامت):**
   - **تجزئة ديناميكية حسب الميزانية:** لم يعد النظام يُسقط الملفات بعد الملف الثامن داخل الشرائح الدلالية؛ بل يرتّب جميع الملفات المؤهلة وفق أهمية `PageRank` داخل دفعات ديناميكية تصل إلى **`250,000+` توكن** عند ضبط `maxTokensPerJob` على `0`.
   - **المرحلة 3 — التركيب المعماري العابر للوحدات + السجل الزمني لـ Git:** يربط بين مراكز `PageRank` وجداول قواعد البيانات SQL/Prisma وملخصات الشرائح وتعديلات `git log --stat` لاكتشاف الثغرات المركبة عبر عدة ملفات والتراجعات الزمنية.
   - **المرحلة 4 — وكيل التحقق المستقل المزوّد بالأدوات (`Agent-2`):** يستخدم 5 أدوات قراءة فقط (`read_file_lines`, `find_callers`, `get_symbol_definition`, `inspect_db_schema`, `get_git_history`) حتى 3 جولات لتحقيق الأدلة الفعلية ودحض التنبيهات الكاذبة وختم النتائج المؤكدة بشارة **`✓ Verified by Agent-2`**.
2. **استوديو توثيق المشروع المطور (`Project Docs`):**
   - نقطة نهاية جديدة `GET /api/docs/:repoId` لتحميل ملفات `.codepulse/docs/*.md` المخزنة تلقائياً أو توليدها عند الحاجة، مع إضافة **`SEQUENCE_FLOW.md`** (`sequenceDiagram`) بجانب `ARCHITECTURE.md` و`API_CATALOG.md` و`DATABASE_ERD.md` و`RBAC_MATRIX.md`، وتمييز الزر النشط، وعرض Markdown الآمن (الجداول، العناوين، كتل الأكواد، العقد القابلة للنقر)، وتفعيل أزرار **`Copy Markdown`** و**`Download .md`** و**`Export Architecture PDF`** و**`Search in Docs`** و**`AI Explain Architecture`** (`POST /api/docs/explain`) وتصدير الرسوم بصيغ `SVG` و`PNG` و`.mmd`.
3. **ربط جميع القدرات الخلفية مباشرة داخل واجهة Cockpit:**
   - **القواعد والتوجيه (`Rules & Output Routing`):** محرر حي لملف `.codepulse.yml` وفاحص التبعيات الدائرية والطبقات، ومنفذ قواعد `@ast-grep/napi` مع زر **Apply 0-Token AST Auto-Fixes**، ومثبت الخطاف `pre-commit` بنقرة واحدة.
   - **التدقيق الرئيسي (`Main Audit`):** بطاقة وجدول تفاعلي لـ **PageRank Architectural Hubs & Repomix Token Priority**.
   - **اتجاهات الأمان (`Security Trends`):** زرا تصدير **`Export CycloneDX SBOM`** و**`Export SPDX SBOM`** جنباً إلى جنب مع رسوم **Apache ECharts**.
4. **فحص الروابط العامة بنقرة واحدة وسير عمل المساهم المسؤول:**
   - افحص أي مستودع أو طلب سحب عام على GitHub أو GitLab أو Bitbucket عبر زر **`+ Git URL`** أو الأمر `codepulse scan <url>`، وصغ مراجعة بشرية نظيفة **`Draft PR Feedback`** (تعليقات `COMMENT` فقط)، أو اضغط **`Contribute Fix via PR`** لإنشاء Fork ورفع الملفات المُصلحة الموثقة فقط وفتح PR رسمي.

---

## فهرس المحتويات

- [لماذا CodePulse؟](#لماذا-codepulse)
- [البداية السريعة في 30 ثانية ودليل أول فحص في 90 ثانية](#البداية-السريعة-في-30-ثانية-ودليل-أول-فحص-في-90-ثانية)
- [المعمارية العامة وخط الأنابيب ذو المراحل الأربع](#المعمارية-العامة-وخط-الأنابيب-ذو-المراحل-الأربع)
- [المقارنة التنافسية متعددة الأبعاد](#المقارنة-التنافسية-متعددة-الأبعاد)
- [أدلة التثبيت والنشر لجميع البيئات](#أدلة-التثبيت-والنشر-لجميع-البيئات)
- [جولة شاملة داخل تبويبات Cockpit](#جولة-شاملة-داخل-تبويبات-cockpit)
- [10 سمات بصرية ودعم عربي RTL كامل](#10-سمات-بصرية-ودعم-عربي-rtl-كامل)
- [أوضاع الفحص التسعة + استوديو التوثيق](#أوضاع-الفحص-التسعة--استوديو-التوثيق)
- [36 محلل Tree-sitter WASM وكتالوج الكواشف الحتمية](#36-محلل-tree-sitter-wasm-وكتالوج-الكواشف-الحتمية)
- [المرجع الكامل: CLI وأدوات MCP الـ 17 وحزمة SDK](#المرجع-الكامل-cli-وأدوات-mcp-الـ-17-وحزمة-sdk)
- [مرجع واجهة REST، اختصارات لوحة المفاتيح والإعدادات](#مرجع-واجهة-rest-اختصارات-لوحة-المفاتيح-والإعدادات)
- [جدار الخصوصية صفر-تسريب والقياس الاختياري](#جدار-الخصوصية-صفر-تسريب-والقياس-الاختياري)
- [الاختبارات المعيارية (Benchmarks) وضمان الجودة E2E](#الاختبارات-المعيارية-benchmarks-وضمان-الجودة-e2e)
- [الأسئلة الشائعة (FAQ) وحل المشكلات](#الأسئلة-الشائعة-faq-وحل-المشكلات)
- [المساهمة، الإسناد والترخيص المزدوج والحوكمة](#المساهمة-الإسناد-والترخيص-المزدوج-والحوكمة)

---

## لماذا CodePulse؟

تضطر فرق الهندسة عادةً للمفاضلة بين **أدوات Regex الصاخبة** (كثيرة الإيجابيات الكاذبة وعاجزة عن تتبع تدفق البيانات بين الملفات) أو **روبوتات SaaS السحابية** (التي ترفع الشيفرة المصدرية والأسرار لخوادم خارجية وتفرض اشتراكات لكل مطور).

يلغي **CodePulse** هذه المقايضة بتشغيل محرك هجين يجمع بين **التحليل الشجري الحتمي AST** و**التحقق متعدد الوكلاء** محلياً على جهازك أو داخل شبكتك الخاصة:

- **دون أي حساب سحابي إلزامي:** فهرسة Tree-sitter WASM، حساب `PageRank`، SAST، اكتشاف الأسرار، تحليل Knip للكود الميت، قواعد IaC، توليد SBOM بصيغتي CycloneDX وSPDX، قاعدة بيانات SQLite والإصلاح التلقائي داخل Worktree معزول — كلها تعمل **محلياً 100% دون أي روابط CDN خارجية**.
- **مفتاحك الخاص (BYOK) أو عمل معزول بالكامل (`Ollama` / وضع `Fast`):** يدعم Gemini وOpenAI وAnthropic وOpenRouter وبوابات OpenAI المتوافقة وOllama المحلي (`127.0.0.1`)، مع تشفير المفاتيح عبر `safeStorage` من نظام التشغيل أو `.env` بصلاحية `0600`.
- **الحماية من الهلوسة البرمجية:** يمر كل تنبيه ذكي عبر مدقق الإحداثيات الحتمي ثم **المرحلة 4 للتحقق بأدوات الكود عبر Agent-2**.
- **جسر MCP ذو الحلقة المغلقة (`17` أداة):** يتكامل بنقرة واحدة مع Antigravity وClaude Code وCursor وOpenAI Codex CLI وWindsurf وOpenCode وGemini CLI وGitHub Copilot CLI وZed Editor.

---

## البداية السريعة في 30 ثانية ودليل أول فحص في 90 ثانية

### الخيار أ: التشغيل الفوري عبر CLI (`npx`)
</div>

```bash
# 1. اكتشاف التقنيات تلقائياً، وإنشاء .codepulse.yml وسير عمل SARIF وخطاف pre-commit
npx -y @codepulse-oss/cli@3 init

# 2. فحص التعديلات المحلية أو أي مستودع / طلب سحب عام (صفر توكن في وضع fast)
npx -y @codepulse-oss/cli@3 scan https://github.com/owner/repo --mode fast
npx -y @codepulse-oss/cli@3 review --local --mode debate --estimate
npx -y @codepulse-oss/cli@3 review --local --mode comprehensive --format sarif --out codepulse.sarif

# 3. إطلاق واجهة Cockpit Web على http://127.0.0.1:4310
npx -y @codepulse-oss/cli@3 ui
```

<div dir="rtl">

### الخيار ب: جولة أول تدقيق احترافي خطوة بخطوة (90 ثانية)

1. **تهيئة الحوكمة ودرع ما قبل الإيداع (`15 ثانية`):** نفّذ `npx -y @codepulse-oss/cli@3 init` داخل مستودعك لتوليد `.codepulse.yml` وملف `.codepulse/baseline.json` الموقع رقمياً وخطاف `.git/hooks/pre-commit`.
2. **معاينة الميزانية والنطاق قبل التنفيذ (`15 ثانية`):** نفّذ `npx -y @codepulse-oss/cli@3 review --local --mode comprehensive --estimate` لمعرفة عدد الملفات ونسبة التوفير وعدد التوكنات والتكلفة التقريبية (`$0.00` في `fast` و`ollama`).
3. **تشغيل التدقيق ذي المراحل الأربع (`30 ثانية`):** افتح الواجهة واختر **`comprehensive`** أو **`ultrareview`**، وتابع التقدم اللحظي عبر SSE ثم افحص النتائج الموسومة بـ **`✓ Verified by Agent-2`**.
4. **فحص الفروقات وتطبيق الإصلاح وإعادة التحقق (`30 ثانية`):** افتح **Split Diff Viewer (`@pierre/diffs` + `Monaco Diff`)** و**Blast Radius Graph** و**Project Docs** (`ARCHITECTURE.md` / `SEQUENCE_FLOW.md`)، ثم طبق التصحيح واطلب **AI Revalidate** للترقية إلى `verified_fixed`.

---

## المعمارية العامة وخط الأنابيب ذو المراحل الأربع

</div>

```mermaid
flowchart LR
  subgraph Entry["واجهات المطور وبيئات CI"]
    UI["واجهة Cockpit المعيارية (@pierre/diffs · ECharts · Monaco · + Git URL)"]
    IDE["إضافة VS Code & Cursor + روابط codepulse://"]
    CLI["npx @codepulse-oss/cli@3 (17 أمراً فرعياً)"]
    MCP["جسر MCP (17 أداة · Stdio & Streamable /mcp)"]
  end

  subgraph Firewall["جدار الخصوصية وموجه الميزانية"]
    PF["تعمية 155+ نمطاً للأسرار · إنتروبيا شانون · ميزانية 250k+ · تبديل تلقائي 429"]
  end

  subgraph Core["محرك @codepulse-oss/core ذو المراحل الأربع"]
    S1["المرحلة 1: 36 Tree-sitter WASM + .scm + @ast-grep/napi + oxlint + PageRank + OSV + IaC"]
    S2["المرحلة 2: دفعات ديناميكية محكومة بالميزانية (بلا اقتطاع) + شرائح دلالية"]
    S3["المرحلة 3: تركيب شمولي عبر الوحدات (PageRank + SQL + git log --stat)"]
    S4["المرحلة 4: محقق مستقل Agent-2 (أدوات AST/Git للقراءة فقط)"]
  end

  subgraph Governance["الحوكمة والتخزين والمعالجة"]
    DB["SQLite + Pulse Score + .codepulse/baseline.json"]
    OUT["SARIF v2.1.0 + Check Runs + CycloneDX/SPDX SBOM + Project Docs"]
    FIX["تصحيح معزول SEARCH/REPLACE + استعادة اللقطات + AI Revalidate"]
  end

  UI --> Firewall
  IDE --> Firewall
  CLI --> Firewall
  MCP --> Firewall
  Firewall --> S1
  S1 --> S2
  S2 --> S3
  S3 --> S4
  S4 --> DB
  S4 --> OUT
  S4 --> FIX
```

```mermaid
sequenceDiagram
  autonumber
  participant U as Developer / CI
  participant S1 as Stage 1 Deterministic Core
  participant PF as Privacy Firewall
  participant S2 as Stage 2 Slice Auditors
  participant S3 as Stage 3 Global Synthesizer
  participant S4 as Stage 4 Agent-2 Verifier

  U->>S1: Start Scan (comprehensive / main_full / ultrareview)
  S1->>S1: Index 36 WASM AST + Weighted PageRank + SAST/oxlint/ast-grep/OSV/IaC
  S1->>PF: Partition ALL slice files into dynamic token sub-batches
  PF-->>S2: Redacted code chunks (Secrets/JWT/PEM/RFC1918 masked)
  S2-->>S3: Candidate findings + Slice digests
  S3->>PF: Condense PageRank hubs + SQL tables + git log --stat churn
  PF-->>S3: Redacted global cross-module graph prompt
  S3-->>S4: Multi-hop & temporal candidates + deterministic candidates
  loop Up to 3 Read-Only Verification Turns
    S4->>S1: read_file_lines / find_callers / get_symbol_definition / inspect_db_schema / get_git_history
    S1-->>S4: Exact ground-truth repository slices
  end
  S4-->>U: Final Report (Refuted false positives removed + "✓ Verified by Agent-2")
```

<div dir="rtl">

---

## المقارنة التنافسية متعددة الأبعاد

### 1. الخصوصية والتكلفة ونموذج التشغيل

| الميزة | **CodePulse `v3.1.4`** | CodeRabbit | Graphite Diamond | SonarQube | Semgrep |
| --- | :---: | :---: | :---: | :---: | :---: |
| **تشغيل محلي 100% بلا حساب SaaS إلزامي** | **نعم (MIT/AGPL)** | لا (سحابي) | لا (سحابي) | خادم / سحابي | CLI / سحابي |
| **جدار الخصوصية المحلي (`155+` قاعدة + إنتروبيا)** | **نعم (مفعّل تلقائياً)** | لا | لا | بلا ذكاء | خطة Pro |
| **تشفير المفاتيح بالنظام (`safeStorage` DPAPI/Keychain)** | **نعم** | OAuth سحابي | OAuth سحابي | رموز نصية | سحابي |
| **حزمة سطح مكتب أوفلاين (صفر طلبات CDN)** | **نعم** | لا | لا | لا | لا |
| **دعم BYOK متعدد المزودين + Ollama معزول** | **نعم (الجميع)** | مُدار فقط | مُدار فقط | مُدار | مُدار |
| **مقدّر التكلفة والتوكنز قبل التشغيل (`--estimate`)** | **نعم** | لا | لا | لا | لا |

### 2. التحليل البنيوي AST والاستنتاج العابر للملفات والتحقق

| الميزة | **CodePulse `v3.1.4`** | CodeRabbit | SonarQube | Semgrep | Qodo / PR-Agent |
| --- | :---: | :---: | :---: | :---: | :---: |
| **36 محلل Tree-sitter `.wasm` + قواعد `.scm`** | **نعم** | جزئي | مملوك | 30+ لغة | جزئي |
| **خريطة `PageRank` وضغط Repomix الذكي** | **نعم** | فهرس بياني | لا | لا | Diff بسيط |
| **إعادة الكتابة البنيوية 0-توكن `@ast-grep/napi`** | **نعم** | لا | إصلاح سريع | Autofix | لا |
| **محرك `oxlint` بلغة Rust واحترام تنسيق المشروع** | **نعم** | لا | لا | لا | لا |
| **مسار 4 مراحل + محقق Agent-2 بالأدوات الفعلية** | **نعم (`✓ Verified`)** | مرحلة/2 | حتمي | حتمي | مرحلة واحدة |
| **كود Knip الميت + الدورات الدائرية + قواعد الطبقات** | **نعم** | لا | جزئي | لا | لا |
| **تتبع مسارات الاستغلال وكشف هلوسة الذكاء (AI Slop)** | **نعم** | جزئي | Taint (EE) | Pro Proving | لا |

### 3. سلسلة التوريد وIaC والفحص الحي والتوثيق التفاعلي

| الميزة | **CodePulse `v3.1.4`** | Snyk | Trivy / Checkov | GitHub Copilot Review | SonarQube |
| --- | :---: | :---: | :---: | :---: | :---: |
| **توليد SBOM بصيغتي CycloneDX v1.5 وSPDX** | **نعم (UI + CLI + MCP)** | نعم | نعم | لا | Enterprise |
| **فحص ثغرات الاعتماديات OSV (npm, pip, Cargo, Go)** | **نعم (0-token)** | محدود | نعم | Dependabot | جزئي |
| **فحص IaC السحابي: Docker/K8s/Terraform/Actions** | **نعم** | Snyk IaC | نعم | لا | جزئي |
| **تدقيق Playwright الحي للوصولية WCAG وSEO/GEO** | **نعم** | لا | لا | لا | لا |
| **توثيق حي (`ARCHITECTURE`, `SEQUENCE_FLOW`, `ERD`, `API`, `RBAC`)** | **نعم (SVG/PNG/PDF)** | لا | لا | لا | لا |
| **دعم GitHub + GitLab + Bitbucket + الروابط العامة + Fork PR** | **نعم** | مزامنة | CI فقط | GitHub فقط | Enterprise |
| **17 أداة MCP لـ 9 محررات ذكية + إضافة VS Code** | **نعم (`17` أداة)** | Snyk MCP | محدود | Copilot Chat | IDE Lint |

---

## أدلة التثبيت والنشر لجميع البيئات

### نظام ويندوز Windows (`NSIS` Checkbox · Portable · Scoop · WinGet)

حمّل الحزم الرسمية مباشرة من [**إصدارات GitHub (`v3.1.4`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v3.1.4):
- `CodePulse-Setup-3.1.4-x64.exe` — مزود بصفحة `nsDialogs` مدمجة أثناء إلغاء التثبيت (خيار حذف بيانات `%APPDATA%\CodePulse` و`%USERPROFILE%\.codepulse` **غير محدد افتراضياً** لحماية بياناتك)، أيقونة Tray، تحديث تلقائي، وروابط `codepulse://`.
- `CodePulse-Portable-3.1.4-x64.exe` — نسخة محمولة فورية بلا تثبيت.

</div>

```powershell
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
npx -y @codepulse-oss/cli@3 ui
```

<div dir="rtl">

### نظام ماك macOS (`arm64` و`x64` DMG وHomebrew وGatekeeper)

- أجهزة Apple Silicon (`M1`–`M4`): `CodePulse-3.1.4-arm64.dmg` و`.zip`
- أجهزة Intel (`x64`): `CodePulse-3.1.4-x64.dmg` و`.zip`

</div>

```bash
brew install --cask ./codepulse.rb --no-quarantine
```

<div dir="rtl">

> [!TIP]
> **ملاحظة Gatekeeper على macOS:** نظراً لكون البناء مجتمعياً ومفتوح المصدر دون شهادة توقيع Apple مدفوعة، اضغط **بزر الفأرة الأيمن على `CodePulse.app` → فتح (Open)**، أو نفّذ مرة واحدة في الطرفية: `xattr -cr /Applications/CodePulse.app`.

### نظام لينكس Linux (`AppImage`, `.deb`, `.rpm`, `.tar.gz`)

- **Debian / Ubuntu / Mint / Pop!_OS:** `sudo apt install ./CodePulse-3.1.4-amd64.deb`
- **Fedora / RHEL / AlmaLinux / openSUSE:** `sudo dnf install ./CodePulse-3.1.4-x86_64.rpm`
- **ملف AppImage الشامل:** `chmod +x CodePulse-3.1.4-x86_64.AppImage && ./CodePulse-3.1.4-x86_64.AppImage`
- **الأرشيف المحمول:** `CodePulse-3.1.4-x64.tar.gz`

### سطر الأوامر CLI / `npx` وDocker وإضافة VS Code

ينشر المشروع **6 حزم npm تحت النطاق `@codepulse-oss/*`** (`cli`, `core`, `github`, `mcp`, `mcp-client-sdk` برخصة `MIT`, `web`) بالإضافة إلى صورة Docker رسمية مع نقطة `/mcp`، وإضافة المحرر داخل [`extensions/vscode-codepulse`](./extensions/vscode-codepulse).

</div>

```bash
npx -y @codepulse-oss/cli@3 doctor
docker compose up -d
docker pull ghcr.io/ymorningstar/codepulse:3.1.4
```

<div dir="rtl">

---

## جولة شاملة داخل تبويبات Cockpit

<details>
<summary><strong>اضغط لعرض الدليل التفصيلي لجميع تبويبات Cockpit الثمانية</strong></summary>

1. **`Findings & Diff`:** قائمة افتراضية فائقة السرعة (`@tanstack/virtual-core`) بـ 60 إطاراً/ثانية، شارات **`✓ Verified by Agent-2`** و**`Contested (Agent-2)`**، تأريخ Git لكل ثغرة، مسار الوصول، **Blast Radius**، شريط مقاييس المراحل الأربع، عارض الفروقات **`@pierre/diffs` + `Shiki` + `Monaco Diff`**، جولة **30s Walkthrough**، وأدوات المساهمين (**`+ Git URL`**، **`Draft PR Feedback`**، **`Contribute Fix via PR`**) مع **AI Revalidate**.
2. **`Blast Radius Graph` (`@xyflow/system`):** رسم بياني تفاعلي لتدفق النداءات ومحاكاة التأثير **What-If** وقائمة الاختبارات المتأثرة.
3. **`Main Audit`:** مقياس **Project Pulse Score (`0–100`)**، الشرائح الدلالية المخزنة، وجدول **PageRank Architectural Hubs & Repomix Token Priority** التفاعلي.
4. **`Security Trends` (`Apache ECharts`):** مخططات سرعة المعالجة 30/90 يوماً، خرائط النقاط الساخنة، إدارة التجاوزات الموقعة `.codepulse/baseline.json`، وأزرار **`Export CycloneDX SBOM`** و**`Export SPDX SBOM`**.
5. **`Project Docs` (الاستوديو):** تحميل تلقائي من `.codepulse/docs/*.md` للأقسام الخمسة (**ARCHITECTURE** · **SEQUENCE FLOW** · **API CATALOG** · **DATABASE ERD** · **RBAC MATRIX**)، عرض Markdown منسق وآمن، بحث مع تمييز نصي، نسخ، تنزيل، **تصدير PDF**، **AI Explain Architecture**، وتصدير رسوم Mermaid بصيغ `SVG` و`PNG` و`.mmd`.
6. **`Rules & Output Routing`:** محرر حي لـ `.codepulse.yml`، فحص الدورات الدائرية والطبقات، فحص وإصلاح `@ast-grep/napi` بصفر توكن، مثبت خطاف `pre-commit` بنقرة واحدة، وإدارة ذاكرة الفريق.
7. **`Agent Bridge (/mcp)`:** اكتشاف وتوصيل فوري لـ **9** أدوات برمجة بالذكاء الاصطناعي عبر `Stdio` أو `/mcp` HTTP.
8. **لوحة الأوامر (`Ctrl+K`)، الدردشة بوسوم `@`، ووحدة التنفيذ الحية (`@xterm/xterm`).**

</details>

---

## 10 سمات بصرية ودعم عربي RTL كامل

</div>

<div align="center">
<img src="./docs/screenshots/themes-showcase.svg" width="90%" alt="معرض السمات العشر في CodePulse" />
</div>

<div dir="rtl">

تدعم الواجهة العربية التبديل الفوري إلى الاتجاه الأصيل **`dir="rtl"`** مع خط **`Cairo`** المدمج محلياً دون أي خطوط سحابية:

| المعرّف | الاسم | الألوان | النمط |
| --- | --- | --- | --- |
| `obsidian` | **Obsidian** *(افتراضي)* | `#0b0d11` · `#11141a` · `#5e6ad2` | داكن |
| `slate` | **Slate** | `#10151e` · `#161d29` · `#3b82f6` | داكن |
| `nord` | **Nord Arctic** | `#2e3440` · `#3b4252` · `#88c0d0` | داكن |
| `tokyo` | **Tokyo Night** | `#1a1b26` · `#1f2335` · `#7aa2f7` | داكن |
| `emerald` | **Emerald** | `#07130f` · `#0b1c16` · `#10b981` | داكن |
| `rose` | **Rosé Pine** | `#191724` · `#1f1d2e` · `#ebbcba` | داكن |
| `dracula` | **Dracula** | `#1e1f29` · `#282a36` · `#bd93f9` | داكن |
| `amber` | **Solar Amber** | `#16110b` · `#1f1810` · `#f59e0b` | داكن |
| `light` | **Clean Light** | `#f8f9fb` · `#ffffff` · `#4f46e5` | فاتح |
| `paper` | **Warm Paper** | `#f7f4ec` · `#fffdf8` · `#b45309` | فاتح |

---

## أوضاع الفحص التسعة + استوديو التوثيق

| الوضع | الغرض | استهلاك التوكن | المراحل المنفذة |
| --- | --- | :---: | --- |
| **`comprehensive`** *(الرائد)* | التدقيق الشامل العميق | متكيف (`250k+`) | المرحلة 1 (AST/SAST/IaC/OSV/Compliance) -> المرحلة 2 (دفعات ديناميكية) -> المرحلة 3 (تركيب شمولي + Git) -> المرحلة 4 (محقق Agent-2) |
| **`ultrareview`** *(وكيلي)* | تدقيق ذاتي متعدد الجولات | متوسط–عالي | حتى 5 جولات بأدوات قراءة فقط + تحقق Agent-2 |
| **`debate`** *(افتراضي لـ PR)* | دقة عالية ضد التنبيهات الكاذبة | متوسط | Blast Radius + مناظرة الباحث والمشكك + مدقق التموضع |
| **`adversarial`** | فحص الاستغلال والسباقات والمالية | متوسط–عالي | اختبارات TOCTOU، فشل الأمان المفتوح، دقة الفاصلة العائمة |
| **`security`** | صيد OWASP ASVS والأسرار وCVEs | منخفض–متوسط | قواعد `.scm` + `155+` سر + Semgrep/Gitleaks/Trivy + OSV + Radar |
| **`seo-geo`** | تحسين محركات البحث والذكاء التوليدي | 0–منخفض | `CP-SEO-*` و`CP-GEO-*` و`llms.txt` وJSON-LD وPlaywright `--live-url` |
| **`deep`** | تدقيق المعمارية والعقود بين الوحدات | عالي | تمريرات AST متعددة + Cross-Layer Radar + OSV |
| **`main_full`** | فحص الفرع الرئيسي بالكامل | قابل للتوسع | شرائح `(AI-audited)` + دفعات ديناميكية + المرحلة 3 + المرحلة 4 + Pulse |
| **`fast`** | بوابة فورية قبل الإيداع وفي CI | **0** | Tree-sitter + `.scm` + `@ast-grep/napi` + SAST + `155+` سر + Baseline |
| **`docs`** *(الاستوديو)* | توثيق معماري حي بمخططات Mermaid | منخفض | `ARCHITECTURE.md` و`SEQUENCE_FLOW.md` و`API_CATALOG.md` و`DATABASE_ERD.md` و`RBAC_MATRIX.md` |

---

## 36 محلل Tree-sitter WASM وكتالوج الكواشف الحتمية

<details>
<summary><strong>جدول اللغات الـ 36 المدمجة محلياً في صيغة `.wasm` والامتدادات المرتبطة بها</strong></summary>

| اللغة | ملف `.wasm` | الامدادات المدعومة |
| --- | --- | --- |
| Bash / Shell | `tree-sitter-bash.wasm` | `.sh`, `.bash`, `.zsh` |
| C | `tree-sitter-c.wasm` | `.c`, `.h` |
| C# | `tree-sitter-c_sharp.wasm` | `.cs` |
| C++ | `tree-sitter-cpp.wasm` | `.cpp`, `.cc`, `.cxx`, `.hpp`, `.hh`, `.hxx` |
| CSS | `tree-sitter-css.wasm` | `.css`, `.scss` |
| Dart / Flutter | `tree-sitter-dart.wasm` | `.dart` |
| Emacs Lisp | `tree-sitter-elisp.wasm` | `.el` |
| Elixir | `tree-sitter-elixir.wasm` | `.ex`, `.exs` |
| Elm | `tree-sitter-elm.wasm` | `.elm` |
| قوالب EJS/ERB | `tree-sitter-embedded_template.wasm` | `.ejs`, `.erb` |
| Go | `tree-sitter-go.wasm` | `.go` |
| HTML | `tree-sitter-html.wasm` | `.html`, `.htm` |
| Java | `tree-sitter-java.wasm` | `.java` |
| JavaScript | `tree-sitter-javascript.wasm` | `.js`, `.jsx`, `.mjs`, `.cjs` |
| JSON | `tree-sitter-json.wasm` | `.json`, `.jsonc` |
| Kotlin | `tree-sitter-kotlin.wasm` | `.kt`, `.kts` |
| Lua | `tree-sitter-lua.wasm` | `.lua` |
| Objective-C | `tree-sitter-objc.wasm` | `.m`, `.mm` |
| OCaml | `tree-sitter-ocaml.wasm` | `.ml`, `.mli` |
| PHP | `tree-sitter-php.wasm` | `.php` |
| Python | `tree-sitter-python.wasm` | `.py`, `.pyw` |
| CodeQL | `tree-sitter-ql.wasm` | `.ql`, `.qll` |
| ReScript | `tree-sitter-rescript.wasm` | `.res`, `.resi` |
| Ruby | `tree-sitter-ruby.wasm` | `.rb`, `.rake` |
| Rust | `tree-sitter-rust.wasm` | `.rs` |
| Scala | `tree-sitter-scala.wasm` | `.scala`, `.sc` |
| Solidity | `tree-sitter-solidity.wasm` | `.sol` |
| Swift | `tree-sitter-swift.wasm` | `.swift` |
| SystemRDL | `tree-sitter-systemrdl.wasm` | `.rdl` |
| TLA+ | `tree-sitter-tlaplus.wasm` | `.tla` |
| TOML | `tree-sitter-toml.wasm` | `.toml` |
| TSX | `tree-sitter-tsx.wasm` | `.tsx` |
| TypeScript | `tree-sitter-typescript.wasm` | `.ts`, `.mts`, `.cts` |
| Vue SFC | `tree-sitter-vue.wasm` | `.vue` |
| YAML | `tree-sitter-yaml.wasm` | `.yml`, `.yaml` |
| Zig | `tree-sitter-zig.wasm` | `.zig` |

</details>

<details>
<summary><strong>كتالوج قواعد الكشف الحتمية (`CP-*`, `OSV-*`, وحزم الامتثال السعودية والدولية)</strong></summary>

| بادئة القاعدة | المحرك | الخطورة | نطاق الاكتشاف |
| --- | --- | :---: | --- |
| `CP-SEC-SECRET-*` | سجل 155+ | حرجة | مفاتيح AWS/GCP/GitHub/OpenAI/Stripe وروابط قواعد البيانات ومفاتيح PEM + إنتروبيا شانون. |
| `CP-SQL-*` / `CP-AST-SQLI-*` | `.scm` + SAST | حرجة | حقن SQL النصي وحقن فلاتر PostgREST `.or()`. |
| `CP-XSS-*` / `CP-CMD-*` | `.scm` + SAST | عالية–حرجة | `.innerHTML`، `dangerouslySetInnerHTML`، `eval()` وتنفيذ الأوامر غير المعقمة. |
| `CP-AUTH-*` / `CP-FIN-*` / `CP-CONC-*` | SAST / Radar | عالية–حرجة | `jwt.decode()` دون تحقق، ثغرات التقريب المالي العائم وحالات السباق TOCTOU. |
| `CP-SG-*` / `CP-OX-*` / `CP-KNIP-*` | `ast-grep` + `oxlint` + Knip | متوسطة–عالية | بحث وإصلاح AST بصفر توكن، فحص Rust فائق السرعة وكشف التصدير والاعتماديات الميتة. |
| `CP-ARCH-*` / `CP-IAC-*` / `OSV-*` | الدورات + IaC + OSV | متوسطة–حرجة | الدورات الدائرية، خرق حدود `.codepulse.yml`، حاويات Docker/K8s/Terraform/GHA وCVEs. |
| `CP-DRIFT-*` / `CP-SLOP-*` | Radar + Slop | متوسطة–عالية | تعارض SQL/TS (`PII`/`PCI`/`PHI`) واستيرادات الذكاء الوهمية والطرق غير المحمية. |
| `CP-COMP-*` | Compliance Packs | متوسطة–عالية | التوافق التلقائي مع **OWASP ASVS** و**PCI-DSS** و**HIPAA** و**الضوابط الأساسية للأمن السيبراني (Saudi NCA ECC) وGDPR**. |
| `CP-A11Y-*` / `CP-SEO-*` / `CP-GEO-*` | Playwright + Static | منخفضة–عالية | فحص WCAG 2.1 AA الحي في Chromium وملفات `llms.txt` و`robots.txt` وJSON-LD. |

</details>

---

## المرجع الكامل: CLI وأدوات MCP الـ 17 وحزمة SDK

### 1. أوامر سطر الأوامر (`@codepulse-oss/cli`)

| الأمر | مثال التشغيل | الوصف |
| --- | --- | --- |
| `init` | `codepulse init [--no-hooks] [--no-workflow]` | تهيئة `.codepulse.yml` وbaseline وworkflow SARIF وخطاف `pre-commit`. |
| `scan` | `codepulse scan <url-or-path> --mode <mode>` | فحص مجلد محلي أو رابط مستودع/PR عام على GitHub أو GitLab أو Bitbucket. |
| `review` | `codepulse review --local --mode debate [--estimate]` | مراجعة التغييرات المحلية أو الفروقات مع حساب الميزانية قبل التنفيذ. |
| `ui` | `codepulse ui [--port 4310]` | تشغيل واجهة Cockpit والمنفذ المحلي. |
| `sbom` | `codepulse sbom [--format cyclonedx\|spdx] [--out sbom.json]` | تصدير قائمة المكونات البرمجية SBOM حتمياً من ملفات القفل. |
| `seo-geo` | `codepulse seo-geo [--live-url http://localhost:3000]` | فحص التطبيق الحي عبر Chromium للتأكد من WCAG 2.1 AA وSEO/GEO. |
| `hook` | `codepulse hook install \| uninstall \| run --staged` | إدارة وتشغيل حارس ما قبل الإيداع فائق السرعة بصفر توكن. |
| `baseline` | `codepulse baseline suppress --finding <id> --reason "..."` | توثيق استثناءات الفريق بتوقيع SHA-256 في `.codepulse/baseline.json`. |
| `docs` | `codepulse docs [--out .codepulse/docs]` | توليد ملفات التوثيق الخمسة بما فيها `SEQUENCE_FLOW.md`. |
| `fix` | `codepulse fix --scan <jobId> [--finding <id>]` | تطبيق تصحيحات `SEARCH/REPLACE` داخل Worktree معزول. |
| `revalidate` | `codepulse revalidate --scan <jobId>` | التحقق المستقل من زوال الثغرة والترقية إلى `verified_fixed`. |
| `stop-gate` | `codepulse stop-gate [--scan <jobId>]` | بوابة إيقاف لخطوط CI عند وجود مشاكل حرجة أو عالية مفتوحة. |
| `mcp` | `codepulse mcp [--stdio] [--port 4310]` | تشغيل خادم MCP بأدواته الـ 17 عبر stdio أو HTTP `/mcp`. |
| `install` / `uninstall` | `codepulse install [--platform cursor]` | ربط **9** بيئات برمجة ذكية بنقرة واحدة (Antigravity، Claude Code، Cursor، Codex، إلخ). |
| `github-app` | `codepulse github-app` | معالج إعداد تطبيق GitHub App Manifest بنقرة واحدة. |
| `doctor` | `codepulse doctor` | فحص بيئة Node `>=22` وgit و36 ملف `.wasm` وحالة الخزنة. |

### 2. أدوات MCP الـ 17 وحزمة `@codepulse-oss/mcp-client-sdk` (`MIT`)

- **الأدوات الـ 17:** `start_scan`, `wait_for_scan`, `get_scan_result`, `revalidate_findings`, `scan_main_branch`, `generate_docs`, `get_blast_radius`, `run_sast`, `propose_autofix`, `export_markdown`, `generate_unit_tests`, `find_circular_deps`, `detect_layer_violations`, `get_symbol_call_hierarchy`, `generate_sbom`, `get_repo_pagerank_map`, `find_hotspots` (+ 3 Resources & 3 Prompts).

</div>

```json
{
  "mcpServers": {
    "codepulse": {
      "command": "npx",
      "args": ["-y", "@codepulse-oss/cli@3", "mcp", "--stdio"]
    }
  }
}
```

```ts
import { CodePulseMcpClient } from '@codepulse-oss/mcp-client-sdk';

const client = new CodePulseMcpClient({ baseUrl: 'http://127.0.0.1:4310', authToken: process.env.CODEPULSE_AUTH_TOKEN });
const { jobId } = await client.startScan({ target: 'local_uncommitted', mode: 'debate' });
const summary = await client.waitForScan(jobId);
```

<div dir="rtl">

---

## مرجع واجهة REST، اختصارات لوحة المفاتيح والإعدادات

<details>
<summary><strong>عرض 22 نقطة نهاية REST المحلية، 5 أدوات Agent-2، وجداول قاعدة البيانات SQLite</strong></summary>

| الطريقة | المسار | الوظيفة |
| --- | --- | --- |
| `GET` | `/api/health` | فحص الحالة والإصدار (`3.1.4`) وقاعدة البيانات. |
| `GET` / `POST` / `DELETE` | `/api/repos`, `/api/repos/:repoId` | ربط وإدارة وحذف المستودعات المحلية. |
| `POST` | `/api/repos/import-url` | فحص الرابط العام واستنساخه بأمان (`--depth 50`) مع منع SSRF. |
| `GET` / `PUT` | `/api/repos/:repoId/codepulse-yml` | قراءة وحفظ قواعد الطبقات `.codepulse.yml`. |
| `POST` | `/api/repos/:repoId/ast-rules/run` | تشغيل `@ast-grep/napi` وتطبيق الإصلاحات التلقائية (`applyFixes`). |
| `GET` / `POST` / `DELETE` | `/api/repos/:repoId/hooks` | فحص وتثبيت وإزالة خطاف `.git/hooks/pre-commit`. |
| `POST` | `/api/estimate` | حساب الميزانية والتوكنز والتكلفة قبل الإرسال. |
| `GET` / `POST` / `DELETE` | `/api/jobs`, `/api/jobs/:id`, `/api/jobs/history` | إدارة مهام الفحص وتنظيف السجل. |
| `GET` | `/api/jobs/:id/stream` | بث لحظي **SSE** للمراحل الأربع. |
| `GET` | `/api/jobs/:id/sarif` | تنزيل تقرير **SARIF v2.1.0**. |
| `GET` / `POST` | `/api/docs/:repoId`, `/api/docs/generate`, `/api/docs/explain` | استوديو التوثيق الحي وشرح المعمارية بالذكاء أو التحليل الحتمي. |
| `GET` | `/api/graph/:repoId`, `.../pagerank`, `.../architecture`, `.../hierarchy` | خريطة **PageRank**، الدورات الدائرية، وحدود الطبقات. |
| `GET` | `/api/sbom/:repoId?format=cyclonedx\|spdx` | توليد **CycloneDX v1.5** أو **SPDX**. |
| `GET` | `/api/trends/:repoId?days=30\|90` | مؤشر Pulse Score وسرعة الإغلاق والنقاط الساخنة. |
| `POST` | `/api/autofix/*`, `/api/revalidate` | تطبيق التصحيحات، اللقطات الاحتياطية وإعادة التحقق. |
| `POST` | `/api/pr-feedback/*`, `/api/contribute/pr` | صياغة مراجعة PR بشرية وإنشاء Fork PR للمساهمات المفتوحة. |
| `GET` / `PUT` / `POST` | `/api/settings`, `/api/settings/secrets` | حفظ السمات، اللغة العربية، `maxTokensPerJob`، والأسرار في الخزنة. |
| `POST` | `/mcp` | نقطة اتصال **Streamable HTTP MCP**. |

- **اختصارات لوحة المفاتيح:** `Ctrl+K` (لوحة الأوامر)، `Ctrl+,` (الإعدادات)، `/` (البحث)، `j`/`k` (التنقل)، `Enter`/`d` (**Split Diff Viewer**)، `f` (الإصلاح)، `t` (توليد الاختبارات)، `w` (الإعفاء الموقّع).
- **الإعدادات المتقدمة (`maxTokensPerJob` والتبديل التلقائي `429`):** اترك قيمة الحد الأقصى للتوكنز على `0` للتوسع التلقائي (`250k+`) وأضف مزوداً احتياطياً لتفادي أخطاء الضغط في الجلسات الكبيرة.

</details>

---

## جدار الخصوصية صفر-تسريب والقياس الاختياري

1. **جدار الخصوصية المحلي (`PrivacyFirewall` · مفعّل افتراضياً):** يستبدل أكثر من `155` نمطاً من الأسرار ورموز JWT ومفاتيح PEM وروابط قواعد البيانات وعناوين IP الخاصة برموز مؤقتة (`<<CP_SECRET_N>>`) قبل مغادرة localhost.
2. **خزنة النظام المشفرة:** يستخدم Electron `safeStorage` (DPAPI / Keychain / libsecret) أو `.env` بصلاحية `0600` بعيداً عن SQLite و`.git/config`.
3. **القياس المجهول الاختياري (معطّل افتراضياً):** لا يُفعّل إلا بموافقة صريحة، ولا يرسل أي كود مصدري أو مسارات ملفات أو أسماء مستودعات أبداً. راجع [`PRIVACY.md`](./PRIVACY.md) و[`TERMS.md`](./TERMS.md).

---

## الاختبارات المعيارية (Benchmarks) وضمان الجودة E2E

| حزمة الاختبار / الوضع | الحالات | الدقة (Precision) | الاستدعاء (Recall) | مقياس F1 | الكفاءة والملاحظات | المصدر |
| --- | :---: | :---: | :---: | :---: | --- | --- |
| **ثغرات CVE العامة وOWASP Juice Shop (`Fast`)** | `28` (`22` ثغرة + `6` ضوابط) | **100.0%** (`FP: 0`) | **100.0%** (`FN: 0`) | **100.0%** | **0 توكن** · **توفير 86%** (`968` مقابل `6,900`) | [`benchmarks/public-cves/cases.json`](./benchmarks/public-cves/cases.json) |
| **ثغرات CVE وJuice Shop (`Full Spectrum Audit`)** | `28` (`22` ثغرة + `6` ضوابط) | **100.0%** (`FP: 0`) | **100.0%** (`FN: 0`) | **100.0%** | يشمل فحص السحابة وKnip وقواعد الطبقات | [`benchmarks/run-public-cves.ts`](./benchmarks/run-public-cves.ts) |
| **ثغرات CVE وJuice Shop (`Ultrareview`)** | `28` (`22` ثغرة + `6` ضوابط) | **100.0%** (`FP: 0`) | **100.0%** (`FN: 0`) | **100.0%** | تحقق وكيلي تلقائي حتى 5 جولات | [`benchmarks/run-public-cves.ts`](./benchmarks/run-public-cves.ts) |
| **اختبار AACR (`npm run benchmark`)** | `18` (`12` خطأ + `6` ضوابط) | **91.7%** (`FP: 1`) | **100.0%** (`FN: 0`) | **95.7%** | **توفير 94% من التوكنز** (`556` مقابل `9,563`) | [`benchmarks/run-eval.ts`](./benchmarks/run-eval.ts) |

---

## أمثلة تطبيقية، دراسة حالة، تكامل CI/CD وفهرس المعرفة العميقة

<details>
<summary><strong>دراسة حالة 4 مراحل، وصفات GitHub Actions / GitLab / Docker Compose وأمثلة الكود الآمن</strong></summary>

### دراسة حالة: كشف ثغرة تجاوز توقيع Webhook وتقريب مالي عبر 4 مراحل
1. **المرحلة 1 (صفر توكن):** يربط `TreeSitterGraphIndexer` بين `billingWebhook.ts` و`ledger.ts` وملفات الترحيل SQL، بينما يكتشف SAST خطأ الحساب المالي العائم `CP-FIN-001`.
2. **المرحلة 2:** يقسّم `partitionFilesIntoTokenBatches` كل ملفات الشريحة ديناميكياً دون إسقاط أي ملف، ويحجب `PrivacyFirewall` مفاتيح الاختبار.
3. **المرحلة 3:** بالجمع بين `PageRank` وسجل `git log --stat`، يكتشف المحرك أن تعديلاً حديثاً أزال وسيط التحقق من التوقيع HMAC تاركاً المسار مكشوفاً.
4. **المرحلة 4 (`Agent-2`):** يستدعي الوكيل `find_callers` و`read_file_lines`، يؤكد غياب التحقق، يستبعد التنبيهات غير المؤكدة، ويضيف وسم **`✓ Verified by Agent-2`**.
5. **المعالجة:** تطبيق رقعة `SEARCH/REPLACE` معزولة والضغط على **AI Revalidate** للانتقال إلى `verified_fixed` وتصدير **CycloneDX SBOM + SARIF + PDF**.

### أمثلة سريعة: الآمن مقابل غير الآمن

</div>

```ts
// 1. استعلام SQL محصن (CP-SQL-001):
const rows = await db.query('SELECT * FROM orders WHERE customer_id = $1', [String(req.query.id)]);

// 2. إعادة كتابة فورية عبر @ast-grep/napi (CP-SG-004):
const cloned = structuredClone(payload);

// 3. التحقق من توقيع JWT (CP-AUTH-JWT):
const claims = jwt.verify(token, process.env.JWT_PUBLIC_KEY!, { algorithms: ['RS256'] });

// 4. استدعاء أوامر النظام دون Shell (CP-CMD-SHELL):
execFileSync('git', ['log', '-n', '5', '--', sanitizedBranch], { shell: false });

// 5. تجنب التعيين المباشر innerHTML (CP-XSS-DOM):
titleEl.textContent = finding.title;

// 6. حساب مالي دقيق بالسنتات الصحيحة (CP-FIN-FLOAT):
const taxCents = Math.round((amountCents * 75) / 1000);
```

```css
/* 7. خصائص CSS منطقية متوافقة بالكامل مع العربية RTL والإنجليزية LTR: */
.drawer {
  margin-inline-start: 16px;
  border-inline-start: 3px solid var(--accent);
}
```

```yaml
# ملف .codepulse.yml + GitHub Actions SARIF + Docker Compose
privacy_firewall: true
architecture:
  forbidCircular: true
  rules:
    - name: prevent-routes-to-db
      from: "src/routes/**"
      to: "src/db/**"
      message: "استخدم طبقة services بدلاً من استيراد db مباشرة."
```

<div dir="rtl">

### التحقق والبناء والتغليف المحلي

</div>

```powershell
npm install
npm run build
npm run typecheck
npm test
npm run test:e2e
npm run benchmark
npm run benchmark:public
$env:CI = "true"
npm run pack:win --workspace=apps/desktop
.\apps\desktop\release\win-unpacked\CodePulse.exe --smoke-test
```

<div dir="rtl">

</details>

<details>
<summary><strong>دليل المعالج التفاعلي (4 خطوات)، مركز الإعدادات (6 أقسام)، خريطة الحزم والأسئلة الإضافية</strong></summary>

### معالج التشغيل الأول (4 خطوات)
1. **مزود الذكاء ومفتاح BYOK:** اختر Gemini أو OpenAI أو Anthropic أو OpenRouter أو Ollama المحلي (`$0.00`)، أو اعمل بوضع `fast` دون أي مفاتيح.
2. **ربط المستودع أو `+ Git URL`:** حدد مجلداً محلياً أو استنسخ مستودعاً عاماً بنقرة واحدة مع حماية SSRF.
3. **المصادقة متعددة المنصات:** GitHub Device Flow (`CodePulsebot`) أو GitHub App Manifest أو GitLab/Bitbucket.
4. **موافقة الخصوصية والشروط:** يبدأ جدار الخصوصية **مفعّلاً** بينما يظل القياس المجهول **معطلاً** ما لم تفعلّه يدوياً.

### خريطة حزم المنصة والموسوعة التفصيلية
- الحزم المركزية بترخيص [`AGPL-3.0-only`](./LICENSE): `packages/core`، `packages/github`، `packages/mcp`، `packages/cli`، `apps/web`، `apps/desktop`، `extensions/vscode-codepulse`.
- حزمة التكامل والقوالب بترخيص [`MIT`](./templates/LICENSE): `packages/mcp-client-sdk`، `action.yml`، `templates/*`.
- ملفات السياسات: [`SECURITY.md`](./SECURITY.md) · [`PRIVACY.md`](./PRIVACY.md) · [`TERMS.md`](./TERMS.md) · [`NOTICE`](./NOTICE) · [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`TRADEMARK.md`](./TRADEMARK.md).

</details>

---

## استوديو توثيق المشروع الحي (`ARCHITECTURE` · `SEQUENCE_FLOW` · `API` · `ERD` · `RBAC`)

<details>
<summary><strong>اضغط لعرض ما يحتويه كل ملف من الملفات الخمسة المولّدة وخيارات التصدير المتقدمة</strong></summary>

عند فتح تبويب **Project Docs** (`GET /api/docs/:repoId` أو `POST /api/docs/generate` أو عبر الأمر `npx @codepulse-oss/cli@3 docs`)، يقرأ CodePulse أو يولّد 5 ملفات حتمية مبنية على AST داخل `.codepulse/docs/`:

| الملف المولّد | مخطط Mermaid | البيانات المستخرجة حتمياً من الكود |
| --- | --- | --- |
| **`ARCHITECTURE.md`** | `flowchart TD` تفاعلي | الشرائح الدلالية للمجالات، درجات الأهمية **PageRank**، وحواف التبعيات مع عقد قابلة للنقر. |
| **`SEQUENCE_FLOW.md`** | `sequenceDiagram` تفاعلي | تتبع مسار الطلبات حتمياً من نقاط النهاية API Routes -> طبقة الخدمات -> مخزن SQL/SQLite. |
| **`API_CATALOG.md`** | جداول Markdown منظمة | كل نقاط نهاية HTTP (`GET`/`POST`/`PUT`/`DELETE`)، الملف، رقم السطر ووجود وسيط التحقق Auth. |
| **`DATABASE_ERD.md`** | `erDiagram` Mermaid | جداول SQL `CREATE TABLE` ونماذج Prisma والمفاتيح الأجنبية وتصنيف الحقول الحساسة `PII`/`PCI`/`PHI`. |
| **`RBAC_MATRIX.md`** | مصفوفة صلاحيات Markdown | الأدوار المستخرجة، وسطاء التفويض، ونقاط النهاية الإدارية أو العامة غير المحمية. |

### قدرات شريط الأدوات في الاستوديو
- **تبديل فوري وتمييز تلقائي للزر النشط:** الانتقال بين الأقسام الخمسة يحمّل الكاش `.codepulse/docs/*.md` فوراً أو يولّد الملفات عند الطلب.
- **عرض Markdown الآمن والمتوافق مع CSP:** يحوّل العناوين والجداول وقوائم النقاط وكتل الكود المنسقة دون حقن HTML غير آمن أو استدعاء سكريبتات خارجية.
- **تصدير وبحث وشرح ذكي:** نقر أي عقدة في المخطط يصفي نتائج Cockpit، مع أزرار **`SVG`** و**`PNG`** و**`.mmd`**، وشريط **`Search in Docs`** مع تمييز حي، و**`Copy Markdown`**، و**`Download .md`**، و**`Export Architecture PDF`**، وزر **`AI Explain Architecture`** (`POST /api/docs/explain`).

</details>

---

## المرجع التفصيلي: أعلام CLI، معلمات أدوات MCP الـ 17، وسير عمل Contributor PR

<details>
<summary><strong>عرض كافة أعلام CLI، مخطط المساهمة المسؤولة ومعلمات MCP JSON</strong></summary>

### الأعلام المدعومة في `@codepulse-oss/cli`
- `--mode <mode>`: `comprehensive | ultrareview | debate | adversarial | security | seo-geo | deep | main_full | fast | docs`
- `--format <fmt>`: `text | json | markdown | sarif | cyclonedx | spdx`
- `--out <path>`: حفظ المخرجات بأمان داخل الجذر المصرّح به
- `--estimate`: معاينة عدد الملفات وتوفير AST والتوكنز والتكلفة قبل الاتصال بأي مزود ذكاء
- `--local`: فحص التعديلات المحلية غير الملتزمة أو الفروقات في الدليل الحالي
- `--staged`: فحص الملفات الجاهزة فقط في git index بأجزاء من الثانية (صفر توكن)
- `--live-url <url>`: تشغيل Chromium عبر Playwright لفحص DOM الحي والوصولية WCAG 2.1 AA وSEO/GEO
- `--from <ref>` / `--repo <path>` / `--scan <id>` / `--finding <id>` / `--reason <text>` / `--platform <ide>` / `--port <n>` / `--stdio` / `--wait` / `--dry-run` / `--opt-in` / `--no-hooks` / `--no-workflow`

</div>

```mermaid
flowchart TD
  U["لصق رابط عام (+ Git URL أو codepulse scan <url>)"] --> V["مدقق SSRF والبروتوكول (https:// فقط)"]
  V --> C["استنساخ سطحي مُدار (--depth 50)"]
  C --> A["مسار 4 مراحل والتحقق عبر Agent-2"]
  A --> P1["Draft PR Feedback -> مراجعة بشرية -> تعليق COMMENT فقط"]
  A --> P2["Contribute Fix via PR -> Fork شخصي -> ملفات الإصلاح الموثقة فقط -> PR رسمي"]
```

<div dir="rtl">

| أداة MCP | المعلمات الأساسية | الاستخدام العملي |
| --- | --- | --- |
| `start_scan` | `target`, `mode`, `repoPath`, `baseRef`, `headRef`, `directoryPath` | إطلاق فحص غير متزامن من Antigravity أو Cursor أو Claude Code أو Codex. |
| `wait_for_scan` | `jobId`, `timeoutMs` (الافتراضي `180000`) | انتظار انتهاء المهمة بلا حلقات فحص متكررة مع إرجاع النتيجة وحالة بوابة الدمج. |
| `get_scan_result` | `jobId`, `minSeverity`, `onlyOpen` | جلب النتائج المطابقة لمخطط JSON الصارم مصفاة حسب الخطورة والحالة. |
| `revalidate_findings` | `repoPath`, `scanId`, `findingIds[]` | تحقق مستقل يثبت أن تعديلات الوكيل أزالت الثغرة جذرياً (`verified_fixed`). |
| `scan_main_branch` | `repoPath`, `forceFullRescan` | تدقيق كامل للفرع الرئيسي وتحديث مؤشر **Pulse Score**. |
| `generate_docs` | `repoPath`, `outputDir` | إنشاء وتحديث ملفات التوثيق الخمسة (`SEQUENCE_FLOW.md` وغيرها). |
| `get_blast_radius` | `repoPath`, `file` | استعلام المستوردين والمستدعين المباشرين وملفات الاختبار المتأثرة ودرجة الخطورة. |
| `run_sast` | `repoPath`, `files[]` | فحص حتمي فوري بصفر توكن (SAST + `.scm` + `@ast-grep/napi` + الأسرار). |
| `propose_autofix` | `repoPath`, `findingId` | اقتراح رقع `SEARCH/REPLACE` محققة داخل Worktree معزول دون مساس بالفرع. |
| `export_markdown` | `repoPath`, `scanId`, `outPath` | توليد وكتابة تقارير تنفيذية بصيغة Markdown بأمان تام. |
| `generate_unit_tests` | `repoPath`, `file`, `findingId` | كشف إطار الاختبار (`node:test`, Vitest, Jest, Pytest, `testing.T`) وتوليد اختبارات موجهة. |
| `find_circular_deps` | `repoPath` | كشف سلاسل الاستيراد الدائرية (`A -> B -> A`) قبل إعادة الهيكلة. |
| `detect_layer_violations` | `repoPath` | التحقق برمجياً من التزام الكود بحدود الطبقات في `.codepulse.yml`. |
| `get_symbol_call_hierarchy` | `repoPath`, `symbol`, `depth` | تتبع تعريفات الرموز والمستدعين عبر 36 لغة برمجية. |
| `generate_sbom` | `repoPath`, `format` (`cyclonedx` \| `spdx`) | بناء قائمة مكونات SBOM قياسية من ملفات الاعتماديات. |
| `get_repo_pagerank_map`, `find_hotspots` (+ 3 Resources & 3 Prompts) | `repoPath`, `maxFiles`, `maxTokens` | تزويد الوكلاء بسياق معماري مرتب حسب أهمية **PageRank** وضمن حدود التوكن. |

### ربط تطبيق GitHub (`codepulsebot`) ومنصتي GitLab وBitbucket

1. **التسجيل بنقرة واحدة عبر Manifest:** شغّل `npx -y @codepulse-oss/cli@3 github-app` أو افتح الإعدادات لتسجيل تطبيقك الخاص تلقائياً مع حفظ المعرّف والمفتاح الخاص PEM وسر Webhook في الخزنة المشفرة.
2. **التحقق التشفيري من Webhooks:** تتحقق نقطة `/api/webhooks/github` من ترويسة `X-Hub-Signature-256` باستخدام `crypto.timingSafeEqual`.
3. **دعم GitLab وBitbucket:** احفظ `gitlabBaseUrl` (يدعم الاستضافة الذاتية) ورمز GitLab أو كلمة مرور تطبيق Bitbucket للصق روابط `/merge_requests/` و`/pull-requests/` مباشرة في **`+ Git URL`**.

</details>

---

## مزودو الذكاء الاصطناعي، التبديل عند `429`، وصفات CI/CD وخوارزمية `PageRank`

<details>
<summary><strong>جدول نماذج الذكاء الاصطناعي، وصفات GitHub Actions / GitLab / Bitbucket، وآليات PageRank &amp; Privacy Firewall</strong></summary>

| المزود | حفظ المفتاح | النموذج الرئيسي | النموذج السريع | الملاحظات |
| --- | --- | --- | --- | --- |
| `gemini` | `safeStorage` / `.env` | `gemini-2.5-pro` | `gemini-2.5-flash` | مخرجات JSON منظمة ممتازة للمراحل 2 و3 و4. |
| `openai` | `safeStorage` / `.env` | `gpt-4.1` / `o3-mini` | `gpt-4.1-mini` | دعم كامل لمخططات JSON والأدوات متعددة الجولات. |
| `anthropic` | `safeStorage` / `.env` | `claude-sonnet-4` | `claude-haiku-3.5` | دقة عالية في قراءة الفروقات والتحقق عبر Agent-2. |
| `openrouter` | `safeStorage` / `.env` | أي نموذج بالكتالوج | قابل للضبط | وصول موحد لـ DeepSeek وQwen وLlama وMistral وClaude وGPT. |
| `ollama` | محلي `http://127.0.0.1:11434` | `qwen2.5-coder:32b` | `qwen2.5-coder:7b` | **ذكاء اصطناعي معزول 100% محلياً** دون أي اتصال خارجي. |
| `custom` | بوابة OpenAI متوافقة / vLLM / LiteLLM | يحددها المستخدم | يحددها المستخدم | للاتصال بخوادم النماذج الداخلية للشركة داخل VPC. |

### وصفات CI/CD الكاملة (GitHub Actions SARIF + GitLab CI + Bitbucket + Docker Compose)

</div>

```yaml
# .github/workflows/codepulse.yml
name: CodePulse Security & Architecture Gate
on:
  pull_request:
    branches: [main, master]
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write
  security-events: write
  checks: write

jobs:
  codepulse-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: ymorningstar/CodePulse@v3
        with:
          mode: comprehensive
          target: branch_diff
          base_ref: ${{ github.base_ref || 'origin/main' }}
          head_ref: HEAD
          ai_provider: gemini
          ai_api_key: ${{ secrets.GEMINI_API_KEY }}
          github_token: ${{ secrets.GITHUB_TOKEN }}
          sarif_out: codepulse.sarif
          fail_on_blocker: "true"
      - name: Upload SARIF v2.1.0 to GitHub Security
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: codepulse.sarif
```

```yaml
# بوابة ثابته 100% بصفر توكن (دون أي مفاتيح AI)
- run: npx -y @codepulse-oss/cli@3 review --local --mode fast --format sarif --out codepulse.sarif
- run: npx -y @codepulse-oss/cli@3 sbom --format cyclonedx --out sbom.cdx.json
- run: npx -y @codepulse-oss/cli@3 stop-gate
```

```yaml
# .gitlab-ci.yml
codepulse_audit:
  image: node:22-bookworm
  stage: test
  script:
    - npx -y @codepulse-oss/cli@3 review --local --mode debate --format json --out gl-codepulse-report.json
    - npx -y @codepulse-oss/cli@3 sbom --format spdx --out sbom.spdx.json
    - npx -y @codepulse-oss/cli@3 stop-gate
```

```yaml
# bitbucket-pipelines.yml
pipelines:
  pull-requests:
    "**":
      - step:
          name: CodePulse DevSecOps Audit
          image: node:22-bookworm
          script:
            - npx -y @codepulse-oss/cli@3 review --local --mode security --format sarif --out codepulse.sarif
            - npx -y @codepulse-oss/cli@3 stop-gate
```

```yaml
# docker-compose.yml
services:
  codepulse:
    build: .
    image: ghcr.io/ymorningstar/codepulse:3.1.4
    container_name: codepulse
    ports:
      - "4310:4310"
    env_file:
      - .env
    environment:
      - CODEPULSE_HOST=0.0.0.0
      - CODEPULSE_PORT=4310
      - CODEPULSE_DB_PATH=/data/codepulse.db
      - CODEPULSE_EXPORT_ROOT=/reports
    volumes:
      - codepulse_data:/data
      - ./reports:/reports
      - .:/workspace:ro
    restart: unless-stopped

volumes:
  codepulse_data:
```

<div dir="rtl">

### آلية عمل خوارزمية Weighted PageRank وRepomix وجدار الخصوصية
- **ترتيب الأهمية البنيوية (`Weighted PageRank`):** يحسب أوزان الملفات بناءً على عدد الاستدعاءات الواردة ونقاط دخول API باستخدام عامل التخميد القياسي `d = 0.85`، ثم يقسّم ملفات كل شريحة في `v3.1.3` إلى دفعات محددة السقف (`~11,500` توكن للدفعة) دون إسقاط أي ملف مؤهل.
- **`v3.1.4` *(الحالي)*:** تدقيق شامل لـ 39 ميزة مفتوحة المصدر وإضافات نوعية (تعقيد الدوال AST وأداة `find_hotspots`، مختبر `@ast-grep/napi` الحي، آلة زمن الأسرار في تاريخ Git، تدقيق تراخيص SBOM، مؤشرات Monaco Diff، تصدير PNG لرسوم ECharts، فلاتر وحلقات `@xyflow`، نافذة Mermaid المكبرة، سجل `Ctrl+K`، إفلات المجلدات في Electron، **17 أداة MCP + 3 Resources + 3 Prompts** وتقرير [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)).
- **ضغط Repomix المحدد (`compressContextDeterministic`):** يزيل الترويسات المكررة والتعليقات الطويلة غير المؤثرة مع الحفاظ الكامل على تواقيع الدوال والأنواع بعد تطبيق `PrivacyFirewall`.
- **دورة Privacy Firewall:** (1) فحص أنماط `155+` + إنتروبيا شانون ← (2) استبدال عكسي برموز `<<CP_SECRET_N>>` ← (3) إرسال آمن عبر BYOK ← (4) عدم حفظ أي أسرار خام في SQLite مطلقاً.

</details>

---

## الفحص الحي Playwright WCAG 2.1 AA، تغطية LCOV، قواعد AST وسيناريوهات الفرق

<details>
<summary><strong>التفاصيل العملية لاختبارات Playwright وLCOV وحزم الامتثال + نماذج الفرق الهندسية</strong></summary>

### 1. الفحص الحي للتطبيقات عبر Playwright (`codepulse seo-geo --live-url`)
</div>

```bash
npx -y @codepulse-oss/cli@3 seo-geo --live-url http://127.0.0.1:3000
```

<div dir="rtl">

| محور الفحص | قواعد الكشف | ما يتم التحقق منه أثناء التشغيل الفعلي |
| --- | --- | --- |
| **الوصولية WCAG 2.1 AA** | `CP-A11Y-LIVE-*` | أدوار ARIA المحسوبة، نصوص `alt` للصور، تسميات حقول الإدخال، التنقل بلوحة المفاتيح وسمة `lang`. |
| **تحسين محركات البحث (SEO)** | `CP-SEO-*` | العنوان، الوصف التعريفي، الرابط الأساسي canonical، بطاقات OpenGraph، تدرج `<h1>` وكشف الصفحات الفارغة CSR. |
| **الظهور في محركات الذكاء (GEO)** | `CP-GEO-*` | وجود `llms.txt`، إعدادات `robots.txt` لبوتات الذكاء (`GPTBot`, `ClaudeBot`, `PerplexityBot`) وبيانات `JSON-LD`. |
| **استقرار التشغيل** | `CP-REL-LIVE-*` | رصد استثناءات `pageerror` غير المعالجة وأخطاء الشبكة `>= 400`. |

### 2. تغطية اختبارات التعديلات (`LCOV`) وحزم الامتثال الأربعة
- يحلل CodePulse ملف `coverage/lcov.info` لحساب نسبة التغطية الدقيقة للأسطر المعدلة (`patchCoveragePercent`) ويولّد اختبارات متوافقة مع إطار مشروعك (`node:test`, Vitest, Jest, Pytest, Go `testing.T`).
- **حزم الامتثال المتوفرة:**
  1. **`owasp-asvs`:** ربط تلقائي بضوابط OWASP ASVS v4 (الحقن، المصادقة، الجلسات، التحكم بالوصول).
  2. **`pci-dss`:** رصد النقل غير المشفر، وأخطاء التقريب المالي العائم، ومفاتيح الدفع المكشوفة.
  3. **`hipaa`:** تصنيف جداول السجلات الصحية المحمية (`PHI`) ومسارات الوصول غير المصرح بها.
  4. **`nca-ecc-gdpr`:** التوافق مع الضوابط الأساسية للأمن السيبراني (**السعودية NCA ECC**) ولائحة **GDPR** لحماية البيانات الشخصية `PII`.

### 3. معمارية فرق العمل + خطوات Auto-Fix الخمس + قائمة التحقق ما قبل الإصدار

| بيئة الفريق | التوصية التشغيلية |
| --- | --- |
| **مشرفو المصادر المفتوحة** | زر **`+ Git URL`** للتحليل السريع بلا تعديل محلي + **`Draft PR Feedback`** (`COMMENT` فقط) + **`Contribute Fix via PR`** لفتح PR نظيف من الـ Fork الخاص بك. |
| **الشركات الناشئة سريعة النمو** | `codepulse init` + توصيل 9 أدوات برمجة عبر `codepulse install` + تفعيل `maxTokensPerJob: 0` والمزود الاحتياطي `429`. |
| **البنوك والتقنية المالية والصحة** | تشغيل **`Ollama` المحلي (`127.0.0.1`)** مع تفعيل **Privacy Firewall** وحزم `pci-dss` / `nca-ecc-gdpr` / `hipaa` وتصدير **SBOM + PDF**. |

**دورة Auto-Fix الآمنة من 5 خطوات:** (1) اقتراح كتل `SEARCH/REPLACE` محترمة لتنسيق المشروع ← (2) أخذ لقطة احتياطية ذرية عبر `/api/autofix/snapshot` ← (3) اختيار التعديلات يدوياً في **Split Diff Viewer** ← (4) الوسم المؤقت بـ `uncertain` ← (5) التشغيل المستقل لـ **AI Revalidate** للترقية إلى **`verified_fixed`**.

**أوامر الدردشة `@` وسلاش PR:** `@file.ts` · `@symbol` · `@scan` · `@sast` · `@pagerank` · `@cycles` · `@sbom` · `@docs` · `@explain` · `@revalidate` · `/commit-fix`.

### 4. سجلات الإعدادات، نموذج التهديدات، المخططات JSON والمتغيرات البيئية

- **المتغيرات البيئية:** `CODEPULSE_HOST`, `CODEPULSE_PORT`, `CODEPULSE_AUTH_TOKEN`, `CODEPULSE_DB_PATH`, `CODEPULSE_ENV_PATH`, `CODEPULSE_EXPORT_ROOT`, `CODEPULSE_TELEMETRY_ENDPOINT`.
- **نموذج التهديدات الأمني:** عزل صارم للمسارات (`safeResolveInside`) ضد Directory Traversal وSymlinks، حجب `file://` و`ext::` و`ssh://` وهجمات SSRF في `parsePublicRepoInput`، تعقيم مخرجات الواجهة `escapeHtml`، ومطابقة الرموز زمنياً عبر `crypto.timingSafeEqual`.
- **مخطط القياس الاختياري المجهول (`OptInTelemetryPayload`):** معطّل تماماً في التثبيت الجديد؛ عند تفعيله اختيارياً يرسل فقط أعداد الخطورة والفئات واسم المنصة والنسخة (`3.1.4`) دون أي كود أو مسار ملف أو اسم مشروع.

</div>

```json
{
  "version": 1,
  "generatedAt": "2026-12-05T12:00:00.000Z",
  "signature": "sha256:...",
  "entries": [
    {
      "fingerprint": "CP-PERF-001:src/legacy/report.ts:42",
      "ruleId": "CP-PERF-001",
      "file": "src/legacy/report.ts",
      "reason": "معالجة مجدولة محدودة في الخلفية",
      "createdAt": "2026-12-05T12:00:00.000Z"
    }
  ]
}
```

```yaml
# قاعدة AST مخصصة بصفر توكن في .codepulse/ast-rules/custom.yml
- id: TEAM-NO-EVAL
  language: typescript
  severity: critical
  category: security
  cwe: CWE-95
  pattern: "eval($EXPR)"
  message: "تجنب eval() الديناميكي؛ استخدم معالج تحليل صريح."
```

<div dir="rtl">

### 5. تطور المنصة (`v3.0.0` → `v3.1.4`) وحل المشكلات المتقدم
- **`v3.0.0`:** محرك AST البنيوي لـ 36 لغة، واجهة TypeScript معيارية، Split Diff، اختبارات Playwright E2E، تصدير SARIF v2.1.0 + Check Runs، جدار Privacy Firewall، كاشف الهلوسة AI Slop، أركيولوجيا Git، المقدّر المسبق والتبديل التلقائي `429`، و`Baseline` الموقع.
- **`v3.1.0`:** خريطة `PageRank` المرجحة، ضغط Repomix، مكتبات `@pierre/diffs` و`Shiki` و`Monaco` و`ECharts` و`xterm.js` و`xyflow`، محركات `@ast-grep/napi` و`oxlint` وKnip، سجل `155+` سر، توليد SBOM، وفحص IaC العميق و17 أداة MCP.
- **`v3.1.1`:** فحص الروابط العامة بنقرة واحدة (`+ Git URL`) وسير عمل المساهم المسؤول عبر Fork & PR.
- **`v3.1.2`:** تدقيق شامل للأمن والتغليف الأوفلاين وخلو المستودع من تنبيهات CodeQL/Dependabot والتوسع القانوني الكامل (`PRIVACY.md` و`TERMS.md`).
- **`v3.1.3`:** إصلاح اقتطاع التوكنز عند 7,500، **مسار التحقق المترابط من 4 مراحل مع وكيل `Agent-2` (`✓ Verified by Agent-2`)**، ترقية **استوديو Project Docs** (`GET /api/docs/:repoId` و`SEQUENCE_FLOW.md` و`AI Explain` وPDF)، تفعيل كل المزايا الخلفية داخل Cockpit، وإصلاح شارة التنزيلات npm.
- **`v3.1.4` *(الحالي)*:** تدقيق شامل لـ 39 ميزة مفتوحة المصدر وإضافات نوعية (تعقيد الدوال AST وأداة `find_hotspots`، مختبر `@ast-grep/napi` الحي، آلة زمن الأسرار في تاريخ Git، تدقيق تراخيص SBOM، مؤشرات Monaco Diff، تصدير PNG لرسوم ECharts، فلاتر وحلقات `@xyflow`، نافذة Mermaid المكبرة، سجل `Ctrl+K`، إفلات المجلدات في Electron، **17 أداة MCP + 3 Resources + 3 Prompts** وتقرير [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)).

</details>

<details>
<summary><strong>أمثلة إضافية للتكوين الأمني: PostgREST، N+1، Timeout، Kubernetes K8s، GitHub Actions وسجل الأسرار</strong></summary>

</div>

```ts
// حماية فلاتر PostgREST / Supabase (CP-SQL-POSTGREST):
const cleanQuery = String(req.query.q || '').replace(/[^a-zA-Z0-9@._-]/g, '');
const { data } = await supabase.from('users').select('id,email,role').eq('email', cleanQuery);

// تجنب استعلامات N+1 وتحديد مهلة لـ fetch (CP-PERF-N1 / TIMEOUT):
const profiles = await db.query('SELECT id, name FROM profiles WHERE id = ANY($1) LIMIT 250', [ids]);
const res = await fetch('https://api.example.com/status', { signal: AbortSignal.timeout(8000) });
```

```yaml
# تأمين حاويات Kubernetes وملفات GitHub Actions (CP-IAC-*):
securityContext:
  privileged: false
  runAsNonRoot: true
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
```

<div dir="rtl">

| فئة الأسرار (`155+` قاعدة) | أمثلة الرموز المغطاة | استجابة النظام |
| --- | --- | --- |
| **مزودو السحابة والبنية التحتية** | مفاتيح AWS وGCP وAzure وTerraform Cloud | تعمية فورية `<<CP_SECRET_N>>` |
| **مزودو نماذج الذكاء الاصطناعي** | OpenAI (`sk-...`), Anthropic (`sk-ant-...`), Gemini (`AIza...`), OpenRouter | حجب صارم قبل إرسال أي طلب |
| **منصات الشيفرة والتوزيع** | GitHub (`ghp_`, `gho_`, `ghs_`), GitLab (`glpat-`), npm, PyPI, Docker | منع الإيداع عبر خطاف `pre-commit` |
| **بوابات الدفع وقواعد البيانات** | Stripe Live (`sk_live_`), Twilio, PostgreSQL/Redis URIs, SSH/PEM | وسم تلقائي بحزمة `PCI-DSS` وحماية شاملة |

### استكشاف المشكلات السريع (`codepulse doctor`)
- **تأكد من استخدام Node.js `v22 LTS` فأعلى** لتشغيل وحدة `node:sqlite` المدمجة.
- **عند انشغال المنفذ `4310`:** شغّل الواجهة على منفذ بديل عبر `npx -y @codepulse-oss/cli@3 ui --port 4311`.
- **عند فشل تصدير مخطط Mermaid PNG سابقاً:** تم إصلاحه في `v3.1.3` بإضافة مساحة الاسم `xmlns` وحساب أبعاد `viewBox` تلقائياً.
- **`v3.1.4` *(الحالي)*:** تدقيق شامل لـ 39 ميزة مفتوحة المصدر وإضافات نوعية (تعقيد الدوال AST وأداة `find_hotspots`، مختبر `@ast-grep/napi` الحي، آلة زمن الأسرار في تاريخ Git، تدقيق تراخيص SBOM، مؤشرات Monaco Diff، تصدير PNG لرسوم ECharts، فلاتر وحلقات `@xyflow`، نافذة Mermaid المكبرة، سجل `Ctrl+K`، إفلات المجلدات في Electron، **17 أداة MCP + 3 Resources + 3 Prompts** وتقرير [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)).
- **في المجلدات غير المفهرسة بـ Git بعد:** مسار `/api/repos/:repoId/ast-rules/run` في `v3.1.3` يفحص ملفات الكود المصدرية محلياً تلقائياً عند غياب تتبع git.
- **`v3.1.4` *(الحالي)*:** تدقيق شامل لـ 39 ميزة مفتوحة المصدر وإضافات نوعية (تعقيد الدوال AST وأداة `find_hotspots`، مختبر `@ast-grep/napi` الحي، آلة زمن الأسرار في تاريخ Git، تدقيق تراخيص SBOM، مؤشرات Monaco Diff، تصدير PNG لرسوم ECharts، فلاتر وحلقات `@xyflow`، نافذة Mermaid المكبرة، سجل `Ctrl+K`، إفلات المجلدات في Electron، **17 أداة MCP + 3 Resources + 3 Prompts** وتقرير [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)).

</details>

---

## تفاصيل أدوات التحقق Agent-2، بنية SQLite، ومسارات العمل الأربعة عبر CLI

<details>
<summary><strong>عرض أدوات القراءة فقط الخمس، جداول قاعدة البيانات، ومسارات CLI الاحترافية</strong></summary>

### 1. الأدوات الخمس لقراءة الكود الممنوحة لوكيل التحقق المستقل (`Agent-2` و`ultrareview`)

| اسم الأداة | المعاملات | المخرجات الموثقة العائدة للوكيل |
| --- | --- | --- |
| `read_file_lines` | `file`, `line_start`, `line_end` | قراءة الأسطر المرقمة مباشرة من القرص دون أي اختصار. |
| `find_callers` | `symbol` | قائمة المستدعين المباشرين والملفات المستوردة وفق شجرة Tree-sitter. |
| `get_symbol_definition` | `symbol` | المسار الدقيق ونطاق الأسطر وتوقيع الدالة أو الصنف المعرّف. |
| `inspect_db_schema` | *(بدون)* | جداول SQL `CREATE TABLE` ونماذج Prisma وتصنيف `PII`/`PCI`/`PHI`. |
| `get_git_history` | `file` | آخر 8 التزامات (`git log -n 8`) لكشف التراجعات الزمنية الحديثة. |

### 2. جداول قاعدة البيانات المحلية (`CodePulseDatabase`)
- `repos` — مسارات المستودعات المحلية ومعلومات GitHub/GitLab/Bitbucket ووسوم الاستنساخ العام.
- `jobs` — الهدف، وضع الفحص، نسبة التقدم، المرحلة الحالية، الحكم النهائي والنتيجة الكاملة.
- `findings` — الثغرات المطبّعة، أرقام CWE، نصف قطر الأثر، سلسلة الاستدعاء، ملاحظات Agent-2 والحالة.
- `slices` — شرائح المجال الدلالية المؤرخة بالبصمة والموسومة بـ `(AI-audited)` بعد التدقيق الكامل.
- `ast_nodes` و`ast_edges` — الرسم البياني المستمر للرموز والاستدعاءات عبر اللغات.
- `pulse_history` — السجل الزمني لنقاط صحة المشروع لتتبع الاتجاهات خلال 30 و90 يوماً.
- `output_rules` و`repo_groups` — قواعد التصدير التلقائي للمستندات ومجموعات الخدمات المترابطة.

### 3. مسارات العمل الأربعة عبر `@codepulse-oss/cli`

#### المسار الأول: تدقيق شامل قبل الإطلاق الإنتاجي
</div>

```bash
# 1. فحص جاهزية البيئة والملفات الـ 36 بصيغة WASM
npx -y @codepulse-oss/cli@3 doctor

# 2. معاينة التكلفة وتغطية الملفات قبل إرسال أي توكن
npx -y @codepulse-oss/cli@3 review --local --mode comprehensive --estimate

# 3. تنفيذ التدقيق ذي المراحل الأربع وتصدير SARIF v2.1.0
npx -y @codepulse-oss/cli@3 review --local --mode comprehensive --format sarif --out reports/audit.sarif

# 4. تفعيل بوابة الإيقاف الصارمة للنتائج الحرجة والعالية
npx -y @codepulse-oss/cli@3 stop-gate
```

<div dir="rtl">

#### المسار الثاني: فحص آمن لمستودع عام أو طلب سحب خارجي
</div>

```bash
# 1. فحص مستودع عام بصفر توكن ودون تعديل أي ملف محلي
npx -y @codepulse-oss/cli@3 scan https://github.com/owner/project --mode fast

# 2. فحص طلب سحب خارجي عبر الحلقة الوكيلية ذات 5 جولات
npx -y @codepulse-oss/cli@3 review https://github.com/owner/project/pull/42 --mode ultrareview

# 3. توليد قائمتي SBOM القياسيتين للمراجعة القانونية والأمنية
npx -y @codepulse-oss/cli@3 sbom --format cyclonedx --out sbom.cdx.json
npx -y @codepulse-oss/cli@3 sbom --format spdx --out sbom.spdx.json
```

<div dir="rtl">

#### المسار الثالث: التوثيق الحي وخطافات ما قبل الإيداع وفحص WCAG/SEO
</div>

```bash
# 1. توليد الملفات التوثيقية الخمسة مع مخططات Mermaid التفاعلية
npx -y @codepulse-oss/cli@3 docs --out .codepulse/docs

# 2. تثبيت خطاف pre-commit السريع واختباره على التغييرات الجاهزة
npx -y @codepulse-oss/cli@3 hook install
npx -y @codepulse-oss/cli@3 hook run --staged

# 3. فحص موقع محلي يعمل فعلياً ضد معايير WCAG 2.1 AA وGEO AI Search
npx -y @codepulse-oss/cli@3 seo-geo --live-url http://127.0.0.1:3000

# 4. توثيق إعفاء موقّع بـ SHA-256 في .codepulse/baseline.json
npx -y @codepulse-oss/cli@3 baseline suppress --finding CP-PERF-001 --reason "مهمة مجدولة محلياً"
```

<div dir="rtl">

#### المسار الرابع: توصيل وكلاء البرمجة الذكية عبر MCP
</div>

```bash
# 1. اكتشاف وتثبيت MCP تلقائياً في Antigravity وCursor وClaude Code وCodex وWindsurf وZed...
npx -y @codepulse-oss/cli@3 install

# 2. تشغيل خادم MCP القياسي أو واجهة Cockpit على منفذ مخصص
npx -y @codepulse-oss/cli@3 mcp --stdio
npx -y @codepulse-oss/cli@3 ui --port 4315
```

<div dir="rtl">

</details>

---

## مركز الإعدادات التفصيلي (6 أقسام)، قائمة التحقق ما قبل الإصدار والمعجم الهندسي

<details>
<summary><strong>أقسام الإعدادات الستة، المنصات الـ 9 المدعومة، صيغ التصدير، رموز الخروج والمعجم العربي الكامل</strong></summary>

### 1. أقسام نافذة الإعدادات (`Ctrl+,`)
1. **العام والمظهر:** اختيار من بين 10 سمات بصرية فورية، و4 لغات (`English` / `Español` / `العربية RTL` / `Français`)، وضبط عدد العمال المتوازين (`1–16`)، وتفضيل الإغلاق إلى شريط المهام، وإعادة تشغيل المعالج، وبطاقة دعم GitHub.
2. **مفاتيح الذكاء الاصطناعي والتوجيه:** المزود الرئيسي، مفتاح BYOK الوحيد، اختيار النموذج السريع والرئيسي، **الحد الأقصى للتوكنز لكل مهمة (`0` للتوسع الديناميكي `250k+`)**، **المزود الثانوي للتبديل التلقائي `429`**، وزر اختبار الاتصال المباشر.
3. **منصات Git وتطبيق GitHub:** المصادقة عبر Device Flow وPAT، وإنشاء GitHub App بنقرة واحدة، وحفظ بيانات GitLab Self-Hosted وBitbucket.
4. **الامتثال والحوكمة:** تفعيل أو إيقاف حزم **OWASP ASVS** و**PCI-DSS** و**HIPAA** و**Saudi NCA ECC / GDPR** وخيار المراقبة التلقائية لـ PRs.
5. **الخصوصية والخزنة والقياس:** مفتاح تشغيل **Zero-Leak Privacy Firewall** (مفعّل تلقائياً) وخيار القياس المجهول **Opt-In** (معطّل تلقائياً) مع معاينة حية لحمولة JSON.
6. **القانونية والتشخيص:** قارئ مدمج لملفي `PRIVACY.md` و`TERMS.md` ومتابعة حالة التحديث التلقائي لتطبيق سطح المكتب.

### 2. قائمة التحقق الآلية قبل كل إصدار (`v3.1.4`)

| الفحص الآلي | الأمر / المسار | الضمان المتحقق منه |
| --- | --- | --- |
| **بناء مساحات العمل السبعة** | `npm run build` | ترجمة TypeScript ونسخ الأصول الأوفلاين (20 ملف خط `.woff2` و36 ملف `.wasm` وحزم UI). |
| **فحص الأنواع الصارم** | `npm run typecheck` | صفر أخطاء نوعية في الخادم والواجهة الأمامية. |
| **الاختبارات الوحدوية والتكاملية** | `npm test` | نجاح كافة الاختبارات في `core` و`github` و`mcp` و`mcp-client-sdk` و`web` و`cli` و`desktop`. |
| **اختبارات المتصفح Playwright E2E** | `npm run test:e2e` | فحص الإعداد التمهيدي، عرض الإعدادات `>=750px`، 10 سمات، الاتجاه العربي RTL، عارض الفروقات، Docs Studio، Rules، PageRank و`+ Git URL`. |
| **اختبارات CVE وAACR المعيارية** | `npm run benchmark:public` · `npm run benchmark` | **100.0% F1** في 28 حالة CVE و**95.7% F1** في AACR مع توفير **86%–94%** من التوكنز. |
| **سلامة الحزم وCodeQL** | `npm audit --omit=dev` + `CodeQL` | صفر ثغرات في بيئة الإنتاج وصفر تنبيهات أمنية مفتوحة. |
| **اختبار النشر التجريبي npm** | `npm publish --dry-run` | التحقق من سلامة جميع الحزم الست القابلة للنشر `@codepulse-oss/*`. |
| **تغليف Windows والاختبار السريع** | `npm run pack:win --workspace=apps/desktop` | ترجمة صفحة `nsDialogs` والتحقق من تشغيل `CodePulse.exe --smoke-test`. |

### 3. صيغ التصدير، بوابات الدمج (`merge_gate`) ورموز خروج CLI

| الصيغة / الناتج | طريقة الاستخراج | الاستخدام والمعيار |
| --- | --- | --- |
| **التقرير التنفيذي (`.md`)** | UI *Save .md* أو `--format markdown` | توثيق المراجعات دورياً في `./reports/`. |
| **ملف PDF المعماري والتنفيذي** | UI *Project Docs → Export Architecture PDF* | تقارير عالية الجودة للعرض الإداري دون إنترنت عبر Electron `printToPDF`. |
| **ملف SARIF v2.1.0** | `/api/jobs/:id/sarif` أو `--format sarif` | الربط المباشر مع تبويب **GitHub Security → Code Scanning**. |
| **قوائم CycloneDX / SPDX SBOM** | *Security Trends* أو `codepulse sbom` | الامتثال التوريدي ومعايير ISO/IEC 5962 وNTIA. |
| **مخططات Mermaid (`SVG` / `PNG` / `.mmd`)** | شريط أدوات كل رسم في *Project Docs* | رسوم متجهية وصور جاهزة لملفات التصميم والويكي. |

| رمز خروج CLI | الحالة | الإجراء المناسب في CI |
| :---: | --- | --- |
| `0` | اجتياز الفحص واستيفاء شروط `merge_gate` | السماح بدمج طلب السحب بأمان. |
| `1` | وجود ثغرة `critical` / `high` مفتوحة (`stop-gate`) أو سر مكتشف | إيقاف الدمج أو الإيداع ومراجعة تقرير SARIF أو Cockpit. |
| `2` | خطأ في المعاملات أو مسار غير مصرح به | تشغيل `codepulse doctor` للتحقق من البيئة. |

### 4. المعجم الهندسي لمصطلحات CodePulse

| المصطلح | المعنى التقني داخل المنصة |
| --- | --- |
| **المسار ذو المراحل الأربع (4-Stage Pipeline)** | المرحلة 1 (AST/SAST/PageRank) ← المرحلة 2 (دفعات ديناميكية) ← المرحلة 3 (تركيب شمولي + Git) ← المرحلة 4 (تحقق Agent-2). |
| **الوكيل المستقل Agent-2** | مدقق مشكك يستخدم 5 أدوات قراءة فعلية للتحقق من صحة الثغرات على الكود الفعلي وإسقاط التنبيهات الزائفة. |
| **جدار الخصوصية Privacy Firewall** | معقم محلي حتمي يستبدل `155+` نمطاً من الأسرار برموز مؤقتة آمنة قبل مغادرة البيانات للجهاز. |
| **خريطة PageRank المرجحة** | خوارزمية ترتيب تضع الوحدات المحورية للمعمارية في صدارة سياق الذكاء الاصطناعي. |
| **مؤشر النبض (Pulse Score)** | مقياس تاريخي للأمان وصحة المستودع من 0 إلى 100 يُحفظ دورياً في SQLite. |
| **نطاق الانفجار (Blast Radius)** | قائمة الدوال المستدعية والملفات المستوردة والاختبارات المتأثرة بأي تعديل في ملف محدد. |
| **خط الأساس الموقّع (Signed Baseline)** | سجل استثناءات الفريق `.codepulse/baseline.json` المحمي بتوقيع SHA-256 لمنع التجاوز الصامت للثغرات الجديدة. |
| **وضع المساهم المسؤول** | فحص آمن للمستودعات العامة مع صياغة مراجعات `COMMENT` بشرية أو فتح Fork PR يقتصر على الإصلاحات الموثقة. |

### 5. وكلاء الذكاء الاصطناعي التسعة المدعومة في `codepulse install`
**Antigravity** · **Claude Code** · **Cursor** · **OpenAI Codex CLI** · **Windsurf** · **OpenCode** · **Gemini CLI** · **GitHub Copilot CLI** · **Zed Editor**.

### 6. أسئلة إضافية لحل المشكلات اليومية
- **لماذا ظهر تبويب Project Docs فارغاً عند الضغط على `SEQUENCE FLOW` سابقاً؟** في `v3.1.3` تم ربط `GET /api/docs/:repoId` لتحميل الملفات الخمسة تلقائياً فور فتح التبويب أو توليدها فوراً، مع إبراز الزر النشط وتفعيل أزرار النسخ والتحميل والبحث والشرح الذكي.
- **`v3.1.4` *(الحالي)*:** تدقيق شامل لـ 39 ميزة مفتوحة المصدر وإضافات نوعية (تعقيد الدوال AST وأداة `find_hotspots`، مختبر `@ast-grep/napi` الحي، آلة زمن الأسرار في تاريخ Git، تدقيق تراخيص SBOM، مؤشرات Monaco Diff، تصدير PNG لرسوم ECharts، فلاتر وحلقات `@xyflow`، نافذة Mermaid المكبرة، سجل `Ctrl+K`، إفلات المجلدات في Electron، **17 أداة MCP + 3 Resources + 3 Prompts** وتقرير [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)).
- **كيف أفتح أي شغلة أو ملف في CodePulse مباشرة من VS Code؟** عبر روابط البروتوكول المسجل `codepulse://open?repo=...&tab=docs` ومن خلال أزرار **Open in VS Code / Cursor** داخل **Split Diff Viewer**.
- **كيف تتم الترقية الآمنة من `v2.x` أو `v3.0` إلى `v3.1.3`؟** قواعد بيانات `codepulse.db` وملفات `.codepulse/*` متوافقة بالكامل؛ تأكد فقط من ضبط `maxTokensPerJob` على `0` وإعادة تشغيل فحص `comprehensive` مرة واحدة لتحديث بصمات `(AI-audited)`.
- **`v3.1.4` *(الحالي)*:** تدقيق شامل لـ 39 ميزة مفتوحة المصدر وإضافات نوعية (تعقيد الدوال AST وأداة `find_hotspots`، مختبر `@ast-grep/napi` الحي، آلة زمن الأسرار في تاريخ Git، تدقيق تراخيص SBOM، مؤشرات Monaco Diff، تصدير PNG لرسوم ECharts، فلاتر وحلقات `@xyflow`، نافذة Mermaid المكبرة، سجل `Ctrl+K`، إفلات المجلدات في Electron، **17 أداة MCP + 3 Resources + 3 Prompts** وتقرير [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)).
- **أين تُخزّن المخرجات والتقارير المؤقتة للمستودعات العامة؟** تُحفظ الاستنساخات السطحية (`--depth 50`) بشكل معزول داخل مجلد الكاش المُدار في بيانات التطبيق ولا تمس إعدادات Git العالمية أو أي مستودعات شخصية أخرى.

</details>

---

## الدليل العملي الموسع: أمثلة الأمان والتوثيق وNginx وتكامل الحزم الأوفلاين

<details>
<summary><strong>أمثلة الكود الموثقة عبر 8 عائلات كشف + إعداد Nginx SSE/MCP + مكونات سطح المكتب الأوفلاين</strong></summary>

### 1. أمثلة الكود: الثغرة مقابل الإصلاح المعتمد (`0` توكن AI)

#### أ. حقن أوامر Shell (`CP-CMD-EXEC`)
</div>

```ts
// خطأ أمني (حرج - CWE-78): تمرير مدخلات المستخدم مباشرة إلى execSync
import { execSync } from 'node:child_process';
execSync(`git show ${branchName}`);

// الحل الآمن: استخدام execFileSync مع مصفوفة معاملات وعطّيل الـ shell
import { execFileSync } from 'node:child_process';
execFileSync('git', ['show', '--', branchName], { shell: false });
```

<div dir="rtl">

#### ب. حقن DOM عبر `innerHTML` (`CP-XSS-DOM` · `CP-SG-002`)
</div>

```ts
// خطأ أمني (عالي - CWE-79): قد ينفذ وسوم HTML/JS خطيرة إذا كان العنوان من مصدر خارجي
cardTitle.innerHTML = finding.title;

// الحل الآمن (ويُطبّق تلقائياً عبر قواعد @ast-grep/napi):
cardTitle.textContent = finding.title;
```

<div dir="rtl">

#### ج. ابتلاع الأخطاء ومقارنة الأسرار غير الثابتة زمنياً (`CP-REL-*`)
</div>

```ts
// غير موصى به:
try { verifySignature(req); } catch {}
if (req.headers['x-token'] === expectedToken) { /* عرضة لهجمات التوقيت */ }

// الحل الهندسي السليم:
import crypto from 'node:crypto';
const a = Buffer.from(String(req.headers['x-token'] || ''));
const b = Buffer.from(expectedToken);
if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
  // تحقق آمن ثابت الزمن
}
```

<div dir="rtl">

#### د. هلوسة الذكاء الاصطناعي والاعتماديات الوهمية (`CP-SLOP-*`)
| النمط المرصود | سبب الخطورة | الفحص الحتمي بدون AI |
| --- | --- | --- |
| استيراد ملف محلي غير موجود | يسبب تعطل البناء فوراً عند الدمج | التحقق المباشر على القرص من وجود الملف وامتداداته (`TS`/`JS`). |
| حزمة npm غير مدرجة في `package.json` | يفتح ثغرات *Slopsquatting* أو فشل التثبيت | مطابقة صارمة ضد `dependencies` و`devDependencies`. |
| دوال فارغة تحتوي فقط `TODO` | يوهم المراجع باكتمال المنطق الأمني | فحص شجرة AST لجسم الدالة واكتشاف العوائد الشكلية. |

#### هـ. تأمين حاويات Docker وعقود Azure DevOps (`CP-IAC-*`)
</div>

```dockerfile
# غير آمن (CP-IAC-DOCKER): استخدام وسم latest وصلاحيات root
FROM node:latest
USER root
RUN curl -fsSL https://example.com/setup.sh | sh

# آمن وموصى به:
FROM node:22.14.0-bookworm-slim
USER node
```

```yaml
# إعداد Nginx كوكيل عكسي مع الحفاظ على تدفق SSE و/mcp
server {
  listen 443 ssl http2;
  server_name codepulse.internal.example;

  location / {
    proxy_pass http://127.0.0.1:4310;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_buffering off; # ضروري لعدم تأخير بث /api/jobs/:id/stream
    proxy_read_timeout 3600s;
  }
}
```

<div dir="rtl">

### 2. المكونات المدمجة محلياً 100% دون اتصال إنترنت (`apps/desktop` & `apps/web`)

| المكون البرمجي | الرخصة | الوظيفة داخل CodePulse `v3.1.4` |
| --- | :---: | --- |
| `web-tree-sitter` + 36 `.wasm` | `MIT` | بناء شجرة AST لـ 36 لغة وتوليد خريطة `PageRank` واكتشاف الدورات والطبقات. |
| `@pierre/diffs` + `@pierre/trees` | `MIT` | عارض الفروقات التفاعلي وجولة المراجعة السريعة 30s Walkthrough. |
| `Shiki` + lazy `Monaco Diff` | `MIT` | تلوين الشيفرة المتناغم مع 10 سمات + محرر تعديل الرقع داخل Split Diff. |
| `Apache ECharts` | `Apache-2.0` | رسوم لوحة **Security Trends** لسرعة الإغلاق وتوزيع النقاط الساخنة. |
| `@xterm/xterm` | `MIT` | الطرفية الحية أسفل الواجهة لمتابعة أوامر الفحص والاختبارات وخطافات Git. |
| `@xyflow/system` | `MIT` | عرض الرسم البياني لنطاق التأثير **Blast Radius** ومحاكاة **What-If**. |
| `@tanstack/virtual-core` | `MIT` | تمرير سلس بمعدل 60fps لقوائم النتائج الكبيرة دون استهلاك الذاكرة. |
| `Mermaid` + `Lucide` | `MIT` / `ISC` | رسوم `flowchart` و`sequenceDiagram` و`erDiagram` القابلة للنقر والتصدير + الأيقونات. |
| `@ast-grep/napi` + `oxlint` | `MIT` | البحث الشجري البنيوي وإعادة الكتابة بصفر توكن وفحص JS/TS فائق السرعة بلغة Rust. |
| `@fontsource/*` (`Cairo`, `Plus Jakarta Sans`, `JetBrains Mono`) | `SIL OFL` | 20 ملف خط `.woff2` مضمّن محلياً لدعم العربية RTL والإنجليزية بدقة كاملة أوفلاين. |

### 3. خارطة ملفات تقرير SARIF v2.1.0 والتصدير التنفيذي PDF
- يحتوي ملف `codepulse.sarif` المصدّر على `tool.driver.rules[]` ومصفوفة `results[]` مع تحديد `artifactLocation.uri` و`startLine` و`endLine` وخصائص `CWE` وحالة التحقق من **`Agent-2`** لدمج فوري مع **GitHub Security** أو **Azure DevOps** أو **GitLab Ultimate**.
- في استوديو **Project Docs**، يتيح زر **Export Architecture PDF** طباعة الرسوم البيانية المعمارية والجدول التنظيمي مباشرة أوفلاين عبر المحرك المدمج `printToPDF` في Electron مع الحفاظ على وضوح النصوص والألوان الداكنة أو الفاتحة حسب السمة المختارة.

</details>

---

## دليل التوثيق المعماري والترخيص التفصيلي للمؤسسات (`AGPL-3.0` مقابل `MIT` مقابل التجاري)

<details>
<summary><strong>توضيح حدود الترخيص الثلاثي ودعم المؤسسات والأسئلة الهندسية الدقيقة</strong></summary>

| شريحة الكود / المجلد | الرخصة السارية | حالات الاستخدام المسموحة دون رسوم |
| --- | :---: | --- |
| `packages/core`, `github`, `mcp`, `cli`, `apps/web`, `apps/desktop`, `extensions/vscode-codepulse` | `AGPL-3.0-only` | الاستخدام الداخلي الكامل للشركات والمطورين على الأجهزة الشخصية أو الخوادم الخاصة بلا حدود للعدد أو المستودعات. |
| `packages/mcp-client-sdk`, `action.yml`, `templates/*` | `MIT` | الدمج المباشر والحر في أي أدوات داخلية أو منتجات تجارية أو خطوط CI دون التزامات AGPL. |
| التوزيع التجاري المغلق / SaaS عام معدل | رخصة تجارية | راجع [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) للحصول على اتفاقية تجارية مخصصة أو دعم SLA. |

### 4 أسئلة هندسية متقدمة وإجاباتها
1. **كيف أضمن عدم إرسال أي سر بالخطأ عند استخدام نماذج سحابية (Gemini / OpenAI / Claude)؟**
   تأكد من بقاء **Zero-Leak Privacy Firewall** في حالة تشغيل داخل الإعدادات، واستخدم `codepulse review --estimate` للمعاينة، أو قم بإعداد خادم **Ollama** محلي (`127.0.0.1`) لحظر خروج أي بايت من الجهاز نهائياً.
2. **هل يتم تعديل فرع العمل الرئيسي عند تشغيل الإصلاح التلقائي أو المساهمة في مستودع عام؟**
   لا. تجري تجربة الإصلاحات في Worktree معزول بعد حفظ لقطة احتياطية قابلة للتراجع (`/api/autofix/undo`)؛ وفي وضع المساهمة العامة يُنشأ Fork مستقل وتُرفع الملفات المعدلة الموثقة فقط إلى فرع عابر.
3. **ما الفرق بين الوضع `debate` والوضع `ultrareview` والوضع `comprehensive`؟**
   يركّز `debate` على فحص الفروقات عبر مناظرة مكتشف ومشكك؛ يضيف `ultrareview` حلقة بحث وكيلي حتى 5 جولات؛ بينما يجمع `comprehensive` كل الكواشف الحتمية والوصولية والأداء والسحابة والامتثال و**المراحل الأربع كاملة** متضمنة التركيب العابر للوحدات و**`Agent-2`**.
4. **هل يمكن دمج CodePulse مع مسارات العمل التلقائية في GitHub Actions دون تخزين مفاتيح AI؟**
   نعم، مرر `--mode fast` مع `codepulse sbom` و`codepulse stop-gate` لتحصل على بوابة تدقيق صارمة بصفر تكلفة توكنز وبسرعة فائقة في كل Pull Request.

</details>

---

## المخططات المرجعية الكاملة: القياس الاختياري، التوثيق المعماري والاختبارات البرمجية

<details>
<summary><strong>حمولة القياس الاختيارية JSON، أوامر التحقق الكاملة وتفاصيل تغطية الاختبارات</strong></summary>

### 1. نموذج حمولة القياس الاختيارية المجهولة (`OptInTelemetryPayload`)
تبقى هذه الحمولة معطّلة افتراضياً (`telemetryOptIn: false`). عند تفعيلها اختيارياً من الإعدادات، يمكنك معاينة الحمولة الكاملة لحظياً عبر تبويب الخصوصية:

</div>

```json
{
  "eventType": "scan_completed",
  "installUuid": "anonymized-uuid-v4",
  "appVersion": "3.1.4",
  "osPlatform": "win32",
  "uiLanguage": "ar",
  "aiProvider": "gemini",
  "scanMode": "comprehensive",
  "totalFindings": 4,
  "severityCounts": { "critical": 0, "high": 1, "medium": 2, "low": 1 },
  "categoryCounts": { "security": 2, "architecture": 2 },
  "dismissedRuleIds": [],
  "tokenSavingsPercent": 86,
  "durationMs": 4820,
  "sentAt": "2026-12-05T12:00:00.000Z"
}
```

<div dir="rtl">

### 2. تغطية اختبارات Playwright E2E الحية (`apps/web/e2e/cockpit.spec.ts`)
يتحقق المتصفح التلقائي Chromium عند كل دفع على الفرع الرئيسي `main` من السيناريوهات التالية دون أي أخطاء وحدة تحكم (`consoleErrors: []`):
1. تشغيل معالج الترحيب والتحقق من خطوة الموافقة على الشروط (`#wizAcceptTerms`).
2. فتح نافذة الإعدادات والتحقق من أن عرضها `>= 750px` في الشاشات المكتبية، والتحول النظيف لعمود واحد عند العرض الضيق `700px`.
3. اختبار تبديل كافة **السمات العشر** والتحقق من تطبيق `data-theme`.
4. اختبار التحويل إلى **العربية (`ar`)** والتحقق من **`dir="rtl"`** وخلو الصفحة من أي شريط تمرير أفقي (`scrollWidth <= innerWidth`).
5. فتح عارض الفروقات التفاعلي **Split Diff Viewer** والتبديل بين `@pierre/diffs` ومعاينة الإصلاح التلقائي و**`Monaco Diff`**.
6. التحقق من الإكمال التلقائي `@` في الدردشة وفتح وإغلاق طرفية `@xterm/xterm`.
7. فتح **Security Trends** والتحقق من رسوم **Apache ECharts SVG** ووجود زرّي تصدير **`CycloneDX`** و**`SPDX SBOM`**.
8. فتح **Main Audit** والنقر على **Refresh PageRank** والتأكد من ظهور الوحدات المرتبة.
9. فتح **Project Docs** والتنقل بين الأقسام الخمسة (`ARCHITECTURE`, `SEQUENCE FLOW`, `API CATALOG`, `DATABASE ERD`, `RBAC MATRIX`) والتأكد من رسم **Mermaid SVG** وعمل **AI Explain Architecture**.
10. فتح **Rules & Output Routing** وتشغيل **Run Layer & Circular Check** و**Run ast-grep Rules** وفحص حالة خطافات Git.
11. اختبار نافذة **`+ Git URL`** بتحليل رابط Pull Request عام وعرض أزرار المساهمين **`Draft PR Feedback`** و**`Contribute Fix via PR`**.

### 3. تفاصيل اختبارات الوحدات والتكامل (`npm test`)

| مساحة العمل | ملفات الاختبار الرئيسية | التغطية الموثقة |
| --- | --- | --- |
| `@codepulse-oss/core` | `39+` اختباراً تشمل `v3.1.4-pipeline.test.ts` | اللغات الـ 36، التجزئة >8 ملفات، الميزانية `250k+`، المرحلتان 3 و4 مع `Agent-2`، كاش الوثائق الخمس، وخطافات Git. |
| `@codepulse-oss/github` | `13` اختباراً تشمل `parsePublicRepoInput` | المصادقة، Webhooks، Check Runs، GitLab/Bitbucket، الاستنساخ الآمن وFork PR. |
| `@codepulse-oss/web` | `13` اختباراً تشمل `v3.1.4-studio-routes.test.ts` | كافة واجهات REST وSSE وMCP وكاش الوثائق وإصلاحات `ast-grep` و`maxTokensPerJob`. |
| `@codepulse-oss/cli` | `3` اختبارات شاملة | `init`, `stop-gate`, تحليل الوسائط والروابط العامة دون استنساخ في وضع المعاينة. |
| `@codepulse-oss/desktop` | `4` اختبارات شاملة | تشغيل Electron الفعلي، التحديث التلقائي، `nsDialogs` في NSIS وروابط `codepulse://`. |

### 4. روابط سريعة ومباشرة لبداية الفريق
- تثبيت فوري بدون إعداد مسبق: `npx -y @codepulse-oss/cli@3 init`
- فحص مستودع عام مباشرة: `npx -y @codepulse-oss/cli@3 scan https://github.com/owner/repo --mode fast`
- فتح استوديو الويب: `npx -y @codepulse-oss/cli@3 ui`

</details>

---

## قوالب جاهزة لملف `.codepulse.yml` وتكامل حزم التوزيع وإضافة VS Code

<details>
<summary><strong>4 قوالب جاهزة حسب نوع المشروع + تفاصيل التثبيت والتكامل ثنائي الاتجاه مع المحرر</strong></summary>

### 1. قوالب `.codepulse.yml` الجاهزة للنسخ

#### قالب أ: تطبيق ويب معياري (`routes -> services -> db`)
</div>

```yaml
privacy_firewall: true
attribution:
  enabled: true
  show_token_savings: true
  repo_url: "https://github.com/ymorningstar/CodePulse"
architecture:
  forbidCircular: true
  rules:
    - name: enforce-service-layer
      from: "src/routes/**"
      to: "src/db/**"
      message: "يمنع استدعاء وحدات db مباشرة من routes؛ استخدم طبقة services."
```

<div dir="rtl">

#### قالب ب: واجهات Front-End / UI منفصلة عن خادم API
</div>

```yaml
privacy_firewall: true
architecture:
  forbidCircular: true
  rules:
    - name: isolate-ui-from-server
      from: "apps/web/src/ui/**"
      to: "packages/core/src/db/**"
      message: "يجب ألا تستورد مكونات الواجهة طبقات قاعدة البيانات مباشرة."
```

<div dir="rtl">

### 2. تكامل إضافة VS Code & Cursor ثنائي الاتجاه
1. **من المحرر إلى Cockpit (`codepulse://`):** يضيف امتداد [`extensions/vscode-codepulse`](./extensions/vscode-codepulse) أوامر في Command Palette لعرض التشخيصات وفتح الملف أو النتيجة مباشرة في تطبيق سطح المكتب عبر بروتوكول `codepulse://`.
2. **من Cockpit إلى المحرر:** داخل نافذة **Split Diff Viewer**، انقر على زر **`Open in VS Code`** أو **`Open in Cursor`** للقفز الفوري إلى نفس الملف والسطر بدقة عالية.
3. **إعداد المراقب الصامت لملفاتي:** يمكنك تثبيت `codepulse hook install` ليبقى الفحص المحلي ذو الصفر توكن يعمل في الخلفية عند كل `git commit`.

### 3. ملخص قنوات التثبيت عبر أنظمة التشغيل

| النظام | الحزم الرسمية المتاحة | مدير الحزم المدعوم |
| --- | --- | --- |
| **Windows (`x64`)** | `CodePulse-Setup-3.1.4-x64.exe` · `CodePulse-Portable-3.1.4-x64.exe` | **Scoop** · **WinGet (`CodePulse.CodePulse`)** |
| **macOS (`arm64` / `x64`)** | `CodePulse-3.1.4-arm64.dmg` · `CodePulse-3.1.4-x64.dmg` · `.zip` | **Homebrew Cask (`codepulse.rb`)** |
| **Linux (`x64`)** | `.AppImage` · `.deb` · `.rpm` · `.tar.gz` | **apt** · **dnf** · **AppImage** |
| **Node CLI / SaaS** | `@codepulse-oss/cli@3` · `ghcr.io/ymorningstar/codepulse:3.1.4` | **npm / npx** · **Docker Compose** |

### 4. التغطية الكاملة لاختبارات التغييرات (`LCOV`) وتفاصيل التوليد التلقائي للاختبارات
- عند وجود ملف `coverage/lcov.info`، يربط CodePulse كل سطر مضاف أو معدل في الـ Diff بتقرير التغطية الفعلي ويحسب `patchCoveragePercent` بدقة.
- يمكن للنقر على زر **Generate Unit Tests** داخل أي نتيجة أمنية أو برمجية، أو استدعاء أداة MCP `generate_unit_tests`، إنشاء ملف اختبار جديد جاهز للتشغيل حسب بيئتك (`node:test`, Vitest, Jest, Pytest, `testing.T`) مع حماية كاملة من الكتابة فوق ملفات أخرى عبر فحص المسارات الصارم.

</details>

---

## ملخص أرقام الجودة والأداء الموثقة في `v3.1.4`

<details>
<summary><strong>أبرز المقاييس الهندسية التي يضمنها خط CI التلقائي</strong></summary>

| المؤشر الهندسي | القيمة الموثقة | التحقق الآلي |
| --- | :---: | --- |
| **دقة اكتشاف ثغرات CVE العامة** | **100.0% F1** (`FP: 0`, `FN: 0`) | `npm run benchmark:public` (`28` حالة شاملة لـ OWASP Juice Shop) |
| **دقة مجموعة AACR** | **95.7% F1** | `npm run benchmark` (توفير **94%** من التوكنز) |
| **عدد لغات WASM المدمجة محلياً** | **36 لغة** | `all-wasm-languages.test.ts` (بلا اعتماديات شبكة) |
| **عدد أدوات MCP المتاحة** | **17 أداة** | `packages/mcp` (دعم `stdio` وStreamable HTTP `/mcp`) |
| **منصات التطوير المدعومة للتثبيت التلقائي** | **9 منصات** | Antigravity، Claude Code، Cursor، Codex، Windsurf، OpenCode، Gemini CLI، Copilot CLI، Zed |
| **سمات الواجهة ولغات العرض** | **10 سمات · 4 لغات** | `EN` / `ES` / `AR` (RTL كامل بخط Cairo) / `FR` عبر Playwright E2E |
| **حزم npm المنشورة** | **6 حزم** | `core`, `github`, `mcp`, `mcp-client-sdk` (`MIT`), `web`, `cli` |
| **ثغرات الاعتماديات في الإنتاج** | **0** | `npm audit --omit=dev` + مسح `CodeQL` |
| **الامتثال التنظيمي المدمج** | **4 حزم** | `owasp-asvs` · `pci-dss` · `hipaa` · `nca-ecc-gdpr` |
| **أوضاع التحليل المتخصصة** | **9 + استوديو** | `comprehensive`, `ultrareview`, `debate`, `adversarial`, `security`, `seo-geo`, `deep`, `main_full`, `fast`, `docs` |

### أبرز صلاحيات GitHub App المقترحة (`codepulsebot`)
- `pull_requests: write` — لنشر المراجعات والتعليقات الدلالية بعد موافقتك.
- `checks: write` — لإنشاء تقارير Check Runs مع تنبيهات الأسطر وبوابة الدمج.
- `contents: read` — لقراءة الشيفرة وفحص الفروقات محلياً دون تعديل خارجي.

</details>

---

## آلية المناظرة الثنائية (`debate`) ومعايير التحقق من المخرجات

<details>
<summary><strong>كيف تتكامل أدوار الباحث والمشكك ومدقق الموضع مع المرحلة 4 (Agent-2)</strong></summary>

1. **الباحث الأولي (`Finder`):** يفحص الحزم الدلالية ذات الأولوية وفق خريطة `PageRank` ويرصد مواطن الخطر المحتملة بدقة.
2. **الخصم المشكك (`Skeptic`):** يتحدى الفرضية بحثاً عن مرشحات تعقيم مسبقة أو حواجز أمنية في ملفات أخرى لتصفية الضجيج.
3. **مدقق التموضع (`Position-Drift Validator`):** يتحقق حتمياً من مطابقة مسار الملف وأرقام الأسطر على القرص ويمنع تكرار البلاغات المتداخلة.
4. **المرحلة 4 (`Agent-2` المزوّد بالأدوات):** يفتح الملفات ويستعلم المستدعين فعلياً قبل منح شارة **`✓ Verified by Agent-2`** أو رفض التنبيه الكاذب تلقائياً.
5. **المخرجات المحصنة:** أي بلاغ مجتاز يحصل على درجة خطورة `critical`/`high`/`medium`/`low`، درجة ثقة، مسار استدعاء، وتوصية إصلاح قابلة للتطبيق المعزول.

</details>

---

## الأسئلة الشائعة (FAQ) وحل المشكلات

<details>
<summary><strong>1. لماذا كان الفحص الشامل يتوقف مبكراً في الإصدارات الأقدم وكيف تم إصلاحه؟</strong></summary>

في **`v3.1.4`**، تمت إزالة حد الاقتطاع الصامت عند 8 ملفات داخل الشرائح، وإضافة منع استخدام نتائج وضع `fast` الخالية من الذكاء لتجاوز تدقيق AI، مع ضبط **Max Tokens Per Job = `0`** ليمنح النظام ميزانية ديناميكية **`250,000+` توكن** تلقائياً.

</details>

<details>
<summary><strong>2. هل يمكنني تشغيل CodePulse دون اتصال بالإنترنت نهائياً؟</strong></summary>

نعم. واجهة سطح المكتب والويب تدمج جميع الخطوط (`Cairo` و`Plus Jakarta Sans` و`JetBrains Mono`)، ومكتبات العرض (`@pierre/diffs` و`Shiki` و`Monaco` و`ECharts` و`Mermaid`)، وجميع **36 لغة WASM** محلياً دون أي CDN. استخدم وضع `Fast` أو `Ollama`.

</details>

<details>
<summary><strong>3. كيف أحافظ على بياناتي عند إلغاء تثبيت البرنامج على ويندوز؟</strong></summary>

يتضمن مثبت NSIS مربع اختيار **`Local User Data`** **غير محدد افتراضياً** للحفاظ على المفاتيح المشفرة وقاعدة البيانات في `%APPDATA%\CodePulse` و`%USERPROFILE%\.codepulse` عند الترقية.

</details>

<details>
<summary><strong>4. كيف أفتح التطبيق على macOS عند ظهور تنبيه Gatekeeper؟</strong></summary>

انقر بزر الفأرة الأيمن على `CodePulse.app` ← **فتح (Open)**، أو نفّذ في الطرفية: `xattr -cr /Applications/CodePulse.app`.

</details>

---

## واجهة العمودين الهادئة و20 ثيماً احترافياً واختصارات لوحة المفاتيح (`v3.1.5`)

يعيد إصدار **CodePulse `v3.1.5`** تنظيم بيئة العمل إلى **تصميم هادئ من عمودين** يضاهي Linear وCursor مع إبقاء جميع المحركات والأزرار متاحة دون أي حذف:

- **شريط جانبي قابل للطي بعرض `248px` (`Ctrl+B`):** يضم مبدّل المستودعات وقائمة **`+ Connect ▾`** (مجلد محلي، GitHub، GitLab/Bitbucket، رابط Git/PR عام، فحص رابط موقع حي، فتح تقرير محفوظ، السحب والإفلات)، و8 تبويبات عمودية (`Ctrl+1..8`) وقائمة المهام الهادئة.
- **مساحة عمل مركزية واسعة:** شريط سياق علوي (`Full Spectrum Audit`، `Review Local`، `Scan Live URL`، درج `+ Scan Options ▾`، وضع التركيز `Zen Focus`، ودرج `AI Assistant`).
- **درج المساعد الذكي القابل للإخفاء (`Ctrl+L`) ووضع التركيز الكامل `Zen Focus` (`Ctrl+Shift+Z` / `Esc`).**
- **20 ثيماً متكاملاً (`All / Dark / Light` في شبكة `4×5`):** مع تزامن تلوين الكود عبر **Shiki**، أبرزها **Sakura Pink 🌸** الداكن و**Blush Rose Light 🌷** الفاتح، بالإضافة إلى **Catppuccin** و**Gruvbox** و**Synthwave** و**Oceanic** و**Forest** و**Crimson** و**Solarized Day** و**High-Contrast OLED**.

## استوديو `SEO, GEO & Page Vitals` المزدوج (`Ctrl+5`)

1. **فحص المواقع الحية وخرائط Sitemap (دون الحاجة لربط مستودع):** يقيس إلزامياً مؤشرات **Core Web Vitals لسطح المكتب (`1440×900`) والجوال (`390×844`)** (`LCP`، `CLS`، `INP/TBT`، `FCP`، `TTFB`، حجم الموارد بالكيلوبايت، وعمق DOM)، ومصفوفة **8 روبوتات ذكاء اصطناعي** (`GPTBot`، `ClaudeBot`، `PerplexityBot`، وغيرها)، وفارق **SSR vs Hydrated DOM**، مع حماية صارمة ضد SSRF (`validateSafeLiveAuditUrl`) وحفظ السجل في SQLite.
2. **فحص الكود المصدري لمحركات البحث والذكاء التوليدي:** فحص `CP-SEO-*` و`CP-GEO-*` مع أزرار نسخ سريعة لملفات `robots.txt` و`sitemap.xml` و`llms.txt` و`JSON-LD`.

## 7 ميزات إنتاجية احترافية والنسخ الاحتياطي وقوائم Desktop الكاملة (`v3.1.5`)

1. **تصدير تقارير `.html` تفاعلية بدون إنترنت:** مشاركة نتائج الفحص أو مؤشرات Page Vitals في ملف واحد نظيف.
2. **الاكتشاف التلقائي للنماذج المحلية:** فحص `Ollama` (`11434`) و`LM Studio` (`1234`) بنقرة واحدة من الإعدادات.
3. **وضع المراقبة `Watch Mode` (`1.5s`) والفحوصات الدورية المجدولة:** من تبويب **Rules & Git Hooks**.
4. **طبيب CI (`CI Medic`):** تحليل سجلات GitHub Actions الفاشلة على طلبات الدمج واقتراح الإصلاح الفوري.
5. **مدير الاستثناءات البصري `.codepulseignore`:** إدارة الأنماط عبر شارات قابلة للإزالة ومحرر مباشر.
6. **زر `؟ اشرح ببساطة` (`Explain Simply`) بـ 4 لغات:** شرح مبسط لكل ثغرة وتأثيرها وطريقة إصلاحها داخل عارض الفروقات.
7. **النسخ الاحتياطي والاستعادة الآمنة (دون تصدير المفاتيح) + قوائم Electron الأصلية + فتح التقارير المحفوظة (`Ctrl+Shift+O`):** شريط قوائم كامل، إشعارات سطح المكتب مع خيار الكتم، وتسريع بناء الإصدارات إلى ~6–9 دقائق.

---

## الدليل الموسوعي الكامل للإصدار `v3.1.7`

### 1. مصفوفة الـ 15 مزوّد ذكاء اصطناعي والخزنة المشفّرة والاكتشاف المحلي

| المعرّف | المزوّد | النموذج الافتراضي | متغير المفتاح / الخزنة | عنوان Base URL | المجانية والعمل دون إنترنت |
| --- | --- | --- | --- | --- | --- |
| `pollinations-free` | **Pollinations.ai (مجاني مدمج)** | `openai-fast` | لا يلزم مفتاح API | `https://text.pollinations.ai` | مجاني بدون مفتاح (`PrivacyFirewall` مقفول ON) |
| `gemini` | **Google Gemini** | `gemini-2.5-pro` | `GEMINI_API_KEY` | Google Gemini API | يتوفر مستوى مجاني عبر AI Studio |
| `openai` | **OpenAI** | `gpt-4.1` | `OPENAI_API_KEY` | `https://api.openai.com/v1` | BYOK مدفوع حسب الاستخدام |
| `anthropic` | **Anthropic Claude** | `claude-sonnet-4-20250514` | `ANTHROPIC_API_KEY` | `https://api.anthropic.com/v1` | BYOK |
| `groq` | **Groq (LPU فائق السرعة)** | `llama-3.3-70b-versatile` | `GROQ_API_KEY` | `https://api.groq.com/openai/v1` | يتوفر مستوى مطوّر مجاني |
| `cerebras` | **Cerebras** | `llama-3.3-70b` | `CEREBRAS_API_KEY` | `https://api.cerebras.ai/v1` | يتوفر مستوى مطوّر مجاني |
| `deepseek` | **DeepSeek (Coder / R1)** | `deepseek-chat` | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/v1` | BYOK منخفض التكلفة |
| `mistral` | **Mistral AI / Codestral** | `codestral-latest` | `MISTRAL_API_KEY` | `https://api.mistral.ai/v1` | يتوفر مستوى تجريبي مجاني |
| `xai` | **xAI (Grok)** | `grok-3-beta` | `XAI_API_KEY` | `https://api.x.ai/v1` | BYOK |
| `together` | **Together AI** | `Qwen/Qwen2.5-Coder-32B-Instruct` | `TOGETHER_API_KEY` | `https://api.together.xyz/v1` | BYOK |
| `github-models` | **GitHub Models** | `gpt-4.1` | `GITHUB_TOKEN` | `https://models.inference.ai.azure.com` | حصة مجانية مضمّنة مع حساب GitHub |
| `openrouter` | **OpenRouter** | `anthropic/claude-sonnet-4` | `OPENROUTER_API_KEY` | `https://openrouter.ai/api/v1` | يدعم نماذج `:free` المجانية |
| `ollama` | **Ollama (محلي)** | `qwen2.5-coder:14b` | لا يلزم | `http://127.0.0.1:11434/v1` | **محلي معزول 100% (`$0`)** |
| `lmstudio` | **LM Studio (محلي)** | `local-model` | لا يلزم | `http://127.0.0.1:1234/v1` | **محلي معزول 100% (`$0`)** |
| `openai-compatible` | **خادم محلي (`llama.cpp` / `Jan.ai`)** | `gpt-4o-mini` | اختياري محلياً | `:8080/v1` · `:1337/v1` | **محلي على الجهاز أو LAN** |

- **عزل الأسرار التام:** يُخزَّن كل مفتاح لكل ملف مسمّى (`CODEPULSE_PROFILE_<ID>_KEY`) وترويساته المشفّرة عبر **Windows DPAPI / macOS Keychain / Linux libsecret** ولا يدخل قاعدة SQLite أو ملفات Git أبداً.

---

### 2. الـ 7 واجهات استخبارات عامة مجانية (مخبأة 24 ساعة في `api_cache`)

| المصدر | الواجهة البرمجية | البيانات المرسلة فقط | الظهور في الواجهة والتقارير |
| --- | --- | --- | --- |
| **Google OSV** | `api.osv.dev/v1/querybatch` | اسم الحزمة وإصدارها من ملفات القفل | مجموعة `cves` والتدقيق الشامل وSARIF |
| **FIRST.org EPSS** | `api.first.org/data/v1/epss` | حتى `60` معرف `CVE` في الدفعة | شارة `EPSS XX.X%` واحتمالية الاستغلال |
| **CISA KEV** | `cisa.gov/.../known_exploited_vulnerabilities.json` | لا تُرسل أي بيانات مستخدم | شارة **`CISA KEV`** الحمراء وترقية إلى `critical` |
| **`CVE.org` الرسمي** | `cveawg.mitre.org/api/cve/<CVE>` | معرف CVE واحد عند النقر | نافذة `#cveDetailModal` لعرض CVSS وCWE والمراجع |
| **Google `deps.dev`** | `api.deps.dev/v3alpha/systems/...` | حتى `12` تبعية من SBOM | جدول موثوقية سلسلة الإمداد وحالة التبعيات المهجورة |
| **OpenSSF Scorecard** | `api.securityscorecards.dev/projects/github.com/...` | اسم `owner/repo` العام فقط | تقييم **`0.0–10.0`** وتفاصيل الفحوصات الأمنية |
| **Google DoH + RDAP + W3C Nu** | `dns.google` · `rdap.org` · `validator.w3.org/nu/` | النطاق العام لهدف `--live-url` *(يتجاهل `localhost`)* | فحص `SPF`/`DMARC`/`CAA`/`IPv6` وتنبيه انتهاء النطاق **`<30 يوماً`** |

> عند تفعيل **Strict Air-Gap Mode**، تتوقف جميع الطلبات السحابية والخارجية فوراً مع السماح فقط للخوادم المحلية (`127.0.0.1` وLAN).

---

### 3. دليل الإعدادات الموسّع والتحقق الأمني لتثبيت ويندوز (SmartScreen / SHA-256 / SLSA / VirusTotal)

```powershell
# التحقق عبر PowerShell من البصمة الرقمية SHA-256 أمام ملف SHA256SUMS.txt الرسمي:
Get-FileHash .\CodePulse-Setup-3.1.7-x64.exe -Algorithm SHA256
```

```bash
# التحقق على macOS / Linux + شهادة SLSA Build Provenance الرسمية عبر GitHub OIDC:
sha256sum -c SHA256SUMS.txt --ignore-missing
gh attestation verify .\CodePulse-Setup-3.1.7-x64.exe --owner ymorningstar
```

---

### 4. المرجع التفصيلي الكامل: الـ 17 أداة MCP وواجهات REST والأوامر والمتغيرات والأسئلة المتكررة

<details>
<summary><strong>انقر لعرض الكتالوج الكامل لأدوات MCP (17) ونقاط HTTP واختصارات لوحة المفاتيح ومتغيرات البيئة</strong></summary>

#### كتالوج أدوات MCP الـ 17 (عبر Stdio و`/mcp` HTTP)

| # | اسم الأداة | الفئة | المدخلات الرئيسية | التكلفة والعمل دون إنترنت |
| --- | --- | --- | --- | --- |
| **1** | `codepulse_list_repos` | مساحات العمل | *(بدون)* | `0` توكن · محلي بالكامل |
| **2** | `codepulse_index_repo` | رسم AST | `repoPath` | `0` توكن · عبر **36 لغة WASM** |
| **3** | `codepulse_run_scan` | محرك التدقيق | `repoId \| url`, `target`, `mode` | `0` في `fast`، وحسب المزود في المتقدم |
| **4** | `codepulse_get_job` | حالة المهام | `jobId` + مرشحات الخطورة | `0` توكن · مخبأ في SQLite |
| **5** | `codepulse_blast_radius` | نطاق التأثير | `repoId`, `file`, `symbol?` | `0` توكن · مستدعي AST و`PageRank` |
| **6** | `codepulse_explain_finding` | الشرح المبسط | `findingId`, `lang` (`en/es/ar/fr`) | `0` توكن · شرح عملي وإصلاح CWE |
| **7** | `codepulse_autofix_worktree` | الإصلاح الآلي | `findingId` | فرع `git worktree` معزول |
| **8** | `codepulse_revalidate_fixes` | إعادة التحقق | `repoId`, `findingIds[]` | فحص حتمي بعد التعديل |
| **9** | `codepulse_generate_tests` | توليد الاختبارات | `repoId`, `file \| findingId` | متوافق مع إطار الاختبار |
| **10** | `codepulse_sbom_export` | سلسلة الإمداد | `repoId`, `format` (`cyclonedx \| spdx`) | `0` توكن · + `deps.dev` / Scorecard |
| **11** | `codepulse_iac_secrets_scan` | السحابة والتاريخ | `repoId`, `includeHistory` | `0` توكن · `155+` قاعدة أسرار |
| **12** | `codepulse_seo_geo_audit` | الظهور والأداء | `repoId \| liveUrl`, `crawlSitemap` | CWV سطح المكتب/الجوال + DoH + RDAP |
| **13** | `codepulse_ast_grep` | قواعد AST | `repoId`, `pattern`, `fix?` | `0` توكن · مطابقة وإعادة كتابة هيكلية |
| **14** | `codepulse_context_pack` | ضغط السياق | `repoId`, `format` | `0` توكن · ضغط يفوق 80% |
| **15** | `codepulse_generate_docs` | التوثيق | `repoId` | Mermaid + API + ERD + RBAC |
| **16** | `codepulse_telemetry_stats` | الإحصاءات | *(بدون)* | معاينة فورية (صفر كود أو مسارات) |
| **17** | `codepulse_contribute_pr_draft` | مساهمة OSS | `repoId`, `findingIds[]` | مسودة جافة بموافقة بشرية كاملة |

#### اختصارات لوحة المفاتيح ونقاط واجهة HTTP (`127.0.0.1:4310`)

| الاختصار / المسار | الوظيفة | الوصف |
| --- | --- | --- |
| `Ctrl+1..8` / `Ctrl+K` / `Ctrl+L` | التبويبات · الأوامر · المساعد | التنقل وتبديل ملف الذكاء الاصطناعي بنقرة |
| `Ctrl+Shift+Z` / `Ctrl+Shift+O` / `Ctrl+,` | وضع Zen · فتح تقرير · الإعدادات | تركيز كامل وقراءة التقارير المحفوظة |
| `GET /api/health` | صحة النظام والملف النشط | المزوّد، النموذج، Air-Gap وحالة GitHub |
| `GET/POST /api/ai/profiles` · `/activate` | خزنة الملفات المتعددة | إنشاء وتفعيل وتعديل وحذف الملفات |
| `POST /api/settings/detect-local-models` | الاكتشاف المحلي | فحص المنافذ `:11434` و`:1234` و`:8080` و`:1337` |
| `GET /api/storage/health` · `POST /vacuum` · `/prune` | صحة SQLite | حجم القاعدة وWAL والضغط وتنظيف المهام |
| `GET /api/threat-intel/cve/:cveId` | سجل `CVE.org` الرسمي | درجات CVSS وCWE والمراجع المخبأة 24 ساعة |
| `GET /api/supply-chain/:repoId` | تقييم OpenSSF و`deps.dev` | سلامة المكتبات والاعتماديات |
| `POST /api/seo-geo/live` | الفحص الحي للمواقع | Vitals و8 روبوتات وDoH وRDAP وW3C |

#### متغيرات البيئة والأوامر الأساسية للتشغيل

| المتغير | مثال | الوظيفة |
| --- | --- | --- |
| `CODEPULSE_AI_PROVIDER` / `CODEPULSE_AI_MODEL` | `ollama` / `qwen2.5-coder:14b` | اختيار المزوّد والنموذج النشط |
| `CODEPULSE_AI_API_KEY` / `CODEPULSE_AI_BASE_URL` | `http://127.0.0.1:11434/v1` | المفتاح الافتراضي أو رابط الخادم المحلي |
| `CODEPULSE_PRIVACY_FIREWALL` | `true` | تنقيح الأسرار والرموز والعناوين قبل الإرسال |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `DEEPSEEK_API_KEY`, `MISTRAL_API_KEY`, `XAI_API_KEY`, `TOGETHER_API_KEY`, `OPENROUTER_API_KEY`, `GITHUB_TOKEN` | *(سري)* | مفاتيح خاصة بكل مزوّد (مشفرة عبر DPAPI/Keychain) |
| `CODEPULSE_FALLBACK_PROVIDER` / `CODEPULSE_FALLBACK_MODEL` | `ollama` / `qwen2.5-coder:14b` | التبديل التلقائي عند تجاوز الحد `429` |
| `CODEPULSE_AUTH_TOKEN`, `CODEPULSE_DB_PATH`, `CODEPULSE_EXPORT_ROOT` | — | رمز الوصول عن بُعد ومسار قاعدة البيانات |

```bash
codepulse scan --repo . --target main_full --mode comprehensive --sarif codepulse.sarif
codepulse scan https://github.com/owner/repo/pull/123 --mode debate --estimate
codepulse seo-geo --live-url https://example.com --crawl-sitemap --html seo.html
codepulse doctor
```

| رمز الخروج / الخطأ | المعنى | الإجراء المقترح |
| --- | --- | --- |
| `0` / `1` | `0` نجاح نظيف؛ `1` حظر بوابة الدمج لوجود ثغرات حرجة | راجع النتائج في Split Diff أو نفّذ Worktree Auto-Fix |
| `AIR_GAP_BLOCKED` | تم حظر اتصال خارجي بسبب تفعيل `Strict Air-Gap Mode` | استخدم خادم `127.0.0.1` المحلي أو عطّل Air-Gap |
| `POLLINATIONS_CONSENT_REQUIRED` | يلزم تأكيد إقرار الخصوصية قبل استخدام `pollinations-free` | فعّل مربع الموافقة في إعدادات الذكاء الاصطناعي |

</details>

<details>
<summary><strong>انقر لعرض معمارية الحزم والـ 36 لغة WASM ومعايير الأداء وحزم الامتثال وقنوات التثبيت</strong></summary>

#### خريطة حزم المشروع (`Monorepo Workspaces`)

| الحزمة / المسار | اسم الحزمة في npm | الرخصة | الوظائف الرئيسية |
| --- | --- | --- | --- |
| `packages/core` | `@codepulse-oss/core` | `AGPL-3.0-only` | مفهرس AST لـ `36` لغة WASM، مسار المراجعة من 4 مراحل + Agent-2، عميل الذكاء الاصطناعي لـ `15` مزوّداً، `PrivacyFirewall`، فحص `OSV` و`EPSS` و`KEV` و`CVE.org` و`deps.dev` و`OpenSSF Scorecard` و`DoH/RDAP/W3C`، فحص SEO/GEO/CWV، إصلاح Worktree الآلي وقاعدة SQLite WAL |
| `packages/github` | `@codepulse-oss/github` | `AGPL-3.0-only` | تكامل GitHub Device Flow و`CodePulsebot`، محوّلات GitLab وBitbucket، تحليل الروابط العامة الآمن `parsePublicRepoInput`، طبيب CI، ونموذج المساهمة البشرية عبر Fork وPR |
| `packages/mcp` | `@codepulse-oss/mcp` | `AGPL-3.0-only` | خادم MCP يقدّم `17` أداة عبر `Stdio` و`/mcp` HTTP مع التحقق عبر Zod وطابور المهام المتوازي |
| `packages/mcp-client-sdk` | `@codepulse-oss/mcp-client-sdk` | `MIT` | مكتبة TypeScript/ESM خفيفة لدمج CodePulse برمجياً في الوكلاء |
| `packages/cli` | `@codepulse-oss/cli` | `AGPL-3.0-only` | أداة الطرفية `codepulse` (`scan`, `seo-geo`, `sbom`, `hook`, `doctor`, `mcp`, `audit`) مع بوابة CI |
| `apps/web` | `@codepulse-oss/web` | `AGPL-3.0-only` | خادم Fastify وواجهة العمودين الهادئة (`@pierre/diffs`, `Shiki`, `Monaco`, `ECharts`, `@xterm/xterm`, `20` ثيماً، `4` لغات مع RTL كامل) |
| `apps/desktop` | `@codepulse-oss/desktop` | `AGPL-3.0-only` | تطبيق Electron `45.x` محصّن (`sandbox: true`، خزنة DPAPI/Keychain، شريط النظام، قوائم OS وروابط `codepulse://`) |
| `extensions/vscode-codepulse` | `codepulse-oss` | `AGPL-3.0-only` | إضافة VS Code وCursor للتنبيهات الفورية والفتح المباشر |
| `infra/telemetry-worker` | `@codepulse/telemetry-worker` | `AGPL-3.0-only` | خادم Cloudflare Worker + D1 اختياري يرفض أي بيانات تعريفية PII |

#### اللغات الـ 36 المدعومة محلياً عبر Tree-sitter WASM (دون اتصال بالإنترنت)

- **لغات الأنظمة والمترجمة:** `c`، `cpp`، `rust`، `go`، `zig`، `c_sharp`، `java`، `kotlin`، `scala`، `swift`، `objc`، `dart`
- **الويب والبرمجة النصية:** `typescript`، `tsx`، `javascript`، `python`، `ruby`، `php`، `lua`، `elixir`، `ocaml`، `elm`، `haskell`، `clojure`
- **التكوين والبنية السحابية والبيانات:** `html`، `css`، `json`، `yaml`، `toml`، `bash`، `powershell`، `dockerfile`، `hcl` (Terraform)، `sql`، `markdown`، `graphql`

#### حدود التقييم المعتمدة لمؤشرات الويب (Core Web Vitals) وجودة النطاق

| المؤشر / الإشارة | النطاق / العرض | ممتاز (أخضر) | يحتاج تحسين (برتقالي) | حرج / تنبيه (أحمر) |
| --- | --- | --- | --- | --- |
| **أكبر رسم للمحتوى (`LCP`)** | سطح المكتب (`1440×900`) والجوال (`390×844`) | `<= 2500 ms` | `2501–4000 ms` | `> 4000 ms` (`CP-LIVE-SLOW-LCP`) |
| **انزياح التخطيط التراكمي (`CLS`)** | سطح المكتب والجوال | `<= 0.10` | `0.11–0.25` | `> 0.25` (`CP-LIVE-HIGH-CLS`) |
| **الاستجابة التفاعلية (`INP / TBT`)** | سطح المكتب والجوال | `<= 200 ms` | `201–500 ms` | `> 500 ms` (`CP-LIVE-HIGH-TBT`) |
| **أول رسم (`FCP`) وزمن الاستجابة (`TTFB`)** | الصفحة الرئيسية | `<= 1800 / <= 800 ms` | `<= 3000 / <= 1800 ms` | `> 3000 / > 1800 ms` |
| **نسبة ظهور النص قبل JavaScript (`SSR`)** | HTML الأصلي مقابل DOM الكامل | `>= 70%` | `35%–69%` | `< 35%` (مخاطرة أرشفة CSR) |
| **صلاحية النطاق (`RDAP.org`)** | النطاقات العامة فقط | `>= 30 يوماً` | — | `< 30 يوماً` (`CP-DOMAIN-EXPIRY`) |
| **أمان DNS (`Google DoH`)** | النطاقات العامة فقط | `SPF` + `DMARC` + `CAA` | جزئي | نقص `DMARC` (`CP-DNS-SECURITY`) |

#### حزم الامتثال الأمني وقنوات التثبيت متعددة المنصات

| المعيار / القناة | الفحوصات المربوطة | الاستخدام النموذجي |
| --- | --- | --- |
| **OWASP ASVS v4 / PCI-DSS v4** | SQLi وXSS وSSRF وPath Traversal والانحراف الحسابي للمدفوعات و155+ نمط أسرار | أنظمة الويب والخدمات المالية |
| **HIPAA / الضوابط السعودية NCA ECC / GDPR** | تتبع تدفقات `PHI` و`PII` الحساسة، مصفوفة الصلاحيات RBAC، ووضع العزل Air-Gap | الرعاية الصحية والقطاع الحكومي والامتثال الأوروبي |
| **تثبيت سطح المكتب (ويندوز/ماك/لينكس)** | `CodePulse-Setup-3.1.7-x64.exe`, `.Portable.exe`, `winGet`, `Scoop`, `Homebrew` (`.dmg`), `.AppImage`, `.deb`, `.rpm` | أجهزة المطورين مع التشفير المحلي للمفاتيح |
| **CLI وDocker GHCR وVS Code** | `npx @codepulse-oss/cli`, `ghcr.io/ymorningstar/codepulse:latest`, [`vscode-codepulse`](./extensions/vscode-codepulse) | خطوط CI/CD والاستضافة الذاتية |

#### مخطط عمل مسار التحليل المترابط من 4 مراحل

```text
  ملفات المشروع ──▶ المرحلة 0: الفحص الحتمي المجاني (0 Tokens)
                      ├─ 36 لغة Tree-sitter WASM ← بناء رسم الاستدعاءات وخريطة PageRank
                      ├─ فحص 155+ نمط أسرار + السجل التاريخي للالتزامات Git Time-Machine
                      ├─ قواعد @ast-grep/napi + oxlint + فحص البنية IaC + الكود الميت Knip
                      └─ قراءة ملفات الحزم ← Google OSV ← أولوية FIRST EPSS + CISA KEV
                             │
                             ▼
                    المرحلتان 1 و2: تقسيم ديناميكي بحسب الميزانية (~28–45 KB) + Drift Radar
                      └─ محرك BYOK عبر 15 مزوّداً مع جدار الخصوصية PrivacyFirewall والنقاش المزدوج
                             │
                             ▼
                    المرحلة 3: الوكيل المحقّق المستقل Agent-2
                      └─ يفحص الأسطر والمستدعين الفعليين وتغطية الاختبارات ويصنّف النتائج بدقة
```

</details>

<details>
<summary><strong>الأسئلة الشائعة المتقدمة (`v3.1.7`: Pollinations وAir-Gap وVACUUM وتسريع GPU)</strong></summary>

1. **ما الضمانات عند اختيار `Pollinations.ai` بدون مفتاح؟** يقوم CodePulse تلقائياً بقفل `PrivacyFirewall` وتنقيح الأسرار وإخفاء مسارات الجهاز (`C:\Users\...` و`/home/...`) مع إقرار صريح لمرة واحدة. يُنصح للمشاريع المغلقة الحساسة باستخدام `Ollama` المحلي أو مفتاحك الخاص.
2. **كيف أقلّص حجم `codepulse.db` بعد مئات الفحوصات؟** من **الإعدادات ← المحرك والتخزين وسطح المكتب** اضغط **`تنظيف المهام القديمة (>50)`** ثم **`تحسين قاعدة البيانات (VACUUM)`** لضغط الجداول وحذف الكاش المنتهي فوراً.
3. **هل يحظر `Strict Air-Gap Mode` طلبات OSV وEPSS وKEV وDoH؟** نعم، يوقف جميع الاتصالات الخارجية مع السماح فقط للخوادم المحلية (`127.0.0.1` وشبكة LAN الخاصة) والنتائج المخبأة مسبقاً.
4. **كيف أعطّل تسريع بطاقة الرسوميات GPU في بيئات سطح المكتب البعيد RDP؟** ألغِ تفعيل *Enable Chromium GPU Hardware Acceleration* من إعدادات المحرك وسطح المكتب ثم أعد تشغيل التطبيق ليتم استدعاء `app.disableHardwareAcceleration()` مبكراً.
5. **لماذا يتخطى فحص الروابط المحلية (`localhost:3000`) استعلامات DoH وRDAP؟** استعلامات DNS وRDAP العامة مخصصة للنطاقات المنشورة على الإنترنت، بينما يستمر فحص الأداء الكامل Desktop وMobile Core Web Vitals وWCAG وrobots/sitemap على الخادم المحلي بدقة كاملة.
6. **كيف أتحقق من أصالة ملفات التثبيت على ويندوز رغم تحذير SmartScreen للمشاريع المفتوحة؟** قارن البصمة الرقمية عبر `Get-FileHash .\CodePulse-Setup-3.1.7-x64.exe -Algorithm SHA256` مع `SHA256SUMS.txt` وتحقق من شهادة `gh attestation verify` ورابط فحص **VirusTotal API v3**.
7. **هل يمكن الجمع بين النماذج المحلية السريعة والنماذج السحابية المتقدمة؟** نعم، أنشئ ملفاً محلياً عبر `Ollama` وآخر سحابياً عبر `Gemini` أو `Anthropic` في خزنة الملفات وبدّل بينهما بنقرة واحدة من درج المساعد `Ctrl+L` أو فعّل المزوّد الاحتياطي التلقائي Fallback.

</details>

### 5. الدليل الشامل للإعدادات والـ 20 ثيماً وقائمة حزم الإصدار والتحقق غير المتصل

<details>
<summary><strong>انقر لعرض جدول الإعدادات الـ 7 أقسام، والـ 20 ثيماً، وجدول الموارد المدمجة وحزم التوزيع</strong></summary>

#### دليل أقسام الإعدادات المتقدمة (`Ctrl+,` مع البحث الفوري واستعادة الافتراضي)

| قسم الإعدادات | مفاتيح الحفظ | الخيارات والتحكمات |
| --- | --- | --- |
| **المظهر واللغة (`General`)** | `ui.*`, `diff.*` | اللغة (`EN/ES/AR/FR` مع RTL متكامل)، شبكة الـ **20 ثيماً** (`All/Dark/Light`)، **تحجيم الواجهة (`90%–115%`)**، خط الفروقات (`11–18px`)، عرض المسافات (`2/4/8`)، وضع Diff الافتراضي، أسطر السياق، تقليل الحركة `Reduced Motion`، التفاف الأسطر، وفتح النتائج الحرجة تلقائياً |
| **المحرك والتخزين وسطح المكتب (`Engine & Desktop`)** | `desktop.*`, `scan.maxFileKb`, `repos.autoCleanTemp`, `network.*` | الإغلاق لعلبة النظام أو الخروج، التشغيل التلقائي، كتم الإشعارات، **تعطيل/تفعيل GPU**، العمال المتوازون (`1–16`)، أقصى حجم ملف بالكيلوبايت (`64–10240`)، تنظيف الاستنساخ المؤقت، **صحة SQLite (`VACUUM` + `Prune >50`)**، البروكسي، المهلة (`10–300s`) و**Strict Air-Gap Mode** |
| **التحديثات (`Updates`)** | `desktop.checkUpdatesOnStartup`, `autoDownloadUpdates` | فحص إصدارات GitHub عند التشغيل، تنزيل تلقائي في الخلفية، وشارة `#versionPill` متزامنة الألوان مع تنبيه برتقالي `#f97316` |
| **مزوّدو الذكاء الاصطناعي والملفات (`AI Profiles`)** | `ai.profiles`, `ai.activeProfileId`, `safeStorage` | حفظ/استنساخ/تفعيل/حذف ملفات مشفّرة، **اكتشاف 4 منافذ محلية (`11434/1234/8080/1337`)**، **15 مزوّداً**، إقرار `Pollinations.ai`، النموذج الأساسي والسريع، الحرارة، سقف التوكنز والترويسات المشفرة |
| **GitHub وسياسات الفحص (`Policies`)** | `github.*`, `scan.*`, `audit.compliancePacks` | Device Flow وPAT، الفحص الدوري للـ PRs، محركات SEO/OSV/Radar/Auto-Fix، حزم الامتثال الأربعة و**GitLab / Bitbucket** |
| **الخصوصية والقياس (`Privacy`)** | `ai.privacyFirewall`, `telemetry.optIn` | جدار الخصوصية المحلي، القياس المجهول الاختياري، التصدير/الاستعادة بدون مفاتيح، ومعاينة الحزمة الحية |
| **حول البرنامج والقانون (`Legal`)** | مستندات المستودع المحلية | عارض مباشر دون إنترنت لملفات `TERMS.md` و`PRIVACY.md` و`LICENSE` |

#### الـ 20 ثيماً المصمّمة بعناية (متزامنة مع `Shiki` وشارة `#versionPill`)

| التصنيف | أسماء الثيمات المتاحة في الشبكة `4×5` |
| --- | --- |
| **الثيمات الداكنة (16)** | `Obsidian Dark`، `Midnight Slate`، `Nord Arctic`، `Tokyo Night`، `Emerald Terminal`، `Rosé Pine`، `Dracula Violet`، `Solar Amber`، `Sakura Pink 🌸`، `Catppuccin Mocha`، `Gruvbox Warm`، `Synthwave Night`، `Oceanic Deep`، `Evergreen Moss`، `Crimson Velvet`، `High-Contrast OLED` |
| **الثيمات الفاتحة (4)** | `Clean Light`، `Warm Paper`، `Blush Rose Light 🌷`، `Solarized Day` |

#### مصفوفة التحقق من العمل دون اتصال وحزم التوزيع (`v3.1.7`)

| المنصة / حزمة الموارد | المحتويات المدمجة أو الملفات المنشورة | ضمان الأمان والتحقق |
| --- | --- | --- |
| **الخطوط واللغات والرسوميات المحلية** | `20` ملف خط `.woff2` (`Cairo` + `Plus Jakarta Sans` + `JetBrains Mono`) + `36` ملف WASM + حزم `@pierre/diffs`, `Shiki`, `Monaco`, `ECharts`, `Mermaid` | **0 طلبات CDN خارجية** |
| **مثبتات ويندوز (x64)** | `CodePulse-Setup-3.1.7-x64.exe` (NSIS) · `CodePulse-Portable-3.1.7-x64.exe` · حزمة CLI | `SHA256SUMS.txt` + SLSA v2 + VirusTotal API v3 |
| **ماك (arm64/x64) ولينكس (x64)** | `.dmg` / `.zip` + Homebrew Cask + `.AppImage` + `.deb` + `.rpm` + `.tar.gz` | `SHA256SUMS.txt` + شهادة SLSA الرسمية |
| **موزع الحزم والحاويات (`npm` و`Docker`)** | 6 حزم `@codepulse-oss/*@3.1.7` + صورة `ghcr.io/ymorningstar/codepulse:latest` (`amd64`/`arm64`) | نشر موثّق عبر CI + فحص CodeQL |

</details>

### 6. مقارنة أوضاع الفحص الثمانية، ورادار العقود، والأسرار (`155+`) وفحص السحابة IaC

<details>
<summary><strong>انقر لعرض مقارنة أوضاع الفحص (8 Modes)، عائلات الأسرار الـ 155+، والرادار العابر للطبقات IaC</strong></summary>

#### مقارنة مفصّلة لأوضاع التحليل الثمانية (`launchMode` / `--mode`)

| الوضع | ميزانية التوكنز AI | الوكلاء المنفّذون | المحركات الحتمية المدمجة | متى تستخدمه؟ |
| --- | --- | --- | --- | --- |
| **`comprehensive`** *(موصى به)* | ديناميكي (`250k+` تلقائياً) | **4 مراحل + Agent-2 Verifier** | AST (`36` WASM) + SAST + `155+` سر + Time-Machine + `@ast-grep/napi` + `oxlint` + OSV/EPSS/KEV + IaC + Knip + Radar + SEO/GEO | التدقيق الشامل الكامل قبل الإطلاقات والإصدارات الكبرى |
| **`ultrareview`** | متعدد الجولات الذكية | **Finder + Red-Team + Judge + Agent-2** | جميع المحركات المحلية + تتبع سياق عميق | وحدات الدفع والمصادقة والتشفير الحرجة |
| **`debate`** | معتدل لكل شريحة | **مراجع + مشكّك + قاضٍ** | SAST + تحليل الفروقات AST + Blast Radius + OSV | طلبات السحب اليومية (PRs) بأدنى نسبة إنذارات كاذبة |
| **`adversarial`** | موجّه للاختراق | **مهاجم Red-Team + محقّق** | SAST + تحليل الوصول الخارجي (`external_reachable`) + الأسرار | صيد ثغرات المنطق والتزامن وIDOR |
| **`security`** | مخصص للأمان | **مدقق SAST/CVE + EPSS/KEV** | SAST + `155+` سر + OSV/EPSS/KEV + IaC السحابي | فرز سريع للثغرات الأمنية وتدقيق التبعيات |
| **`seo-geo`** | اختياري (`0` توكنز للروابط الحية) | **Playwright Dual CWV + مستخرج** | قواعد `CP-SEO-*` / `CP-GEO-*` + DoH + RDAP + W3C Nu | الظهور لمحركات البحث والذكاء الاصطناعي وCore Web Vitals |
| **`deep`** | تقسيم ديناميكي بلا بتر | **محلل دلالي + خريطة PageRank** | AST الكامل + التعقيد الدوري + الكود الميت Knip | اكتشاف العقد البرمجية الحرجة والديون الهندسية |
| **`fast`** | **`0` توكنز قطعياً** | بدون AI (محلي 100%) | Tree-sitter AST + SAST + `155+` سر + `@ast-grep/napi` + `oxlint` | خطاف `pre-commit` (`codepulse hook run`) وبيئات CI المجانية |

#### عائلات كشف الأسرار المسرّبة (`155+` نمطاً + Entropy + سجل Git التاريخي)

| فئة الأسرار والمفاتيح | أمثلة الفحص الحتمي |
| --- | --- |
| **مزوّدو السحابة والبنية التحتية** | مفاتيح AWS (`AKIA`/`ASIA`)، حسابات خدمة GCP، أسرار Azure، Cloudflare، DigitalOcean، HashiCorp Vault، حالة Terraform |
| **الذكاء الاصطناعي ومنصات Git والمدفوعات** | OpenAI (`sk-...`)، Anthropic (`sk-ant-...`)، Gemini (`AIza...`)، Groq، DeepSeek، GitHub (`ghp_`/`github_pat_`)، GitLab (`glpat-`)، Slack، Stripe (`sk_live_`) |
| **التشفير وقواعد البيانات** | المفاتيح الخاصة RSA/EC/OpenSSH/PGP PEM، روابط PostgreSQL/MySQL/MongoDB/Redis بكلمات مرور مضمّنة، ورموز JWT |
| **آلة الزمن في Git (`scanGitHistoryForSecrets`)** | فحص تاريخ الالتزامات عبر `git log -p` لاكتشاف المفاتيح التي سُرّبت ثم حُذفت لاحقاً في التعديلات القديمة |

#### الرادار العابر للطبقات (`DB ↔ API ↔ UI`) وأمن السحابة (`IaC`)

| الفاحص | ماذا يكتشف تلقائياً؟ |
| --- | --- |
| **Cross-Layer Contract & Drift Radar** | عدم تطابق حقول قواعد البيانات (SQL/Prisma/Zod) مع نقاط النهاية (Express/Fastify) أو استدعاءات الواجهة الأمامية، ومسارات `/admin` غير المحمية |
| **Reachability & Sensitive Data Matrix** | تتبع مسار الوصول من الإنترنت (`external_reachable`) حتى الدوال الخطرة وتصنيف البيانات تلقائياً (`PII`، `PCI`، `PHI`، `AUTH`) |
| **Cloud IaC Hardening (`iac-scanner.ts`)** | تشغيل حاويات Docker بصلاحيات `root`، غياب بصمة `@sha256:...`، وسوم GitHub Actions غير المثبّتة بـ SHA، ومنافذ `0.0.0.0/0` المفتوحة في Terraform/K8s |

#### ضمانات تشخيص الأعطال والخصوصية (`~/.codepulse/crash.log`)

- **إيقاف افتراضي كامل (`telemetryOptIn: false`):** لا تغادر أي حزمة جهازك إلا بعد موافقتك الصريحة داخل المعالج أو الإعدادات.
- **تطهير حتمي محلياً (`sanitizeCrashReport`):** يزيل مسارات الويندوز واللينكس وعناوين URL والبريد الإلكتروني وجميع الأسرار قبل الكتابة في `~/.codepulse/crash.log` (تدوير تلقائي عند `2 MB`) أو إرسال بصمات مجهولة إلى خادم [`infra/telemetry-worker/`](./infra/telemetry-worker/).

</details>

### 7. إعدادات `.codepulse.yml` والروابط العميقة (`codepulse://`) وإعادة تشغيل الاختبارات المعيارية

```yaml
# .codepulse.yml — حدود الطبقات المعمارية وقواعد البناء وبوابة الدمج
version: 1
mode: comprehensive
layers:
  - name: ui
    patterns: ["apps/web/src/ui/**", "src/components/**"]
    disallowImportsFrom: ["packages/core/src/db/**", "src/db/**"]
  - name: api
    patterns: ["apps/web/src/server.ts", "src/routes/**"]
    allowImportsFrom: ["packages/core/**", "src/services/**"]
gate:
  failOnSeverity: high
  requireAgent2Verification: true
  compliancePacks: ["owasp-asvs", "pci-dss", "nca-ecc-gdpr"]
```

#### ملف الاستثناءات `.codepulseignore` (قابل للتحرير بصرياً من تبويب **Rules & Git Hooks**)

```gitignore
# استبعاد نواتج البناء والملفات المولدة وملفات اللقطات
dist/**
out/**
release/**
coverage/**
*.snap
*.min.js
```

#### الروابط العميقة لتطبيق سطح المكتب (`codepulse://`) والتكامل مع المحرر

| رابط URI | السلوك الفوري في التطبيق (`SingleInstanceLock`) |
| --- | --- |
| `codepulse://open?repo=C:/repos/app` | إظهار نافذة Cockpit المفتوحة وتحديد المستودع مباشرة |
| `codepulse://file?path=src/pay.ts&line=2` | فتح الملف والسطر داخل عارض الفروقات التفاعلي |
| `codepulse://scan?url=https://github.com/owner/repo` | تعبئة رابط المستودع العام مع عرض تقدير التكلفة المسبق |
| `codepulse://docs` | الانتقال مباشرة إلى تبويب توثيق المشروع ومخططات Mermaid |

#### أوامر التحقق الشامل والاختبارات المعيارية محلياً

```bash
# 1. بناء جميع حزم المشروع السبع والتحقق من أنواع TypeScript الصارمة
npm run build && npm run typecheck

# 2. تشغيل كافة اختبارات الوحدات والمسارات (Core + Web + CLI + MCP + Worker)
npm test

# 3. تشغيل اختبارات المتصفح الشاملة E2E (الثيمات الـ 20، العربية RTL، الإعدادات، SEO/Vitals، التوثيق)
npm run test:e2e

# 4. تشغيل اختبارات قياس دقة الثغرات (100% F1 CVE) وسرعة Tree-sitter WASM
npm run benchmark && npm run benchmark:public

# 5. بناء حزمة ويندوز NSIS وPortable والتحقق المبدئي --smoke-test
npm run pack:win --workspace=apps/desktop
```

#### دليل استكشاف الأخطاء السريع (الشبكة، البروكسي، خطافات Git، والمتصفح)

| المشكلة | السبب الشائع | الحل الفوري الموصى به |
| --- | --- | --- |
| مهلة اتصال `407` / انتهاء الوقت في الشبكات المغلقة | وجود خادم وكيل مؤسسي دون إدخاله | أدخل عنوان **`HTTP / SOCKS Proxy URL`** واضبط مهلة الذكاء (`120–180s`) في الإعدادات |
| بطء المسح بسبب مجلدات البناء الضخمة | عدم استبعاد `dist/` أو الحزم المضغوطة | أضف الأنماط من شارات **`.codepulseignore`** داخل تبويب القواعد |
| منع الالتزام عند تشغيل `pre-commit` Git Hook | اكتشاف ثغرة أو سر نشط غير معالج | عالج المشكلة أو أضف استثناءً موثقاً في `.codepulse/baseline.json` |
| عدم العثور على Chromium في فحص الويب الحي | بيئة CI جديدة دون تثبيت Playwright Chromium | شغّل `npx playwright install chromium` أو اعتمد وضع فحص الكود المصدري |
| تأخر ظهور التعديلات بعد تعديل الحزم محلياً | بقاء حزمة الواجهة القديمة في الذاكرة | نفّذ `npm run build --workspace=apps/web` لتحديث `app.bundle.js` |

### 8. ضوابط الأمان الداخلية وسير عمل المساهمة المسؤولة في المشاريع المفتوحة

| آلية الحماية (Guardrail) | التنفيذ الفعلي داخل نواة CodePulse | التهديد الذي يتم إحباطه |
| --- | --- | --- |
| **حصر المسارات ومنع التجاوز** | التحقق عبر `safeResolveInside` والمقارنة الفعلية `fs.realpath` قبل أي قراءة أو كتابة | اختراق المسارات (`..`) وهجمات الروابط الرمزية Symlinks في المستودعات غير الموثوقة |
| **تصفية روابط Git والاستنساخ السطحي** | `parsePublicRepoInput` يرفض `file://` و`ext::` والرموز المحجوزة وكلمات المرور المضمنة | حقن أوامر Git أو استغلال البروتوكولات الخطرة عند استيراد الروابط العامة |
| **حماية SSRF في الفحص الحي للمواقع** | `validateSafeLiveAuditUrl` يمنع الوصول إلى بيانات السحابة (`169.254.169.254`) وعناوين الربط العامة | تسريب مفاتيح IAM الداخلية أثناء فحص روابط الويب عبر المتصفح الآلي |
| **مقارنة رموز المصادقة بزمن ثابت** | تطبيق `crypto.timingSafeEqual` على `CODEPULSE_AUTH_TOKEN` في `/api/*` و`/mcp` و`/ws` | هجمات التحليل الزمني على خوادم الويب وDocker عن بُعد |
| **عزل عمليات واجهة Electron Desktop** | فرض `contextIsolation: true` و`nodeIntegration: false` و`sandbox: true` وفحص HTTPS | تصعيد الصلاحيات عبر محتوى HTML أو تقارير خارجية |
| **منع الإزعاج التلقائي للمصادر المفتوحة** | **معاينة وتعديل يدوي + تأكيد بشري صريح** قبل أي تعليق أو طلب دمج Fork PR | منع إرسال تعليقات أو تعديلات آلية عشوائية إلى مستودعات المجتمع |

#### مسار المساهمة المسؤول: من الفحص العام إلى الإصلاح المختبَر (`Contribute Fix via PR`)

```text
  1. لصق رابط مستودع أو PR عام (https://github.com/owner/repo) عبر "+ Git URL" أو CLI
       │
       ▼
  2. استنساخ سطحي آمن (--depth 50) ← فهرسة 36 لغة WASM ← SAST + EPSS/KEV ← تحقق Agent-2
       │
       ├─▶ مراجعة بنّاءة: "Draft PR Feedback" ← تحرير مسودة Markdown ← نسخ أو نشر بتأكيدك
       │
       └─▶ إصلاح مختبَر: Worktree Auto-Fix + Revalidate ← "Contribute Fix via PR" ← Fork ← فرع ← PR
```

#### قائمة التحقق القياسية قبل الالتزام والرفع (`DCO & Quality Gate`)

```bash
# 1. التحقق الكامل من البناء والأنواع الصارمة والاختبارات الآلية قبل أي DCO commit
npm run build && npm run typecheck && npm test
npm run test:e2e

# 2. التحقق من خلو الاعتماديات التشغيلية من الثغرات المنشورة
npm audit --omit=dev

# 3. التوقيع الإلزامي للالتزامات وفق شهادة المنشأ DCO
git commit -s -m "fix(security): harden domain validation and add unit tests"
```

### 9. قائمة التدقيق الهندسي والأداء وجودة التوزيع السريع (`v3.1.7`)

| محور التدقيق | المعيار المتحقق منه في `v3.1.7` | أين تراجعه؟ |
| --- | --- | --- |
| **أداء الواجهة والقوائم الكبيرة** | تمرير افتراضي `@tanstack/virtual-core` بسرعة 60 إطاراً + بحث مؤخر `150ms` + تحميل كسول لـ Monaco Diff | `apps/web/src/ui/virtual-list.ts` |
| **تحسين قاعدة SQLite WAL** | فهارس مركّبة `idx_jobs_repo_created` و`idx_api_cache_key_exp` + ضغط يدوي `VACUUM` + تنظيف `Prune >50` | `packages/core/src/db/database.ts` |
| **تزامن المظهر وتنبيه التحديثات** | شارة `#versionPill` بلون الثيم المخصص `.pill-version` وشارة التحديث البرتقالية `#f97316` مع تلميح الوقت | `apps/web/public/styles.css` |
| **كشف الخوادم المحلية الفوري** | فحص متوازٍ لمنافذ `11434` (Ollama) و`1234` (LM Studio) و`8080` (`llama.cpp`) و`1337` (Jan.ai) خلال `1.8s` | `apps/web/src/server.ts` |
| **الحفاظ على بيانات المستخدم عند الترقية** | مربع اختيار `nsDialogs` غير محدد افتراضياً في مثبت ويندوز لحفظ `%APPDATA%\CodePulse` و`~/.codepulse` | `apps/desktop/build/installer.nsh` |
| **جودة الكود والتحقق الصارم** | صفر تحذيرات TypeScript + اختبارات `core` و`web` وPlaywright E2E + فحص CodeQL بلا ثغرات | `.github/workflows/ci.yml` |

#### مرجع سريع للترقية من `v3.1.6` إلى `v3.1.7`

```powershell
# 1. تحديث أداة الطرفية العالمية npm:
npm install -g @codepulse-oss/cli@3.1.7

# 2. أو التحقق الفوري دون تثبيت دائم عبر npx:
npx @codepulse-oss/cli@3.1.7 doctor
```

```bash
# تحديث حاوية Docker GHCR مع الحفاظ على قاعدة SQLite الدائمة عبر Volume:
docker pull ghcr.io/ymorningstar/codepulse:3.1.7
docker run -d -p 4310:4310 -v codepulse_data:/data -e CODEPULSE_AUTH_TOKEN=change-me ghcr.io/ymorningstar/codepulse:3.1.7
```

#### مصفوفة مسارات التكامل المستمر CI/CD ووقت البناء المحسّن

| سير العمل (`.github/workflows`) | الغرض الآلي عند الدفع / الوسم | التحسين والتخزين المؤقت |
| --- | --- | --- |
| **`ci.yml`** | البناء الشامل + فحص الأنواع + اختبارات الوحدات + Playwright E2E + تدقيق npm | تخزين `node_modules` ومتصفح Playwright Chromium لتقليص زمن التحقق |
| **`release.yml`** | بناء وتوقيع حزم Windows وmacOS (`arm64`/`x64`) وLinux وDocker و`6` حزم npm + SLSA + VirusTotal | مصفوفة متوازية عبر الأنظمة الثلاثة مع تخزين Electron Builder |
| **`codeql.yml`** | التحليل الدلالي العميق للأمان JavaScript/TypeScript وأتمتة GitHub Actions | صفر ثغرات أمنية مفتوحة (Security & Quality Gates) |
| **`sync-wiki.yml`** | مزامنة جميع صفحات [`docs/wiki/`](./docs/wiki) تلقائياً نحو GitHub Wiki | تحديث فوري للموسوعة بالروابط النسبية المعتمدة |

#### شارات التحقق الرسمية وروابط الحزم المستقلة (`@codepulse-oss/*`)

| الحزمة على `npm` | الوظيفة المباشرة | أمر التثبيت السريع |
| --- | --- | --- |
| `@codepulse-oss/core` | محرك الفحص الرباعي والأشجار الدلالية والقواعد | `npm i @codepulse-oss/core@3.1.7` |
| `@codepulse-oss/github` | محول GitHub/GitLab/Bitbucket والمستودعات العامة | `npm i @codepulse-oss/github@3.1.7` |
| `@codepulse-oss/mcp` | خادم 17 أداة عبر Stdio و`/mcp` | `npm i @codepulse-oss/mcp@3.1.7` |
| `@codepulse-oss/mcp-client-sdk` | حزمة `MIT` لبناء الوكلاء والأتمتة | `npm i @codepulse-oss/mcp-client-sdk@3.1.7` |
| `@codepulse-oss/web` | خادم Cockpit والواجهات التفاعلية | `npm i @codepulse-oss/web@3.1.7` |
| `@codepulse-oss/cli` | واجهة الأوامر الموحدة `codepulse` | `npm i -g @codepulse-oss/cli@3.1.7` |

---

## فهرس صفحات الموسوعة (Wiki) والحوكمة والترخيص المزدوج

- [`Home`](./docs/wiki/Home.md) · [`Installation & Setup`](./docs/wiki/Installation-and-Setup.md) · [`Scan Modes & Detectors`](./docs/wiki/Scan-Modes-and-Detectors.md) · [`SBOM, Cloud IaC & Compliance`](./docs/wiki/SBOM-IaC-and-Compliance.md) · [`AST Rules, Dead Code & Layer Boundaries`](./docs/wiki/AST-Rules-DeadCode-and-Layers.md) · [`Live Accessibility & Playwright`](./docs/wiki/Live-Accessibility-and-Playwright.md) · [`SEO & GEO Auditing`](./docs/wiki/SEO-and-GEO-Auditing.md) · [`Benchmarks & OSS Stack`](./docs/wiki/Benchmark-and-OSS-Stack.md) · [`MCP Bridge & Agent Skills`](./docs/wiki/MCP-Bridge-and-Agent-Skills.md) · [`Privacy, Terms & Telemetry`](./docs/wiki/Privacy-Terms-and-Telemetry.md).
- **المساهمة والتوقيع:** راجع [`CONTRIBUTING.md`](./CONTRIBUTING.md) (`git commit -s`) وإشعارات الطرف الثالث في [`NOTICE`](./NOTICE).
- **الترخيص المزدوج والحوكمة:**
  - المنصة الأساسية (`packages/*`, `apps/*`, `extensions/vscode-codepulse`): [`AGPL-3.0-only`](./LICENSE).
  - حزمة الوكلاء والقوالب (`@codepulse-oss/mcp-client-sdk`, `action.yml`, `templates/*`): [`MIT`](./templates/LICENSE).
  - التراخيص التجارية والمؤسسية: [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) · الأمان: [`SECURITY.md`](./SECURITY.md) · الخصوصية: [`PRIVACY.md`](./PRIVACY.md) · الشروط: [`TERMS.md`](./TERMS.md) · العلامة التجارية: [`TRADEMARK.md`](./TRADEMARK.md).

</div>
