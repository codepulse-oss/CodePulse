<div dir="rtl">

<p align="center">
  <img src="./docs/logo.svg" width="92" height="92" alt="شعار CodePulse" />
</p>

<h1 align="center">CodePulse</h1>

<p align="center">
  <strong>تطبيق سطح مكتب أصلي لأنظمة Windows و macOS و Linux وخادم ذاتي الاستضافة لمراجعة الكود الهجينة (AST+SAST)، وتدقيق main، وفحص SEO و GEO، والتوثيق التلقائي، وحلقة التحقق المغلقة (MCP)</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> | <a href="./README.es.md">Español</a> | <strong>العربية</strong> | <a href="./README.fr.md">Français</a> · <a href="./docs/wiki/Home.md">الموسوعة (Wiki)</a>
</p>

> **مفتاح ذكاء اصطناعي واحد (BYOK) فقط — وبدون الحاجة لخادم مدفوع أو اشتراك سحابي.**
> نزّل تطبيق سطح المكتب لنظام **Windows** (`CodePulse-Setup-1.2.0-x64.exe`) أو **macOS** (`CodePulse-1.2.0-arm64.dmg` / `x64.dmg`) أو **Linux** (`.deb`, `.rpm`, `.AppImage`, `.tar.gz`)، وأكمل معالج الإعداد من 4 خطوات وابدأ مراجعة الكود وفحص ثغرات الاعتماديات (`OSV CVE`) وتدقيق الظهور في محركات البحث والذكاء الاصطناعي (`SEO & GEO`) مباشرة من جهازك أو عبر Docker (`/mcp`).

---

## الجديد في الإصدار `v1.2.0`

- **إصدارات متعددة المنصات بالكامل:**
  - **Windows (`x64`):** المثبت التلقائي `CodePulse-Setup-1.2.0-x64.exe` والنسخة المحمولة `CodePulse-Portable-1.2.0-x64.exe`.
  - **macOS (`arm64` Apple Silicon و `x64` Intel — إصدار مفتوح المصدر مجاني):** `CodePulse-1.2.0-arm64.dmg` و`x64.dmg` (عند التشغيل الأول: كليك يمين ← فتح، أو `xattr -cr /Applications/CodePulse.app`).
  - **Linux (`x64` لجميع التوزيعات):** `.deb` (Ubuntu/Debian/Mint)، `.rpm` (Fedora/RHEL/openSUSE)، `.AppImage` و`.tar.gz`.
- **مستقبل قياس خصوصي هجين عبر Cloudflare Worker + D1 + PostHog ([`infra/telemetry-worker/`](./infra/telemetry-worker/)):** معطّل افتراضياً (`telemetryOptIn = false`)، ولا يرسل أبداً أي كود مصدري أو مسارات أو أسماء مستودعات أو مفاتيح API.
- **مستكشف نتائج هرمي قابل للطي + مركز إعدادات متكامل (`Ctrl+,`):** 4 لغات (`EN` افتراضي / `ES` / `AR` / `FR`) و3 سمات (`Obsidian`, `Slate`, `Light`)، ومحرك منفصل لا يجمّد واجهة Electron (`utilityProcess`).
- **وضع فحص `SEO & GEO`:** يفحص وسوم `<title>` و`description` و`robots.txt` و`sitemap.xml`، وملف `llms.txt` وبيانات `Schema.org JSON-LD` وحظر روبوتات الذكاء الاصطناعي (`GPTBot`, `PerplexityBot`, `ClaudeBot`, `OAI-SearchBot`, `Google-Extended`).

---

## طرق التثبيت، أوضاع الفحص والقياس المرجعي

- **التنزيل المباشر:** [**صفحة الإصدارات (`v1.2.0`)**](https://github.com/ymorningstar/CodePulse/releases/latest)
- **عبر CLI (`Node >= 22`):** `npx codepulse install` · `npx codepulse ui` · `npx codepulse scan --seo-geo`
- **عبر Docker و HTTP `/mcp`:** `docker compose up -d` (`ghcr.io/ymorningstar/codepulse:latest`)
- **الأوضاع المتاحة:** `fast` (0 Tokens) · `security` · `debate` (الافتراضي بمفتاح واحد) · `adversarial` · `deep` · `main_full` · `seo-geo` · `docs`.
- **نتائج القياس (`benchmarks/run-eval.ts`):** دقة **100.0% F1** وتوفير **95%** من رموز الذكاء الاصطناعي بفضل التقطيع الدلالي لشجرة الكود (AST).
- **الخصوصية والشروط والتراخيص:** [`PRIVACY.md`](./PRIVACY.md) · [`TERMS.md`](./TERMS.md) · [`LICENSE`](./LICENSE) (`AGPL-3.0-only`) · [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).

</div>
