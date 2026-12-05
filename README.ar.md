<div dir="rtl">

<p align="center">
  <img src="./docs/logo.svg" width="92" height="92" alt="شعار CodePulse" />
</p>

<h1 align="center">CodePulse</h1>

<p align="center">
  <strong>تطبيق سطح مكتب لويندوز وخادم ذاتي الاستضافة لمراجعة الكود الهجينة (AST+SAST)، وتدقيق main، والتوثيق التلقائي، وحلقة التحقق المغلقة</strong>
</p>

<p align="center">
  <a href="./README.md">English Documentation</a> ·
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest">تنزيل تطبيق ويندوز (.exe)</a> ·
  <a href="https://github.com/apps/codepulsebot">تثبيت تطبيق GitHub (codepulsebot)</a> ·
  <a href="./LICENSE">رخصة AGPL-3.0</a>
</p>

> **مفتاح ذكاء اصطناعي واحد (BYOK) فقط — وبدون الحاجة لخادم مدفوع أو تعديل ملفات `.env` يدوياً.**
> افتح تطبيق ويندوز الأصلي (`CodePulse-Setup-1.1.0-x64.exe`)، وأكمل معالج الإعداد من 4 خطوات (مفتاح الذكاء الاصطناعي + تسجيل الدخول بنقرة واحدة إلى GitHub + اختيار المستودع + الشروط والخصوصية) وابدأ مراجعة الكود وفحص ثغرات الاعتماديات (OSV CVE) وتدقيق محركات البحث والذكاء الاصطناعي (`SEO & GEO`) مباشرة من جهازك أو عبر Docker (`/mcp`).

---

## الجديد في الإصدار `v1.1.0`

- **أداء سلس بدون تجمّد (`utilityProcess`):** تشغيل محرك AST/SAST وSQLite في عملية خلفية منفصلة عن واجهة Electron لضمان استجابة فورية للنافذة مع تحديثات WebSocket مخففة.
- **وضع تدقيق جديد: `SEO & GEO` (الظهور في محركات البحث وذكاء البحث الاصطناعي):** يفحص وسوم `<title>` و`description` و`robots.txt` و`sitemap.xml`، وملف `llms.txt` وبيانات `Schema.org JSON-LD` وحظر روبوتات البحث الذكية (`GPTBot`, `PerplexityBot`, `ClaudeBot`) ويحسب درجات `seoScore` و`geoScore`.
- **مستكشف نتائج هرمي قابل للطي + إشعارات Toast:** تجميع النتائج حسب التصنيف أو الخطورة مع صف ملخص واحد لكل مشكلة يفتح عند النقر، وتنبيهات زاوية أنيقة مع مؤشرات تحميل لكل زر.
- **مركز إعدادات متكامل (`Ctrl+,`) + 3 سمات ألوان (`Obsidian`, `Slate`, `Light`):** تخصيص إغلاق النافذة (التصغير للشريط أو الإغلاق الكامل)، الإقلاع التلقائي مع ويندوز، عدد المهام المتوازية (`1–16`)، وتفضيلات التحديثات.
- **خصوصية كاملة وقياس اختياري معطّل افتراضياً + موسوعة Wiki جاهزة (`docs/wiki/`):** ملفات [`PRIVACY.md`](./PRIVACY.md) و[`TERMS.md`](./TERMS.md) وإعداد قاعدة بيانات القياس في [`docs/TELEMETRY_SETUP.md`](./docs/TELEMETRY_SETUP.md).

---

## أوضاع الفحص وأنواع الأخطاء المكتشفة

- **`fast`:** SAST + OSV CVE + AST بدون استهلاك Tokens.
- **`debate` (الافتراضي) / `deep` / `adversarial` / `security`:** مناظرة ذكاء اصطناعي بمفتاح واحد + صيد حالات التسابق والثغرات + رادار التطابق عبر الطبقات (SQL/Prisma ↔ API ↔ UI).
- **`main_full`:** تدقيق شامل للشرائح الدلالية لفرع `main` + مؤشر النبض (`0-100`).
- **`seo-geo`:** فحص SEO التقني + GEO للظهور في إجابات ChatGPT وPerplexity وClaude وGemini.
- **`docs`:** توليد `ARCHITECTURE.md` ومخططات Mermaid محلياً بدون إنترنت.

---

## طرق التثبيت

### 1. تطبيق ويندوز `.exe` (بدون Node.js)
نزّل من [**صفحة الإصدارات**](https://github.com/ymorningstar/CodePulse/releases/latest):
- **المثبت الكامل (مع التحديث التلقائي):** `CodePulse-Setup-1.1.0-x64.exe`
- **النسخة المحمولة:** `CodePulse-Portable-1.1.0-x64.exe`

```powershell
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
```

### 2. عبر CLI أو Docker أو GitHub Action
```bash
# ربط وكلاء البرمجة تلقائياً (Antigravity / Cursor / Claude Code / Codex / Windsurf / OpenCode)
npx codepulse install

# تشغيل لوحة التحكم
npx codepulse ui

# فحص فرع main بالكامل
npx codepulse scan
```

- **Docker:** `docker compose up -d` (أو `ghcr.io/ymorningstar/codepulse:latest`)
- **GitHub Action:** `- uses: ymorningstar/CodePulse@main`
- **تطبيق GitHub الرسمي:** [https://github.com/apps/codepulsebot](https://github.com/apps/codepulsebot) (راجع [`docs/GITHUB_APP_SETUP.md`](./docs/GITHUB_APP_SETUP.md))

---

## حلقة التحقق المغلقة لوكلاء البرمجة (`Closed-Loop MCP`)

1. `start_scan` -> بدء الفحص وإرجاع `jobId`.
2. `wait_for_scan(jobId)` -> انتظار النتيجة دون استعلام متكرر.
3. `get_scan_result(jobId)` -> استلام النتائج الموثقة مع `blast_radius` و`patch_suggestion`.
4. تعديل الكود ثم استدعاء `revalidate_findings` لترقية الإصلاح إلى `verified_fixed` حتى يصبح `merge_gate.passed === true`.

---

## التراخيص والحماية

- **المحرك، الخادم، تطبيق ويندوز، والواجهة:** [`AGPL-3.0-only`](./LICENSE)
- **القوالب، `action.yml`، و`packages/mcp-client-sdk`:** [`MIT`](./templates/LICENSE)
- **الترخيص التجاري والعلامة التجارية والمساهمة:** [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) · [`TRADEMARK.md`](./TRADEMARK.md) · [`SECURITY.md`](./SECURITY.md) · [`CLA.md`](./CLA.md)

</div>
