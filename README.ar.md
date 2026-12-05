<div dir="rtl" align="right">

<div align="center">

<img src="./docs/logo.svg" width="96" alt="شعار CodePulse" />

<h1>CodePulse <code>v2.0.1</code></h1>

<p><strong>منصة متكاملة لمراجعة الكود بالذكاء الاصطناعي، تحليل الأمان والوصول للثغرات، تغطية الاختبارات، والتحقق المغلق</strong></p>
<p>مخطط AST محلي عبر Tree-sitter · تتبّع قابلية الاستغلال (Reachability) · تغطية التعديلات وتوليد الاختبارات · وكيل Ultrareview متعدد الخطوات · حزم الامتثال وتصدير PDF التنفيذي · GitHub و GitLab و Bitbucket</p>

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
  <a href="./extensions/vscode-codepulse"><img src="https://img.shields.io/badge/VS%20Code%20%2F%20Cursor-Extension%202.0.1-007ACC?logo=visualstudiocode&logoColor=white" alt="VS Code" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><img src="https://img.shields.io/badge/Git%20Hosts-GitHub%20%7C%20GitLab%20%7C%20Bitbucket-6e56cf" alt="Git Hosts" /></a>
  <a href="https://github.com/apps/codepulsebot"><img src="https://img.shields.io/badge/GitHub%20App-codepulsebot-238636?logo=github&logoColor=white" alt="codepulsebot" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-Stdio%20%26%20%2Fmcp%20HTTP-0ea5e9" alt="MCP" /></a>
</p>
<p dir="ltr">
  <img src="https://img.shields.io/badge/Node-%3E%3D22.0.1-339933?logo=nodedotjs&logoColor=white" alt="Node &gt;=22" />
  <img src="https://img.shields.io/badge/UI%20Languages-EN%20%7C%20ES%20%7C%20AR%20%7C%20FR-7c3aed" alt="Languages" />
  <a href="./benchmarks/run-benchmark.mjs"><img src="https://img.shields.io/badge/AACR%20Benchmark-Verified-10b981" alt="Benchmark" /></a>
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

<img src="./docs/screenshots/cockpit-overview.svg" width="92%" alt="واجهة CodePulse v2.0" />

</div>

---

## لماذا CodePulse؟

معظم أدوات مراجعة الكود تكتفي بإرسال الفروقات النصية إلى سحابة خارجية دون فهم بنية الاستدعاءات في الـ AST أو مسارات الثغرات القابلة للاستغلال أو تغطية الاختبارات أو جداول قاعدة البيانات. يجمع **CodePulse** بين **التحليل الساكن الحتمي متعدد اللغات**، و**رسوم التبعية Tree-sitter WASM**، و**تحليل قابلية الاستغلال (Exploit Reachability)**، و**قياس تغطية التعديلات وتوليد اختبارات الوحدة**، و**مراجعة الوكيل متعدد الخطوات (`ultrareview`) والنقاش الثنائي (BYOK)**.

- **تشغيل محلي كامل (`100% Local-First`):** يعمل على ويندوز وماك (`arm64` و `x64`) ولينكس أو عبر Docker مع تشفير المفاتيح محلياً عبر النظام (`safeStorage`).
- **مفتاح ذكاء اصطناعي واحد (BYOK):** يدعم **Google Gemini**، **OpenAI**، **Anthropic Claude**، **OpenRouter**، **Ollama** (محلي بالكامل)، أو أي مزود متوافق مع OpenAI.
- **توفير 94% من التوكنات ودقة 100%:** يحقق **`100.0%` Precision** و **`100.0%` Recall** (`1.00` F1) خلال **`866 ms`** على اختبار [AACR-Bench](benchmarks/run-eval.ts).
- **مزامنة GitHub بدون هدر:** الفحص التلقائي للـ PRs معطل افتراضياً لتجنب استهلاك التوكنات دون موافقتك.

---

## مقارنة CodePulse مع المنافسين

<div dir="ltr">

| Capability | **CodePulse `v2.0.1`** | CodeRabbit | Graphite Diamond | SonarQube | Semgrep |
| --- | :---: | :---: | :---: | :---: | :---: |
| **محلي 100% + خزنة مفاتيح مشفرة** | **نعم** | لا (سحابي) | لا (سحابي) | خادم خاص | CLI / SaaS |
| **BYOK بمفتاح واحد + Ollama محلي** | **نعم** | للمؤسسات فقط | لا | لا | SaaS AI |
| **AST Blast Radius + تتبع الوصول للثغرات** | **نعم** | سياق جزئي | Stack graph | محدود | Pro |
| **وكيل Ultrareview + مناظرة ثنائية** | **نعم** | مسار واحد | مسار واحد | لا | لا |
| **تغطية الكود المعدّل + توليد اختبارات الوحدة** | **نعم** | مدفوع | لا | تغطية فقط | لا |
| **رادار تعارض الطبقات + مجموعات متعددة المستودعات** | **نعم** | لا | لا | لا | لا |
| **حزم الامتثال (OWASP / PCI / HIPAA / NCA-GDPR) + PDF** | **نعم** | جزئي | لا | Enterprise | Pro |
| **فحص SEO و GEO للظهور في محركات الذكاء الاصطناعي** | **نعم** | لا | لا | لا | لا |
| **خادم MCP متكامل (11 أداة مغلقة الحلقة)** | **نعم** | تجريبي | لا | تجريبي | تجريبي |

</div>

---

## المعمارية (`v2.0.1`)

```mermaid
flowchart LR
  subgraph Entry["واجهات المطورين"]
    UI["واجهة سطح المكتب / الويب (10 سمات · 4 لغات)"]
    IDE["إضافة VS Code و Cursor"]
    CLI["npx @codepulse-oss/cli / GitHub Action"]
    MCP["خادم MCP المغلق (11 أداة · stdio و /mcp)"]
  end

  subgraph Core["محرك التحليل @codepulse-oss/core"]
    AST["مخطط Tree-sitter AST ومسارات الاستغلال"]
    COV["تغطية التعديلات (LCOV/Istanbul/Cobertura/Go) وتوليد الاختبارات"]
    SAST["15+ عائلة كشف: SAST، CVE، الرادار، SEO/GEO، الامتثال"]
    ULTRA["وكيل Ultrareview (5 خطوات) والمناظرة الثنائية"]
  end

  subgraph Actions["التحقق ومنصات Git"]
    FIX["إصلاح معزول في Worktree + إعادة التحقق"]
    HOSTS["GitHub · GitLab · Bitbucket · Stacked PRs · /commit-fix"]
    PDF["تصدير تقارير PDF التنفيذية و Markdown"]
  end

  UI --> Core
  IDE --> Core
  CLI --> Core
  MCP --> Core
  Core --> FIX
  Core --> HOSTS
  Core --> PDF
```

---

## أوضاع الفحص التسعة وعائلات الكشف

- **`comprehensive` *(الشامل المتكامل)*:** يجمع AST + قابلية الاستغلال + تغطية الاختبارات + SAST + الحزمة الموسعة (7 عائلات) + OSV CVEs + رادار التطابق + حزم الامتثال + SEO و GEO (`seoScore` / `geoScore`) + وكيل Ultrareview والمناظرة.
- **`ultrareview` *(الوكيل الذكي)*:** يحقق عبر 5 جولات بأدوات قراءة آمنة (`read_file_lines`, `get_symbol_definition`, `find_callers`, `inspect_db_schema`) قبل التقرير النهائي.
- أوضاع أخرى: `debate`، `adversarial`، `security`، `seo-geo`، `deep`، `main_full`، `fast` (`0` توكنات)، و `docs`.

### أبرز المحركات الجديدة في `v2.0.1`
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

## التثبيت والتشغيل (`v2.0.1`)

حمّل المثبّتات الرسمية من [**إصدارات GitHub (`v2.0.1`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v2.0.1):
- **ويندوز (`x64`):** `CodePulse-Setup-2.0.1-x64.exe` (مع خيار الإبقاء أو حذف البيانات عند الإلغاء) و `CodePulse-Portable-2.0.1-x64.exe` أو عبر **Scoop / WinGet**.
- **ماك (`arm64` / `x64`):** `CodePulse-2.0.1-arm64.dmg` و `CodePulse-2.0.1-x64.dmg`.
- **لينكس (`x64`):** حزم `.deb` و `.rpm` و `.AppImage` و `.tar.gz`.

<div dir="ltr">

```bash
npx -y @codepulse-oss/cli install
npx -y @codepulse-oss/cli ui
npx -y @codepulse-oss/cli review --local --mode comprehensive --save-md
docker compose up -d
```

</div>

---

## الخصوصية، الأمان والتراخيص
- **الخصوصية والقياس المجهول (معطل افتراضياً):** لا يغادر الكود أو المفاتيح جهازك أبداً. راجع [`PRIVACY.md`](./PRIVACY.md) و [`TERMS.md`](./TERMS.md) و [`SECURITY.md`](./SECURITY.md) (`0` ثغرات إنتاج عبر `npm audit --omit=dev`).
- **التراخيص المزدوجة:** النواة بترخيص [`AGPL-3.0-only`](./LICENSE)؛ وحزمة العميل `@codepulse-oss/mcp-client-sdk` و `action.yml` والقوالب بترخيص [`MIT`](./templates/LICENSE). التراخيص التجارية: [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) · المساهمة: [`CONTRIBUTING.md`](./CONTRIBUTING.md) · العلامات التجارية: [`TRADEMARK.md`](./TRADEMARK.md) & [`NOTICE`](./NOTICE).

</div>
