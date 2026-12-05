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
> افتح تطبيق ويندوز الأصلي (`CodePulse-Setup-0.3.0-x64.exe`)، وأكمل معالج الإعداد من 3 خطوات (مفتاح الذكاء الاصطناعي + تسجيل الدخول بنقرة واحدة إلى GitHub + اختيار المستودع) وابدأ مراجعة طلبات الدمج وفحص فرع `main` مباشرة من جهازك.

---

## الجديد في الإصدار `v0.3.0`

- **واجهة متعددة اللغات (EN / ES / AR / FR):** الإنجليزية (`en`) هي اللغة الافتراضية عند التشغيل الأول، مع محوّل لغات وحفظ دائم للإعدادات عبر **الإنجليزية** و**الإسبانية** و**العربية (RTL)** و**الفرنسية**.
- **نافذة تطبيق ويندوز أصلية + System Tray:** يعمل مباشرة داخل نافذة Electron الأصلية (بدون فتح متصفح خارجي) مع أيقونة شريط المهام (`Open CodePulse`, `Check for Updates`, `Status`, `Quit`) واختيار المجلدات الأصلي.
- **مُحدّث تلقائي ذكي داخل التطبيق (`v0.3.0 ✓`):** يتحقق من إصدارات GitHub (`latest.yml`)، ويعرض شارة وإشعاراً غير مزعج لتنزيل التحديث وإعادة التشغيل عند الموافقة.
- **خزنة مفاتيح AI و GitHub داخل الواجهة:** اختر المزوّد (`Gemini`، `OpenAI`، `Anthropic`، `OpenRouter`، `Ollama`) والنموذج واضغط **Save & Test Connection** مع تشفير محلي عبر `safeStorage`.
- **ربط GitHub بنقرة واحدة (Device Flow) + قائمة المستودعات وطلبات الدمج المفتوحة:** سجل الدخول عبر `github.com/login/device` لاستعراض مستودعاتك العامة والخاصة واختيار أي PR مفتوح وفحصه ونشر التعليقات تلقائياً من جهاز ويندوز بدون فتح أي منافذ (`Zero-Port Poller`).

---

## طرق التثبيت

### 1. تطبيق ويندوز `.exe` (بدون Node.js)
نزّل من [**صفحة الإصدارات**](https://github.com/ymorningstar/CodePulse/releases/latest):
- **المثبت الكامل (مع التحديث التلقائي):** `CodePulse-Setup-0.3.0-x64.exe`
- **النسخة المحمولة:** `CodePulse-Portable-0.3.0-x64.exe`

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
