<div dir="rtl">

<p align="center">
  <img src="./docs/logo.svg" width="92" height="92" alt="شعار CodePulse" />
</p>

<h1 align="center">CodePulse</h1>

<p align="center">
  <strong>منصة ذكاء برمجي ومراجعة كود هجينة (AST+SAST) وتدقيق شامل وتوثيق تلقائي وحلقة تحقق مغلقة لوكلاء البرمجة</strong>
</p>

<p align="center">
  <a href="./README.md">English Documentation</a> ·
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest">تنزيل نسخة ويندوز (.exe)</a> ·
  <a href="./LICENSE">رخصة AGPL-3.0</a> ·
  <a href="./COMMERCIAL-LICENSE.md">الترخيص التجاري</a>
</p>

> **مفتاح ذكاء اصطناعي واحد (BYOK) فقط — بدون قيود سحابية.**
> تجمع **CodePulse** بين شجرة الكود التزايدية (`web-tree-sitter` WASM AST)، وقواعد الأمان الحتمية (`SAST` / `SARIF` / `RDFormat`)، والمناظرة الثنائية بذكاء اصطناعي واحد (`Debate Mode`)، وفحص فرع `main` بالكامل، وتوليد التوثيق التلقائي، والإصلاح المعزول عبر `git worktree`، وخادم **MCP** مغلق الحلقة لكي لا يُنهي وكيل البرمجة عمله قبل حل جميع المشاكل الحرجة.

---

## مقارنة سريعة مع البدائل السحابية

| الميزة | CodePulse | روبوتات SaaS السحابية |
| --- | --- | --- |
| **مفتاح API واحد فقط (BYOK)** (Gemini / OpenAI / Anthropic / Ollama) | **نعم** | اشتراك شهري لكل مطوّر |
| **برنامج سطح مكتب ويندوز (`.exe` + System Tray) وخادم Docker** | **نعم** (`Setup.exe` و `Portable.exe`) | سحابي فقط |
| **حساب نطاق التأثير محلياً عبر AST (`Blast Radius`)** | **نعم** | محدود أو غير متاح |
| **مناظرة ثنائية + فحص هجومي (`Debate` & `Adversarial`)** | **نعم** | لا |
| **فحص كامل لفرع `main` + كشف تعارض SQL/TypeScript** | **نعم** | نادر |
| **حلقة تحقق مغلقة عبر MCP وبوابة التوقف (`stop-gate`)** | **نعم** (`wait_for_scan` + `revalidate`) | لا |

---

## طرق التثبيت والتشغيل

### 1. تطبيق ويندوز المستقل (`.exe` بدون الحاجة لتثبيت Node.js)
قم بتنزيل المثبت مباشرة من [**صفحة الإصدارات**](https://github.com/ymorningstar/CodePulse/releases/latest):
- **المثبت الكامل:** `CodePulse-Setup-<version>-x64.exe`
- **النسخة المحمولة:** `CodePulse-Portable-<version>-x64.exe`

أو عبر Scoop / Winget:
```powershell
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
```

### 2. التشغيل المباشر عبر CLI (`npx`)
```bash
# 1. ربط جميع وكلاء البرمجة المثبتين تلقائياً (Antigravity / Cursor / Claude Code / Codex / Windsurf)
npx codepulse install

# 2. تشغيل لوحة التحكم التفاعلية (http://127.0.0.1:4310)
npx codepulse ui

# 3. فحص فرع main بالكامل شريحة تلو الأخرى
npx codepulse scan
```

### 3. الاستضافة الذاتية عبر Docker
```bash
git clone https://github.com/ymorningstar/CodePulse.git
cd CodePulse
cp .env.example .env
docker compose up -d
```
الصورة الجاهزة: `ghcr.io/ymorningstar/codepulse:latest`.

### 4. إضافة GitHub Action في 6 أسطر
```yaml
- uses: ymorningstar/CodePulse@main
  with:
    mode: debate
    ai_provider: gemini
    ai_api_key: ${{ secrets.GEMINI_API_KEY }}
    github_token: ${{ secrets.GITHUB_TOKEN }}
```

### 5. إعداد بوت GitHub App بنقرة واحدة
```bash
npx codepulse github-app setup
```
راجع [`docs/GITHUB_APP_SETUP.md`](./docs/GITHUB_APP_SETUP.md) للتفاصيل الكاملة.

---

## أوامر الـ CLI وأوامر المحادثة في طلبات الدمج (PR)

- **أوامر CLI الأساسية:** `ui`، `install`، `doctor`، `uninstall`، `github-app setup`، `review`، `scan`، `docs`، `fix`، `revalidate`، `stop-gate`، `mcp`.
- **أوامر التعليقات في GitHub PR:** `/codepulse review`، `/debate`، `/adversarial`، `/security`، `/scan-main`، `/docs`، `/autofix`، `/revalidate`، `/explain`.
- **أسئلة طبيعية بالعربية أو الإنجليزية في لوحة التحكم أو الـ PR:**
  - *"افحص برانش main للثغرات المالية واحفظ التقرير في مجلد reports"*
  - *"تحقق إذا التعديلات الأخيرة حلت مشكلة الدفع"*

---

## حلقة التحقق المغلقة عبر MCP (`Closed-Loop`)

1. `start_scan`: بدء الفحص وإرجاع `jobId`.
2. `wait_for_scan(jobId)`: انتظار انتهاء الفحص بدون حلقات استعلام.
3. `get_scan_result(jobId)`: قراءة النتائج بصيغة JSON صارمة مع `file:line` و`blast_radius`.
4. يقوم الوكيل بإصلاح الكود ثم يستدعي `revalidate_findings` لترقية الإصلاح إلى `verified_fixed` حتى يصبح `merge_gate.passed === true`.

---

## إعداد `.codepulse.yml` وحزم القواعد

```yaml
attribution:
  enabled: true              # غيّرها إلى false لإخفاء تذييل CodePulse في تعليقات GitHub
  show_token_savings: true   # عرض نسبة توفير التوكنز عبر AST Graph
  repo_url: https://github.com/ymorningstar/CodePulse
```

---

## التراخيص والأمان

- **المحرك، الخادم، تطبيق ويندوز، والواجهة:** [`AGPL-3.0-only`](./LICENSE)
- **القوالب، `action.yml`، و`packages/mcp-client-sdk`:** [`MIT`](./templates/LICENSE)
- **الترخيص التجاري للشركات:** [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md)
- **العلامة التجارية والأمان والمساهمة:** [`TRADEMARK.md`](./TRADEMARK.md) · [`SECURITY.md`](./SECURITY.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CLA.md`](./CLA.md)

</div>
