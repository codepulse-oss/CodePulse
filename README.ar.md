<div dir="rtl" align="right">

<div align="center">

<img src="./docs/logo.svg" width="96" alt="شعار CodePulse" />

<h1>CodePulse <code>v3.1.2</code></h1>

<p><strong>منصة التحليل الهيكلي Tree-sitter AST وأمن DevSecOps والتحقق المغلق بالذكاء الاصطناعي</strong></p>
<p>36 لغة Tree-sitter WASM واستعلامات <code>.scm</code> · جدار حماية محلي يمنع تسريب الأسرار · كشف هلوسة الكود <code>CP-SLOP-*</code> · عارض الفروقات المقسم Split Diff وأركيولوجيا Git · تقارير SARIF v2.1.0 وبوابات GitHub Check Runs · مؤشرات الأمان 30/90 يوماً</p>

<p dir="ltr">
  <a href="./README.md">English</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.ar.md"><strong>العربية</strong></a> ·
  <a href="./README.fr.md">Français</a>
</p>

<p dir="ltr">
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CodePulse CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/release.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/release.yml/badge.svg" alt="Release Workflow" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag&logo=github" alt="Latest Release" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases"><img src="https://img.shields.io/github/downloads/ymorningstar/CodePulse/total?color=22c55e&logo=github" alt="GitHub Downloads" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/v/@codepulse-oss/cli?label=npm&logo=npm" alt="npm Version" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/dm/@codepulse-oss/cli?color=cb3837&logo=npm" alt="npm Downloads" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/pkgs/container/codepulse"><img src="https://img.shields.io/badge/Docker-ghcr.io%2Fymorningstar%2Fcodepulse-2496ED?logo=docker&logoColor=white" alt="Docker" /></a>
  <a href="https://github.com/ymorningstar/CodePulse"><img src="https://img.shields.io/github/stars/ymorningstar/CodePulse?style=flat&logo=github&color=f59e0b" alt="GitHub Stars" /></a>
</p>
<p dir="ltr">
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Windows-NSIS%20%7C%20Portable-0078D6?logo=windows&logoColor=white" alt="Windows" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/badge/macOS-arm64%20%7C%20x64%20DMG-000000?logo=apple&logoColor=white" alt="macOS" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Linux-AppImage%20%7C%20deb%20%7C%20rpm-FCC624?logo=linux&logoColor=black" alt="Linux" /></a>
  <a href="./extensions/vscode-codepulse"><img src="https://img.shields.io/badge/VS%20Code%20%2F%20Cursor-Extension%203.1.2-007ACC?logo=visualstudiocode&logoColor=white" alt="VS Code" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><img src="https://img.shields.io/badge/Git%20Hosts-GitHub%20%7C%20GitLab%20%7C%20Bitbucket-6e56cf" alt="Git Hosts" /></a>
  <a href="https://github.com/apps/codepulsebot"><img src="https://img.shields.io/badge/GitHub%20App-codepulsebot-238636?logo=github&logoColor=white" alt="codepulsebot" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-Stdio%20%26%20%2Fmcp%20HTTP-0ea5e9" alt="MCP" /></a>
</p>
<p dir="ltr">
  <img src="https://img.shields.io/badge/Node-%3E%3D22.0.0-339933?logo=nodedotjs&logoColor=white" alt="Node &gt;=22" />
  <img src="https://img.shields.io/badge/UI%20Languages-EN%20%7C%20ES%20%7C%20AR%20%7C%20FR-7c3aed" alt="Languages" />
  <a href="./benchmarks/run-public-cves.ts"><img src="https://img.shields.io/badge/Public%20CVE%20Bench-100%25%20F1-10b981" alt="Public CVE Benchmark" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/security/policy"><img src="https://img.shields.io/badge/Security-SECURITY.md-16a34a?logo=github&logoColor=white" alt="Security" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-10b981.svg" alt="MIT" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>تحميل تطبيق سطح المكتب</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>موسوعة التوثيق (Wiki)</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>تطبيق GitHub</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>سياسة الخصوصية</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>شروط الاستخدام</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse"><strong>نجمة على GitHub ⭐</strong></a>
</p>

<br />

<img src="./docs/screenshots/cockpit-overview.svg" width="92%" alt="واجهة CodePulse v3.1.2" />

</div>

---

## لماذا CodePulse؟

معظم أدوات مراجعة الكود تكتفي بإرسال الفروقات النصية إلى سحابة خارجية دون فهم بنية الاستدعاءات في الـ AST أو مسارات الثغرات القابلة للاستغلال أو تغطية الاختبارات أو جداول قاعدة البيانات. يجمع **CodePulse** بين **التحليل الساكن الحتمي متعدد اللغات**، و**رسوم التبعية Tree-sitter WASM**، و**تحليل قابلية الاستغلال (Exploit Reachability)**، و**قياس تغطية التعديلات وتوليد اختبارات الوحدة**، و**مراجعة الوكيل متعدد الخطوات (`ultrareview`) والنقاش الثنائي (BYOK)**.

- **تشغيل محلي كامل (`100% Local-First`):** يعمل على ويندوز وماك (`arm64` و `x64`) ولينكس أو عبر Docker مع تشفير المفاتيح محلياً عبر النظام (`safeStorage`).
- **مفتاح ذكاء اصطناعي واحد (BYOK):** يدعم **Google Gemini**، **OpenAI**، **Anthropic Claude**، **OpenRouter**، **Ollama** (محلي بالكامل)، أو أي مزود متوافق مع OpenAI.
- **توفير 94% من التوكنات و `95.7%` F1:** يحقق **`91.7%` Precision** و **`100.0%` Recall** (**`95.7%`** F1، و`556` مقابل `9,563` توكن) على [AACR-Bench](benchmarks/run-eval.ts)، ودقة **`100.0%` F1** على حزمة 28 ثغرة حقيقية (CVE + Juice Shop).
- **مزامنة GitHub بدون هدر:** الفحص التلقائي للـ PRs معطل افتراضياً لتجنب استهلاك التوكنات دون موافقتك.

---

## مقارنة CodePulse مع المنافسين

<div dir="ltr">

| Capability | **CodePulse `v3.1.2`** | CodeRabbit | Graphite Diamond | SonarQube | Semgrep |
| --- | :---: | :---: | :---: | :---: | :---: |
| **جدار حماية محلي ضد تسريب الأسرار + خزنة مشفرة** | **نعم (مفعّل تلقائياً)** | لا (سحابي) | لا (سحابي) | بدون AI | سحابي |
| **36 لغة Tree-sitter + استعلامات `.scm` + Reachability** | **نعم** | سياق جزئي | Stack graph | محدود | Pro |
| **كاشف هلوسة الذكاء الاصطناعي والواردات الوهمية** | **نعم** | لا | لا | لا | لا |
| **عارض الفروقات Split Diff + أركيولوجيا Git + اتجاهات 90 يوم** | **نعم** | ويب سحابي | ويب سحابي | خادم ويب | ويب سحابي |
| **تصدير SARIF v2.1.0 + Check Runs + Baseline موقّع** | **نعم** | للمؤسسات | لا | تجاري | Pro |
| **تقدير التكلفة قبل الفحص + التبديل التلقائي 429 + بث SSE** | **نعم** | لا | لا | غير متاح | غير متاح |
| **أمر `codepulse init` + حراس Git (0 توكن) + 16 أداة MCP** | **نعم** | تجريبي | لا | تجريبي | CLI |

</div>

---

## المعمارية (`v3.1.2`)

```mermaid
flowchart LR
  subgraph Entry["واجهات المطورين"]
    UI["واجهة TypeScript (@pierre/diffs · ECharts · + رابط Git · المساهمة PR)"]
    IDE["إضافة VS Code و Cursor + codepulse://"]
    CLI["npx @codepulse-oss/cli@3 init · scan <url> · hook · sbom · seo-geo"]
    MCP["خادم MCP المغلق (16 أداة · stdio و /mcp)"]
  end

  subgraph Firewall["جدار الخصوصية المحلي وتقدير التكلفة"]
    PF["إخفاء الأسرار والـ JWT محلياً · تقدير USD · تجاوز 429"]
  end

  subgraph Core["محرك @codepulse-oss/core الهيكلي"]
    AST["36 لغة Tree-sitter + قواعد .scm + محاكاة الأثر What-If"]
    SLOP["كشف Slop + رادار الطبقات + الامتثال + SEO/GEO"]
    ULTRA["وكيل Ultrareview + المناظرة الثنائية + بث SSE"]
  end

  subgraph Actions["التكامل والحوكمة المؤسسية"]
    SARIF["SARIF v2.1.0 + بوابات GitHub Check Runs"]
    BASE["Baseline موقّع (.codepulse/baseline.json) + لوحة الاتجاهات"]
    FIX["إصلاح معزول في Worktree + تشغيل الاختبارات المتأثرة"]
  end

  UI --> Firewall
  IDE --> Firewall
  CLI --> Firewall
  MCP --> Firewall
  Firewall --> Core
  Core --> SARIF
  Core --> BASE
  Core --> FIX
```

---

## أوضاع الفحص التسعة وعائلات الكشف

- **`comprehensive` *(الشامل المتكامل)*:** يجمع AST + قابلية الاستغلال + تغطية الاختبارات + SAST + الحزمة الموسعة (7 عائلات) + OSV CVEs + رادار التطابق + حزم الامتثال + SEO و GEO (`seoScore` / `geoScore`) + وكيل Ultrareview والمناظرة.
- **`ultrareview` *(الوكيل الذكي)*:** يحقق عبر 5 جولات بأدوات قراءة آمنة (`read_file_lines`, `get_symbol_definition`, `find_callers`, `inspect_db_schema`) قبل التقرير النهائي.
- أوضاع أخرى: `debate`، `adversarial`، `security`، `seo-geo`، `deep`، `main_full`، `fast` (`0` توكنات)، و `docs`.

### أبرز المحركات الجديدة في `v3.1.2` — منظومة الذكاء المفتوح المصدر
- **خريطة `PageRank` وضغط السياق + 16 أداة MCP وذكر `@`:** ترتيب الملفات الأكثر مركزية تلقائياً مع ضغط السياق، ومخططات Mermaid تفاعلية قابلة للنقر (`sequenceDiagram`)، و5 أدوات MCP إضافية ليصل الإجمالي إلى **16 أداة**، وروابط سطح المكتب `codepulse://`.
- **واجهة الجيل التالي المفتوحة:** عرض الفروقات عبر **`@pierre/diffs`** و **`Shiki`** و **`Monaco Diff`** وأيقونات **`Lucide`** ورسوم **`Apache ECharts`** وطرفية **`@xterm/xterm`** والقوائم الافتراضية **`@tanstack/virtual-core`** وإشعارات **`Sonner`**.
- **محرك تحليل بدون توكنات + SBOM و IaC وفحص Playwright الحي:** قواعد **`@ast-grep/napi`** ومسرّع **`oxlint`** و **+155** نمط أسرار، وكشف الكود الميت وحدود الطبقات، وتوليد **CycloneDX / SPDX SBOM**، وفحص **Docker / Terraform / Kubernetes / Actions**، وتصنيف البيانات الحساسة (`PII`/`PCI`/`PHI`)، وترقيع **`SEARCH/REPLACE`** مع تراجع فوري، وفحص التوافقية **`WCAG 2.1 AA`** عبر `codepulse seo-geo --live-url`.
- **تغطية التعديلات وتوليد الاختبارات (`CP-COV`):** يدعم `lcov.info` و Istanbul و Cobertura و Go `cover.out` مع توليد اختبارات قابلة للتشغيل لـ **Vitest / Jest / `node:test` / `pytest` / `go test`**.
- **تتبّع قابلية الاستغلال (Reachability):** يميز الثغرات القابلة للوصول خارجياً (`external_reachable`) عن الدوال الداخلية أو المعزولة (`isolated_unreachable`).
- **حزم الامتثال وتصدير PDF:** تفعيل فوري لـ **`OWASP ASVS`**، **`PCI-DSS`**، **`HIPAA`**، و **`السعودية NCA ECC / GDPR`** مع تصدير PDF تنفيذي بضغطة زر.
- **GitLab و Bitbucket و Stacked PRs ومجموعات المستودعات المترابطة:** دعم GitLab السحابي والمحلي و Bitbucket، وكشف السلاسل المتراكبة، وأمر `/commit-fix` المحمي (يرفض الدفع إلى `main`/`master`).

---

## 10 سمات مصممة باحترافية وخط `Cairo` العربي

<div align="center">
  <img src="./docs/screenshots/themes-showcase.svg" width="90%" alt="سمات CodePulse العشر" />
</div>

- **10 سمات متوازنة التباين (WCAG AA/AAA):** `Obsidian`, `Slate`, `Nord Arctic`, `Tokyo Night`, `Emerald`, `Rosé Pine`, `Dracula`, `Solar Amber`, `Clean Light`, و `Warm Paper`.
- دعم **العربية RTL** الكامل بخط **`Cairo`** المدمج محلياً دون إنترنت، إلى جانب الإنجليزية (الافتراضية)، الإسبانية، والفرنسية.

---

## التثبيت والتشغيل (`v3.1.2`) والاختبارات المعيارية

حمّل المثبّتات الرسمية من [**إصدارات GitHub (`v3.1.2`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v3.1.2):
- **ويندوز (`x64`):** `CodePulse-Setup-3.1.2-x64.exe` (بمربع اختيار أصلي لحفظ البيانات) و `CodePulse-Portable-3.1.2-x64.exe` أو عبر **Scoop / WinGet**.
- **ماك (`arm64` / `x64`):** `CodePulse-3.1.2-arm64.dmg` و `CodePulse-3.1.2-x64.dmg` و **Homebrew Cask**.
- **لينكس (`x64`):** حزم `.deb` و `.rpm` و `.AppImage` و `.tar.gz`.
- **الاختبارات المعيارية (`benchmark:public` و `benchmark`):** دقة **100.0% Precision** و **100.0% Recall** (`100.0% F1`) عبر **28** حالة CVE حقيقية و OWASP Juice Shop (توفير **86%** من التوكنات، و**0** توكنات في `Fast`) و **91.7% Precision / 100.0% Recall / 95.7% F1** على 18 حالة AACR (توفير **94%**)، مع اختبارات المتصفح Playwright (`npm run test:e2e`).
- **فحص أي مستودع أو PR عام بنقرة واحدة + وضع المساهمة المفتوحة المسؤول (`v3.1.2`):** الصق أي رابط GitHub أو GitLab أو Bitbucket عبر زر **`+ رابط Git`** أو **`codepulse scan <url>`** بدون تسجيل دخول مسبق، ثم راجع وعدّل **`مسودة تعليق PR`** بنفسك أو استخدم **`المساهمة بإصلاح PR`** (Fork تلقائي + رفع التعديلات المختبرة فقط + فتح PR).

<div dir="ltr">

```bash
npx -y @codepulse-oss/cli@3 scan https://github.com/owner/repo --mode fast
npx -y @codepulse-oss/cli@3 review https://github.com/owner/repo/pull/123 --mode ultrareview
npx -y @codepulse-oss/cli@3 init
npx -y @codepulse-oss/cli@3 sbom --format cyclonedx --out sbom.cdx.json
npx -y @codepulse-oss/cli@3 seo-geo --live-url http://localhost:3000
npx -y @codepulse-oss/cli@3 ui
npx -y @codepulse-oss/cli@3 review --local --mode debate --format sarif --out codepulse.sarif
npx -y @codepulse-oss/cli@3 hook run --staged
docker compose up -d
```

</div>

---

## الخصوصية، الأمان والتراخيص
- **الخصوصية والقياس المجهول (معطل افتراضياً):** لا يغادر الكود أو المفاتيح جهازك أبداً. راجع [`PRIVACY.md`](./PRIVACY.md) و [`TERMS.md`](./TERMS.md) و [`SECURITY.md`](./SECURITY.md) (`0` ثغرات إنتاج عبر `npm audit --omit=dev`).
- **التراخيص المزدوجة:** النواة بترخيص [`AGPL-3.0-only`](./LICENSE)؛ وحزمة العميل `@codepulse-oss/mcp-client-sdk` و `action.yml` والقوالب بترخيص [`MIT`](./templates/LICENSE). التراخيص التجارية: [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) · المساهمة: [`CONTRIBUTING.md`](./CONTRIBUTING.md) · العلامات التجارية: [`TRADEMARK.md`](./TRADEMARK.md) & [`NOTICE`](./NOTICE).

</div>
