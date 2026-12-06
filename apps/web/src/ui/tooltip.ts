import { state } from './types';

type LocaleDict = Record<string, string>;

const TIP_TRANSLATIONS: Record<string, LocaleDict> = {
  en: {
    verdict: 'Overall release recommendation derived from critical/high blockers and verification results.',
    mergeGate: 'Blocks merge when verified Critical or High blockers remain open.',
    walkthrough: 'Guided 30-second interactive tour through the highest-risk findings first.',
    aiContext: 'Copies an 80%+ token-compressed summary of the architecture and findings for your AI coding assistant.',
    sarif: 'Downloads a GitHub Code Scanning & CI-compatible SARIF v2.1.0 security file.',
    prReceipt: 'Signed audit summary showing engines run, runtime checks, diff coverage, and verification status.',
    agentPrompt: 'Copies a ready-to-paste fix prompt with exact files, lines, blast radius, and verify command.',
    stages: 'Completed audit stages out of 7 (Index & AST -> AI Review -> Synthesis -> Verifier -> Variants -> Compliance -> Report).',
    agent2: 'Double-checked independently by a second verification model/agent using code & AST lookups.',
    reach_external: 'Externally Reachable: user input or public route can reach this symbol directly.',
    reach_internal: 'Internal Path: reachable from inside the codebase; verify caller sanitization.',
    reach_isolated: 'Unreachable (Dead Path): no live caller reaches this symbol in the indexed call graph.',
    impact: 'Blast Radius impact score (0-100) from dependent callers, tests, and cross-file coupling.',
    confidence: 'Verified confidence score combining deterministic rules and Agent-2 cross-checks.',
    kev: 'CISA Known Exploited Vulnerability: confirmed active exploitation in the wild.',
    epss: 'FIRST EPSS probability (0-100%) that this CVE will be exploited in the next 30 days.',
    cve: 'Click to inspect the official CVE.org advisory and affected package details.',
    autoReviewPr: 'When ON, polling automatically scans newly opened or updated GitHub PRs and posts comments.',
    terminalLock: 'Runs safe allowlisted developer commands strictly inside this repository folder.',
    queue: 'Active running scans compared to your configured parallel worker concurrency limit.',
    tabFindings: 'Prioritized code findings, split diff viewer, taint traces, and 1-click Auto-Fix.',
    tabGraph: 'Interactive AST call-graph, file coupling, and blast radius impact simulator.',
    tabMainAudit: 'Full-repository architectural slices, PageRank hotspots, and module health.',
    tabTrends: 'Pulse score history, MTTR velocity, and CycloneDX/SPDX SBOM license breakdown.',
    tabSeoGeo: 'Technical SEO, AI Search (GEO), Desktop/Mobile Web Vitals, and passive DAST checks.',
    tabDocs: 'Auto-generated architecture overviews, onboarding docs, and explain-simply notes.',
    tabRules: 'Custom .codepulse.yml rules, suppressed patterns, and 0-token Git pre-commit hooks.',
    tabBridge: 'MCP server endpoints & 1-click agent integration for Cursor, Claude, Codex & VS Code.'
  },
  ar: {
    verdict: 'التوصية النهائية بناءً على الثغرات الحرجة والعالية ونتائج التحقق.',
    mergeGate: 'تمنع الدمج تلقائياً إذا بقيت مشاكل حرجة أو عالية مفتوحة.',
    walkthrough: 'جولة تفاعلية سريعة (30 ثانية) تمر على أخطر النتائج بالترتيب.',
    aiContext: 'ينسخ سياقاً مضغوطاً بأكثر من 80% لمساعد البرمجة الذكي.',
    sarif: 'تنزيل تقرير SARIF v2.1.0 المتوافق مع GitHub Code Scanning.',
    prReceipt: 'إيصال تدقيق موثق يعرض المراحل المنفذة وتغطية الفروقات وحالة التحقق.',
    agentPrompt: 'ينسخ أمر إصلاح جاهز بالملفات والأسطر ونطاق التأثير وأمر التحقق.',
    stages: 'المراحل المكتملة من أصل 7 في خط الفحص المترابط.',
    agent2: 'تمت مراجعته والتحقق منه بشكل مستقل عبر وكيل التحقق الثاني (Agent-2).',
    reach_external: 'قابل للوصول خارجياً: يمكن للمسارات العامة الوصول لهذه الدالة.',
    reach_internal: 'مسار داخلي: تستدعى من داخل المشروع؛ تحقق من تنقية المدخلات.',
    reach_isolated: 'مسار غير مستخدم (Dead Path): لا يوجد مستدعٍ نشط يصل إليه في الرسم البياني.',
    impact: 'درجة تأثير نطاق الانفجار (0-100) بناءً على الدوال والملفات المعتمدة عليه.',
    confidence: 'نسبة الثقة المحققة بعد الدمج بين القواعد الحتمية والتحقق المزدوج.',
    kev: 'ثغرة مستغلة فعلياً ضمن سجل CISA KEV.',
    epss: 'احتمالية الاستغلال خلال 30 يوماً حسب مؤشر FIRST EPSS.',
    cve: 'انقر لعرض تفاصيل الثغرة الرسمية من CVE.org.',
    autoReviewPr: 'عند التفعيل، يتم فحص طلبات السحب الجديدة تلقائياً ونشر المراجعة على GitHub.',
    terminalLock: 'ينفذ أوامر المطور المسموحة بأمان داخل مجلد هذا المستودع فقط.',
    queue: 'المهام الجارية حالياً مقارنة بالحد الأقصى للتنفيذ المتوازي.',
    tabFindings: 'النتائج المرتبة، مقارنة الكود، تتبع الأثر، والإصلاح التلقائي.',
    tabGraph: 'خريطة استدعاء AST ومحاكاة نطاق التأثير.',
    tabMainAudit: 'تدقيق معماري شامل للمستودع وبؤر التعقيد PageRank.',
    tabTrends: 'اتجاهات الأمان وسجل SBOM وتراخيص الحزم.',
    tabSeoGeo: 'فحص SEO وGEO وأداء الجوال وسطح المكتب وDAST السلبي.',
    tabDocs: 'توثيق المشروع التلقائي وشرح المعمارية.',
    tabRules: 'قواعد .codepulse.yml وخطافات Git وقوائم التجاهل.',
    tabBridge: 'جسر MCP وربط الوكلاء (Cursor وClaude وVS Code).'
  },
  es: {
    verdict: 'Recomendación general basada en bloqueadores críticos/altos y verificación.',
    mergeGate: 'Bloquea el merge si quedan fallos críticos o altos verificados sin resolver.',
    autoReviewPr: 'Si está activo, analiza automáticamente nuevos PRs y publica comentarios en GitHub.',
    terminalLock: 'Ejecuta comandos seguros permitidos dentro de la carpeta del repositorio.'
  },
  fr: {
    verdict: 'Recommandation globale basée sur les blocages critiques/élevés et la vérification.',
    mergeGate: 'Bloque la fusion tant que des problèmes critiques ou élevés restent ouverts.',
    autoReviewPr: 'Lorsque activé, analyse automatiquement les nouvelles PR et publie les commentaires.',
    terminalLock: 'Exécute des commandes autorisées en toute sécurité dans ce dépôt.'
  },
  de: {
    verdict: 'Gesamtempfehlung basierend auf kritischen/hohen Blockern und Verifizierung.',
    mergeGate: 'Blockiert den Merge, solange kritische oder hohe Blocker offen sind.',
    autoReviewPr: 'Wenn AKTIV, werden neue GitHub-PRs automatisch geprüft und kommentiert.',
    terminalLock: 'Führt sichere freigegebene Befehle strikt in diesem Repo-Ordner aus.'
  },
  zh: {
    verdict: '基于严重/高危阻断项与二次验证结果的总体合并建议。',
    mergeGate: '当存在未修复的严重或高危问题时阻止合并。',
    autoReviewPr: '开启后将自动扫描新增或更新的 GitHub PR 并发布评审意见。',
    terminalLock: '仅在此仓库目录内安全运行白名单开发命令。'
  },
  ja: {
    verdict: '重大・高リスクのブロッカーと検証結果に基づく総合判定。',
    mergeGate: '未解決の重大または高リスク問題が残っている場合マージをブロックします。',
    autoReviewPr: 'ON の場合、更新された GitHub PR を自動スキャンしてコメントを投稿します。',
    terminalLock: 'このリポジトリフォルダ内でのみ安全な許可コマンドを実行します。'
  },
  pt: {
    verdict: 'Recomendação geral com base nos bloqueios críticos/altos e verificações.',
    mergeGate: 'Bloqueia o merge enquanto houver falhas críticas ou altas em aberto.',
    autoReviewPr: 'Quando ATIVO, analisa novos PRs do GitHub automaticamente e comenta.',
    terminalLock: 'Executa comandos seguros permitidos apenas dentro desta pasta.'
  },
  ko: {
    verdict: '치명적/높음 차단 항목 및 검증 결과를 반영한 종합 병합 권고입니다.',
    mergeGate: '미해결 치명적/높음 문제가 남아 있으면 병합을 차단합니다.',
    autoReviewPr: 'ON 상태에서는 새 GitHub PR을 자동 스캔하고 리뷰 코멘트를 게시합니다.',
    terminalLock: '이 저장소 폴더 내에서만 허용된 안전 명령을 실행합니다.'
  }
};

export function tipText(key: string): string {
  const lang = state.lang || 'en';
  return TIP_TRANSLATIONS[lang]?.[key] || TIP_TRANSLATIONS.en[key] || '';
}

let tipEl: HTMLElement | null = null;
let showTimer: ReturnType<typeof setTimeout> | null = null;
let currentAnchor: HTMLElement | null = null;
let initialized = false;

function hideTooltip(): void {
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  currentAnchor = null;
  if (tipEl) {
    tipEl.classList.remove('is-visible');
    try {
      (tipEl as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
    } catch {
      // Ignore popover close error
    }
    tipEl.remove();
    tipEl = null;
  }
}

function positionAndShow(anchor: HTMLElement, text: string): void {
  hideTooltip();
  currentAnchor = anchor;

  const box = document.createElement('div');
  box.className = 'cp-tooltip';
  box.setAttribute('role', 'tooltip');
  box.textContent = text;

  const modal = anchor.closest('dialog[open]') as HTMLElement | null;
  let usedPopover = false;
  try {
    box.setAttribute('popover', 'manual');
    document.body.appendChild(box);
    (box as HTMLElement & { showPopover?: () => void }).showPopover?.();
    usedPopover = true;
  } catch {
    box.removeAttribute('popover');
    (modal ?? document.body).appendChild(box);
  }
  if (!usedPopover && !box.parentElement) {
    (modal ?? document.body).appendChild(box);
  }
  tipEl = box;

  const aRect = anchor.getBoundingClientRect();
  const bRect = box.getBoundingClientRect();
  const pad = 8;
  const aboveY = aRect.top - bRect.height - 8;
  const belowY = aRect.bottom + 8;
  const top = aboveY >= pad ? aboveY : Math.min(window.innerHeight - bRect.height - pad, belowY);
  const centerX = aRect.left + aRect.width / 2 - bRect.width / 2;
  const left = Math.max(pad, Math.min(centerX, window.innerWidth - bRect.width - pad));

  box.style.top = `${Math.round(top)}px`;
  box.style.left = `${Math.round(left)}px`;
  requestAnimationFrame(() => box.classList.add('is-visible'));
}

function resolveAnchorText(el: HTMLElement): string {
  const key = el.dataset.tipKey;
  if (key) {
    const localized = tipText(key);
    if (localized) return localized;
  }
  return (el.dataset.tip || '').trim();
}

export function initHoverTooltips(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener(
    'mouseover',
    (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip], [data-tip-key]');
      if (!target) return;
      if (target === currentAnchor && tipEl) return;
      const text = resolveAnchorText(target);
      if (!text) return;
      if (showTimer) clearTimeout(showTimer);
      showTimer = setTimeout(() => positionAndShow(target, text), 95);
    },
    { passive: true }
  );

  document.addEventListener(
    'mouseout',
    (ev) => {
      if (!currentAnchor && !showTimer) return;
      const related = ev.relatedTarget as HTMLElement | null;
      if (currentAnchor && related && currentAnchor.contains(related)) return;
      hideTooltip();
    },
    { passive: true }
  );

  document.addEventListener(
    'focusin',
    (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip], [data-tip-key]');
      if (!target) return;
      const text = resolveAnchorText(target);
      if (text) positionAndShow(target, text);
    },
    { passive: true }
  );

  document.addEventListener('focusout', () => hideTooltip(), { passive: true });
  document.addEventListener('scroll', () => hideTooltip(), { passive: true, capture: true });
  document.addEventListener('mousedown', () => hideTooltip(), { passive: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideTooltip();
  });
}
