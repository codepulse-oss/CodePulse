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
> افتح تطبيق ويندوز الأصلي (`CodePulse-Setup-1.0.0-x64.exe`)، وأكمل معالج الإعداد من 3 خطوات (مفتاح الذكاء الاصطناعي + تسجيل الدخول بنقرة واحدة إلى GitHub + اختيار المستودع) وابدأ مراجعة طلبات الدمج وفحص الثغرات والاعتماديات (OSV CVE) مباشرة من جهازك أو عبر Docker (`/mcp`).

---

## الجديد في الإصدار `v1.0.0`

- **لوحة تحكم احترافية (`Ctrl+K`) بـ 4 لغات (`EN / ES / AR / FR`):** تصميم داكن حديث وعالي الكثافة للمطورين، مع لوحة أوامر سريعة (`Ctrl+K`) وإعداد افتراضي بالإنجليزية (`en`) ودعم كامل للعربية (`RTL`).
- **رسم بياني تفاعلي لنطاق التأثير (Blast Radius SVG) ومخططات Mermaid محلية (بدون إنترنت):** استكشف المستدعين والملفات والاختبارات المتأثرة تفاعلياً مع عرض فوري لمخططات المعمارية وقواعد البيانات محلياً داخل التطبيق.
- **رادار التطابق عبر الطبقات وفحص ثغرات الاعتماديات (`OSV CVE`):** كشف تلقائي للاختلاف بين الجداول (`SQL`/`Prisma`) وواجهات TypeScript، ومسارات `/admin` غير المحمية، مع فحص `osv.dev` بدون استهلاك Tokens.
- **مؤشر نبض المشروع (`Pulse 0-100`) وتقدير التكلفة المسبق وحزمة السياق الذكية + ذاكرة الفريق (`.codepulse/memory.json`):** تعقب صحة الكود مع الوقت، وصدّر حزم سياق Markdown/XML، وتجاهل الإنذارات الخاطئة لتتذكرها المراجعات القادمة.
- **دعم وكلاء Docker/السحابة عبر `POST /mcp` (Streamable HTTP) + 3 مهارات متخصصة (`codepulse`, `codepulse-security`, `codepulse-architecture`).**

---

## طرق التثبيت

### 1. تطبيق ويندوز `.exe` (بدون Node.js)
نزّل من [**صفحة الإصدارات**](https://github.com/ymorningstar/CodePulse/releases/latest):
- **المثبت الكامل (مع التحديث التلقائي):** `CodePulse-Setup-1.0.0-x64.exe`
- **النسخة المحمولة:** `CodePulse-Portable-1.0.0-x64.exe`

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
