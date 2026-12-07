import { playSoundFx } from './sound-fx';
import { escapeHtml, state } from './types';

interface TourStepDef {
  selector: string;
  title: Record<string, string>;
  body: Record<string, string>;
}

const TOUR_STEPS: TourStepDef[] = [
  {
    selector: '#connectMenuBtn',
    title: {
      en: '1. Connect Any Repo or Forge',
      ar: '1. ربط أي مستودع أو منصة Git',
      es: '1. Conecta Cualquier Repo o Forge',
      fr: '1. Connecter un Dépôt ou une Forge',
      de: '1. Repository oder Git-Forge verbinden',
      zh: '1. 连接任意仓库或托管平台',
      ja: '1. 任意のリポジトリ・Forgeを接続',
      pt: '1. Conecte Qualquer Repo ou Forge',
      ko: '1. 저장소 및 Git 포지 연결'
    },
    body: {
      en: 'Open local folders, GitHub repos, GitLab, Bitbucket, Azure DevOps, Gitea/Forgejo, public URLs, or saved reports from one button.',
      ar: 'افتح المجلدات المحلية أو مستودعات GitHub وGitLab وBitbucket وAzure DevOps وGitea والروابط العامة من زر واحد.',
      es: 'Abre carpetas locales, repos de GitHub, GitLab, Bitbucket, Azure DevOps, Gitea o URLs públicas.',
      fr: 'Ouvrez dossiers locaux, dépôts GitHub, GitLab, Bitbucket, Azure DevOps, Gitea ou URL publiques.',
      de: 'Öffnen Sie lokale Ordner, GitHub-, GitLab-, Bitbucket-, Azure DevOps-, Gitea-Repos oder öffentliche URLs.',
      zh: '一键打开本地文件夹或连接 GitHub、GitLab、Bitbucket、Azure DevOps、Gitea 及公开 URL。',
      ja: 'ローカルフォルダ、GitHub、GitLab、Bitbucket、Azure DevOps、Gitea、公開URLをワンクリックで接続します。',
      pt: 'Abra pastas locais ou conecte GitHub, GitLab, Bitbucket, Azure DevOps, Gitea e URLs públicas.',
      ko: '로컬 폴더와 GitHub, GitLab, Bitbucket, Azure DevOps, Gitea 및 공개 URL을 한 번에 연결하세요.'
    }
  },
  {
    selector: '#mainTabs',
    title: {
      en: '2. 8 Workbench Views (Ctrl+1..8)',
      ar: '2. 8 مساحات عمل متخصصة (Ctrl+1..8)',
      es: '2. 8 Vistas de Trabajo (Ctrl+1..8)',
      fr: '2. 8 Vues de Travail (Ctrl+1..8)',
      de: '2. 8 Arbeitsansichten (Ctrl+1..8)',
      zh: '2. 8 个专业工作台视图 (Ctrl+1..8)',
      ja: '2. 8つの専門ビュー (Ctrl+1..8)',
      pt: '2. 8 Visões de Trabalho (Ctrl+1..8)',
      ko: '2. 8개 워크벤치 뷰 (Ctrl+1..8)'
    },
    body: {
      en: 'Switch seamlessly between Findings, Blast Radius AST Graph, Main Audit & PageRank, Trends/SBOM, SEO/GEO/Vitals, Docs, Rules & MCP.',
      ar: 'تنقّل فوراً بين النتائج، رسم نطاق التأثير AST، تدقيق الفرع الرئيسي، الاتجاهات وSBOM، وSEO/Vitals، والتوثيق، وMCP.',
      es: 'Cambia entre Hallazgos, Grafo Blast Radius, Auditoría Main, Tendencias/SBOM, SEO/Vitals, Docs, Reglas y MCP.',
      fr: 'Naviguez entre Résultats, Graphe AST, Audit Main, Tendances/SBOM, SEO/Vitals, Docs, Règles et MCP.',
      de: 'Wechseln Sie nahtlos zwischen Befunden, AST-Graph, Main-Audit, Trends/SBOM, SEO/Vitals, Docs, Regeln & MCP.',
      zh: '在漏洞发现、AST影响图、主分支审计、趋势/SBOM、SEO/Vitals、文档、规则与 MCP 之间快速切换。',
      ja: '検出結果、ASTグラフ、Main監査、トレンド/SBOM、SEO/Vitals、ドキュメント、ルール、MCP を瞬時に切り替えられます。',
      pt: 'Alterne entre Achados, Grafo AST, Auditoria Main, Tendências/SBOM, SEO/Vitals, Docs, Regras e MCP.',
      ko: '탐지 결과, AST 그래프, 메인 감사, 트렌드/SBOM, SEO/Vitals, 문서, 규칙 및 MCP 간을 빠르게 전환합니다.'
    }
  },
  {
    selector: '#aiStatusPill',
    title: {
      en: '3. 1-Click Active AI Profile Switcher',
      ar: '3. مبدّل ملف الذكاء الاصطناعي بنقرة واحدة',
      es: '3. Selector Rápido de Perfil de IA',
      fr: '3. Sélecteur Rapide de Profil IA',
      de: '3. 1-Klick KI-Profil-Umschalter',
      zh: '3. 一键切换 AI 配置档案',
      ja: '3. ワンクリック AI プロファイル切替',
      pt: '3. Seletor Rápido de Perfil de IA',
      ko: '3. 원클릭 AI 프로필 전환기'
    },
    body: {
      en: 'Switch instantaneously between free keyless Pollinations, BYOK Gemini/OpenAI/Claude profiles, or local Ollama without leaving your workflow.',
      ar: 'بدّل فوراً بين Pollinations المجاني دون مفتاح أو مفاتيح Gemini/OpenAI/Claude الخاصة بك أو Ollama المحلي.',
      es: 'Cambia al instante entre Pollinations gratis sin clave, perfiles BYOK o Ollama local.',
      fr: 'Passez instantanément de Pollinations gratuit sans clé aux profils BYOK ou à Ollama local.',
      de: 'Wechseln Sie sofort zwischen kostenlosem Pollinations, BYOK-Profilen oder lokalem Ollama.',
      zh: '无需离开当前视图即可在免费 Pollinations、BYOK 密钥或本地 Ollama 间秒级切换。',
      ja: '無料 Pollinations、BYOK プロファイル、ローカル Ollama を作業を止めずに即座に切り替えられます。',
      pt: 'Alterne instantaneamente entre Pollinations gratuito, perfis BYOK ou Ollama local.',
      ko: '무료 Pollinations, BYOK 프로필, 로컬 Ollama 간을 즉시 전환하세요.'
    }
  },
  {
    selector: '.workspace-context-actions',
    title: {
      en: '4. Audit Launch & Scan Options',
      ar: '4. تشغيل الفحص وخيارات التدقيق',
      es: '4. Lanzar Auditoría y Opciones',
      fr: '4. Lancer Audit & Options',
      de: '4. Audit starten & Scan-Optionen',
      zh: '4. 启动全谱审计与扫描配置',
      ja: '4. 監査の起動とスキャン設定',
      pt: '4. Iniciar Auditoria e Opções',
      ko: '4. 감사 실행 및 스캔 옵션'
    },
    body: {
      en: 'Start a Full Spectrum Audit, Review Local changes, scan any Live Website URL, or open Scan Options for PR, Test Suite & Exhaustive depth.',
      ar: 'ابدأ التدقيق الشامل أو راجع تغييراتك المحلية أو افحص موقعاً حياً أو خصص العمق ونوع الفحص من خيارات المسح.',
      es: 'Lanza Auditoría Completa, revisa cambios locales, escanea URLs en vivo o ajusta profundidad.',
      fr: 'Lancez un Audit Complet, révisez vos modifications locales, scannez un site en direct ou configurez le mode.',
      de: 'Starten Sie Vollaudits, lokale Reviews, Live-URL-Scans oder öffnen Sie detaillierte Scan-Optionen.',
      zh: '运行全谱深度审计、本地代码评审、实时网站 SEO/Vitals 扫描，或展开高级扫描配置。',
      ja: '全スペクトラム監査、ローカル差分レビュー、公開Webスキャン、テストスイート監査を実行できます。',
      pt: 'Inicie Auditoria Completa, revise alterações locais, escaneie URLs ou ajuste opções.',
      ko: '전체 스펙트럼 감사, 로컬 변경 리뷰, 라이브 URL 스캔 또는 고급 스캔 옵션을 여세요.'
    }
  },
  {
    selector: '#estimateStrip',
    title: {
      en: '5. Pre-Flight Token & AST Budget Guard',
      ar: '5. حارس تقدير الرموز والتكلفة قبل البدء',
      es: '5. Estimación Previa de Tokens y Costo',
      fr: '5. Garde Budgétaire Tokens Pré-Vol',
      de: '5. Pre-Flight Token- & Kostenkontrolle',
      zh: '5. 扫描前 Token 与成本预算守卫',
      ja: '5. 実行前トークン＆コスト見積もり',
      pt: '5. Estimativa Prévia de Tokens e Custo',
      ko: '5. 사전 토큰 및 비용 예측 가드'
    },
    body: {
      en: 'See exact file counts and estimated AI tokens before launching any job, plus 1-click PR Sync.',
      ar: 'اطّلع على عدد الملفات وتقدير التوكن قبل إنفاق أي رصيد، مع مزامنة طلبات الدمج بضغطة زر.',
      es: 'Visualiza archivos y tokens estimados antes de gastar presupuesto, más sincronización PR.',
      fr: 'Consultez les fichiers et jetons estimés avant exécution, plus la synchronisation PR en 1 clic.',
      de: 'Prüfen Sie Dateianzahl und geschätzte Tokens vorab und synchronisieren Sie offene PRs mit 1 Klick.',
      zh: '运行前精准预览文件数与 Token 消耗估算，并支持一键同步待审 PR。',
      ja: '実行前にファイル数と推定トークンを確認でき、ワンクリックでPR同期も可能です。',
      pt: 'Veja arquivos e tokens estimados antes de executar, além de sincronização de PRs.',
      ko: '실행 전 파일 수와 예상 토큰을 확인하고 원클릭 PR 동기화를 수행합니다.'
    }
  },
  {
    selector: '#cmdPaletteBtn',
    title: {
      en: '6. Instant Command Palette (Ctrl+K)',
      ar: '6. لوحة الأوامر السريعة (Ctrl+K)',
      es: '6. Paleta de Comandos (Ctrl+K)',
      fr: '6. Palette de Commandes (Ctrl+K)',
      de: '6. Befehlspalette (Ctrl+K)',
      zh: '6. 快捷命令面板 (Ctrl+K)',
      ja: '6. コマンドパレット (Ctrl+K)',
      pt: '6. Paleta de Comandos (Ctrl+K)',
      ko: '6. 명령 팔레트 (Ctrl+K)'
    },
    body: {
      en: 'Jump to any tab, scan action, export format, or setting in milliseconds from your keyboard.',
      ar: 'انتقل لأي تبويب أو فحص أو تصدير أو إعداد خلال أجزاء من الثانية باستخدام لوحة المفاتيح.',
      es: 'Accede a cualquier pestaña, escaneo, exportación o ajuste en milisegundos.',
      fr: 'Accédez à tout onglet, scan, export ou paramètre en quelques millisecondes.',
      de: 'Wechseln Sie per Tastatur in Millisekunden zu jedem Tab, Scan, Export oder jeder Einstellung.',
      zh: '通过键盘瞬间触发任何视图、扫描动作、报告导出或系统设置。',
      ja: 'キーボードから任意のタブ・スキャン・エクスポート・設定へ瞬時にジャンプできます。',
      pt: 'Acesse qualquer aba, scan, exportação ou configuração em milissegundos.',
      ko: '키보드로 모든 탭, 스캔, 내보내기 또는 설정으로 즉시 이동하세요.'
    }
  },
  {
    selector: '#aiDrawerToggleBtn',
    title: {
      en: '7. AI Assistant Drawer (Ctrl+L)',
      ar: '7. درج المساعد الذكي والأوامر الطبيعية (Ctrl+L)',
      es: '7. Panel Asistente de IA (Ctrl+L)',
      fr: '7. Tiroir Assistant IA (Ctrl+L)',
      de: '7. KI-Assistenten-Drawer (Ctrl+L)',
      zh: '7. AI 助手侧边抽屉 (Ctrl+L)',
      ja: '7. AI アシスタントドロワー (Ctrl+L)',
      pt: '7. Gaveta do Assistente de IA (Ctrl+L)',
      ko: '7. AI 어시스턴트 서랍 (Ctrl+L)'
    },
    body: {
      en: 'Ask natural-language security/architecture questions using @file, @diff, or @graph mentions.',
      ar: 'اسأل أو وجّه أوامر باللغة الطبيعية مع إشارات @file و@diff و@graph لتحليل السياق فوراً.',
      es: 'Haz preguntas en lenguaje natural usando @file, @diff o @graph.',
      fr: 'Posez des questions en langage naturel avec @file, @diff ou @graph.',
      de: 'Stellen Sie Fragen in natürlicher Sprache mit @file, @diff oder @graph.',
      zh: '支持使用 @file、@diff、@graph 上下文标签与内置自然语言助手对话。',
      ja: '@file・@diff・@graph を使って自然言語でセキュリティや設計の質問ができます。',
      pt: 'Faça perguntas em linguagem natural usando @file, @diff ou @graph.',
      ko: '@file, @diff, @graph 멘션으로 자연어 보안/아키텍처 질문을 입력하세요.'
    }
  },
  {
    selector: '#settingsBtn',
    title: {
      en: '8. Settings Studio, Sound FX & Marketplaces',
      ar: '8. استوديو الإعدادات والمؤثرات الصوتية والمنصات',
      es: '8. Ajustes, Sonidos FX y Marketplaces',
      fr: '8. Studio Paramètres, Sons FX & Marketplaces',
      de: '8. Einstellungs-Studio, Sound-FX & Marketplaces',
      zh: '8. 设置中心、音效工作室与分发市场',
      ja: '8. 設定スタジオ・Sound FX・配布ハブ',
      pt: '8. Configurações, Sons FX e Marketplaces',
      ko: '8. 설정 스튜디오, 사운드 FX 및 배포 허브'
    },
    body: {
      en: 'Customize 20 themes, live zoom & diff reading comfort, expressive notifications & desktop popups, 6 Git Forges & Hybrid AI routing.',
      ar: 'خصّص 20 سمة، حجم الخط وتكبير الواجهة، التنبيهات الصوتية والمنبثقة، وتوجيه مراحل الذكاء الاصطناعي ومنصات Git الست.',
      es: 'Personaliza 20 temas, zoom de lectura, alertas sonoras y emergentes, 6 forges Git y enrutamiento híbrido.',
      fr: 'Personnalisez 20 thèmes, zoom/confort, alertes audio et bureau, 6 forges Git et routage IA par étape.',
      de: 'Passen Sie 20 Themes, Lese-Zoom, Audio- & Desktop-Benachrichtigungen, 6 Git-Forges und Hybrid-Routing an.',
      zh: '自定义 20 种主题、阅读缩放与 Diff 排版、通知音效与桌面弹窗、6 大 Git 平台密钥及分阶段模型路由。',
      ja: '20種のテーマ、拡大/差分快適設定、通知サウンド・デスクトップ通知、6つのGit Forge設定、ハイブリッドAIルーティングを管理します。',
      pt: 'Personalize 20 temas, zoom de leitura, notificações sonoras e popup, 6 forges Git e roteamento por estágio.',
      ko: '20가지 테마, 가독성 줌, 알림 사운드 및 팝업, 6개 Git 포지 및 하이브리드 스테이지 라우팅을 구성하세요.'
    }
  },
  {
    selector: '#jobList',
    title: {
      en: '9. Concurrent Queue & Live Status',
      ar: '9. طابور المهام المتوازية والحالة الفورية',
      es: '9. Cola Concurrente y Estado en Vivo',
      fr: '9. File Parallèle & Statut en Direct',
      de: '9. Parallele Warteschlange & Live-Status',
      zh: '9. 多仓库并发队列与实时进度',
      ja: '9. 並列ジョブキューとライブ状態',
      pt: '9. Fila Paralela e Status ao Vivo',
      ko: '9. 동시 작업 큐 및 실시간 상태'
    },
    body: {
      en: 'Audit multiple repositories in parallel — click any completed or errored run card to view findings or expand truncated error details.',
      ar: 'دقّق عدة مستودعات بالتوازي — انقر على أي بطاقة مهمة لعرض النتائج أو تفاصيل الأخطاء الكاملة.',
      es: 'Audita varios repos en paralelo — haz clic en cualquier ejecución para ver hallazgos o detalles completos.',
      fr: 'Auditez plusieurs dépôts en parallèle — cliquez sur une tâche pour voir ses détails complets.',
      de: 'Prüfen Sie mehrere Repos parallel und klicken Sie auf jeden Lauf für Ergebnisse oder Fehlerdetails.',
      zh: '支持多仓库隔离并发审计 — 点击任意运行卡片即可切换视图或展开完整错误详情。',
      ja: '複数リポジトリを並列監査し、ジョブカードをクリックして結果やエラー詳細を即座に表示できます。',
      pt: 'Audite múltiplos repos em paralelo — clique em qualquer execução para ver achados ou detalhes.',
      ko: '여러 저장소를 병렬로 감사하고 작업 카드를 클릭해 결과나 상세 오류를 확인하세요.'
    }
  }
];

let currentTourIdx = 0;
let tourActive = false;

function getLoc(map: Record<string, string>): string {
  return map[state.lang] || map.en || '';
}

function getTourUiStrings() {
  const rtl = document.documentElement.dir === 'rtl';
  const backArrow = rtl ? '→' : '←';
  const nextArrow = rtl ? '←' : '→';
  return {
    back: `${backArrow} ${state.lang === 'ar' ? 'السابق' : state.lang === 'es' ? 'Atrás' : state.lang === 'fr' ? 'Préc.' : state.lang === 'de' ? 'Zurück' : state.lang === 'zh' ? '上一步' : state.lang === 'ja' ? '戻る' : state.lang === 'pt' ? 'Voltar' : state.lang === 'ko' ? '이전' : 'Back'}`,
    next: `${state.lang === 'ar' ? 'التالي' : state.lang === 'es' ? 'Siguiente' : state.lang === 'fr' ? 'Suivant' : state.lang === 'de' ? 'Weiter' : state.lang === 'zh' ? '下一步' : state.lang === 'ja' ? '次へ' : state.lang === 'pt' ? 'Próximo' : state.lang === 'ko' ? '다음' : 'Next'} ${nextArrow}`,
    done: state.lang === 'ar' ? 'إنهاء الجولة' : state.lang === 'es' ? 'Finalizar' : state.lang === 'fr' ? 'Terminer' : state.lang === 'de' ? 'Fertig' : state.lang === 'zh' ? '完成引导' : state.lang === 'ja' ? '完了' : state.lang === 'pt' ? 'Concluir' : state.lang === 'ko' ? '완료' : 'Finish Tour',
    skip: state.lang === 'ar' ? 'تخطي الجولة' : state.lang === 'es' ? 'Omitir tour' : state.lang === 'fr' ? 'Ignorer' : state.lang === 'de' ? 'Überspringen' : state.lang === 'zh' ? '跳过导览' : state.lang === 'ja' ? 'スキップ' : state.lang === 'pt' ? 'Pular Tour' : state.lang === 'ko' ? '둘러보기 건너뛰기' : 'Skip Tour'
  };
}

function ensureTourElements(): { ring: HTMLElement; pop: HTMLElement } {
  let ring = document.getElementById('spotlightTourRing');
  let pop = document.getElementById('spotlightTourPopover');
  if (!ring) {
    ring = document.createElement('div');
    ring.id = 'spotlightTourRing';
    ring.className = 'spotlight-tour-ring hidden';
    document.body.appendChild(ring);
  }
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'spotlightTourPopover';
    pop.className = 'spotlight-tour-popover hidden';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    document.body.appendChild(pop);
  }
  return { ring, pop };
}

function findNextVisibleIndex(start: number, delta: 1 | -1): number {
  let idx = start;
  while (idx >= 0 && idx < TOUR_STEPS.length) {
    const el = document.querySelector(TOUR_STEPS[idx]!.selector) as HTMLElement | null;
    if (el && el.offsetParent !== null) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return idx;
    }
    idx += delta;
  }
  return -1;
}

function renderSpotlightStep(): void {
  if (!tourActive) return;
  const step = TOUR_STEPS[currentTourIdx];
  const { ring, pop } = ensureTourElements();
  if (!step) {
    stopSpotlightTour();
    return;
  }

  const target = document.querySelector(step.selector) as HTMLElement | null;
  if (!target || target.offsetParent === null) {
    const nextVis = findNextVisibleIndex(currentTourIdx + 1, 1);
    if (nextVis >= 0) {
      currentTourIdx = nextVis;
      return renderSpotlightStep();
    }
    stopSpotlightTour();
    return;
  }

  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const rect = target.getBoundingClientRect();
  ring.style.top = `${Math.max(4, rect.top - 4)}px`;
  ring.style.left = `${Math.max(4, rect.left - 4)}px`;
  ring.style.width = `${rect.width + 8}px`;
  ring.style.height = `${rect.height + 8}px`;
  ring.classList.remove('hidden');

  const lbls = getTourUiStrings();
  const isLast = currentTourIdx >= TOUR_STEPS.length - 1;
  pop.innerHTML = `
    <div class="spotlight-tour-hdr">
      <strong>${escapeHtml(getLoc(step.title))}</strong>
      <span class="pill pill-accent mono">${currentTourIdx + 1}/${TOUR_STEPS.length}</span>
    </div>
    <p class="spotlight-tour-body">${escapeHtml(getLoc(step.body))}</p>
    <div class="spotlight-tour-actions">
      <button type="button" id="tourSkipBtn" class="btn btn-xs btn-ghost">${escapeHtml(lbls.skip)}</button>
      <div class="row-gap">
        <button type="button" id="tourPrevBtn" class="btn btn-xs btn-secondary" ${currentTourIdx === 0 ? 'disabled' : ''}>${escapeHtml(lbls.back)}</button>
        <button type="button" id="tourNextBtn" class="btn btn-xs btn-primary">${escapeHtml(isLast ? lbls.done : lbls.next)}</button>
      </div>
    </div>`;
  pop.classList.remove('hidden');

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const popRect = pop.getBoundingClientRect();
  const spaceBelow = vh - rect.bottom;
  let top = spaceBelow >= popRect.height + 20 ? rect.bottom + 12 : Math.max(12, rect.top - popRect.height - 12);
  let left = rect.left;
  if (document.documentElement.dir === 'rtl') {
    left = rect.right - popRect.width;
  }
  left = Math.max(12, Math.min(vw - popRect.width - 12, left));
  top = Math.max(12, Math.min(vh - popRect.height - 12, top));
  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;

  document.getElementById('tourSkipBtn')?.addEventListener('click', () => stopSpotlightTour());
  document.getElementById('tourPrevBtn')?.addEventListener('click', () => {
    const prev = findNextVisibleIndex(currentTourIdx - 1, -1);
    if (prev >= 0) {
      currentTourIdx = prev;
      playSoundFx('tour');
      renderSpotlightStep();
    }
  });
  document.getElementById('tourNextBtn')?.addEventListener('click', () => {
    if (isLast) {
      playSoundFx('done');
      stopSpotlightTour();
      return;
    }
    const nxt = findNextVisibleIndex(currentTourIdx + 1, 1);
    if (nxt >= 0) {
      currentTourIdx = nxt;
      playSoundFx('tour');
      renderSpotlightStep();
    } else {
      stopSpotlightTour();
    }
  });
}

function handleTourKeydown(ev: KeyboardEvent): void {
  if (!tourActive) return;
  if (ev.key === 'Escape') {
    stopSpotlightTour();
  }
}

export function startSpotlightTour(startIndex = 0): void {
  (document.getElementById('onboardingModal') as HTMLDialogElement | null)?.close();
  tourActive = true;
  currentTourIdx = Math.max(0, findNextVisibleIndex(startIndex, 1));
  if (currentTourIdx < 0) currentTourIdx = 0;
  window.addEventListener('resize', renderSpotlightStep);
  window.addEventListener('keydown', handleTourKeydown);
  renderSpotlightStep();
}

export function stopSpotlightTour(): void {
  tourActive = false;
  window.removeEventListener('resize', renderSpotlightStep);
  window.removeEventListener('keydown', handleTourKeydown);
  document.getElementById('spotlightTourRing')?.classList.add('hidden');
  document.getElementById('spotlightTourPopover')?.classList.add('hidden');
}
