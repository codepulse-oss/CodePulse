import type { ByokAiClient } from '../ai/provider.js';
import type { ReviewFinding } from '../types/review.js';

export type ExplainLang = 'en' | 'ar' | 'es' | 'fr' | 'de' | 'zh' | 'ja' | 'pt' | 'ko';

const SUPPORTED_EXPLAIN_LANGS = new Set<ExplainLang>(['en', 'ar', 'es', 'fr', 'de', 'zh', 'ja', 'pt', 'ko']);

export interface SimpleFindingExplanation {
  lang: ExplainLang;
  whatHappens: string;
  realExample: string;
  whyFixWorks: string;
  goldenRule: string;
  usedAi: boolean;
}

function deterministicExplain(f: ReviewFinding, lang: ExplainLang): SimpleFindingExplanation {
  const loc = `${f.file}:${f.line_start}`;
  switch (lang) {
    case 'ar':
      return {
        lang,
        whatHappens: `في الملف ${loc}، توجد مشكلة ${f.severity} في (${f.category}): ${f.title}.`,
        realExample: f.body || 'قد يسمح هذا النمط بمرور مدخلات غير موثوقة أو حدوث عطل غير متوقع أثناء التشغيل.',
        whyFixWorks: `الحل المقترح: ${f.recommendation} — يغلق نقطة الخطر من المصدر قبل وصولها إلى المستخدم أو قاعدة البيانات.`,
        goldenRule: 'تحقق دائماً من صحة المدخلات عند حدود النظام ولا تثق بالبيانات الخارجية مباشرة.',
        usedAi: false
      };
    case 'es':
      return {
        lang,
        whatHappens: `En ${loc}, hay un problema de severidad ${f.severity} (${f.category}): ${f.title}.`,
        realExample: f.body || 'Si llegan datos sin validar o inesperados, este código puede fallar o quedar expuesto.',
        whyFixWorks: `La corrección (${f.recommendation}) valida o aísla los datos antes de ejecutar operaciones críticas.`,
        goldenRule: 'Valida siempre los datos en la frontera del sistema antes de procesarlos o almacenarlos.',
        usedAi: false
      };
    case 'fr':
      return {
        lang,
        whatHappens: `Dans ${loc}, un problème ${f.severity} (${f.category}) a été détecté : ${f.title}.`,
        realExample: f.body || 'En production, une entrée inattendue ou malveillante peut provoquer une faille ou un crash.',
        whyFixWorks: `Le correctif (${f.recommendation}) sécurise l'opération avant qu'elle n'atteigne le système cible.`,
        goldenRule: 'Ne faites jamais confiance aux données externes sans validation ni paramétrage strict.',
        usedAi: false
      };
    case 'de':
      return {
        lang,
        whatHappens: `In ${loc} wurde ein ${f.severity}-Problem (${f.category}) erkannt: ${f.title}.`,
        realExample: f.body || 'Unerwartete oder ungeprüfte Eingaben können hier zu Fehlern oder Sicherheitslücken führen.',
        whyFixWorks: `Die Empfehlung (${f.recommendation}) prüft und isoliert Daten, bevor kritische Aktionen laufen.`,
        goldenRule: 'Validiere externe Eingaben strikt an jeder Systemgrenze vor dem Ausführen.',
        usedAi: false
      };
    case 'zh':
      return {
        lang,
        whatHappens: `在 ${loc} 中发现一个 ${f.severity} 级别的 ${f.category} 问题：${f.title}。`,
        realExample: f.body || '当不可信或异常输入到达此路径时，可能触发运行时故障或安全风险。',
        whyFixWorks: `修复建议（${f.recommendation}）可在敏感操作执行前阻止不安全的数据流。`,
        goldenRule: '在每个系统边界严格校验并限制外部输入后再执行状态或数据库操作。',
        usedAi: false
      };
    case 'ja':
      return {
        lang,
        whatHappens: `${loc} に重大度 ${f.severity}（${f.category}）の問題が見つかりました：${f.title}。`,
        realExample: f.body || '検証されていない外部入力がこの処理に入ると、障害や脆弱性につながる恐れがあります。',
        whyFixWorks: `修正案（${f.recommendation}）により、重要処理の前に不正な入力・状態遷移を遮断できます。`,
        goldenRule: 'すべての境界で外部入力を必ず検証・制限してから状態変更やDB操作を実行してください。',
        usedAi: false
      };
    case 'pt':
      return {
        lang,
        whatHappens: `Em ${loc}, foi detectado um problema ${f.severity} (${f.category}): ${f.title}.`,
        realExample: f.body || 'Quando entradas não confiáveis atingem este fluxo, podem ocorrer falhas ou exposição de dados.',
        whyFixWorks: `A correção (${f.recommendation}) valida ou bloqueia o fluxo inseguro antes da execução crítica.`,
        goldenRule: 'Valide sempre os dados nas fronteiras do sistema antes de gravar ou executar comandos.',
        usedAi: false
      };
    case 'ko':
      return {
        lang,
        whatHappens: `${loc}에서 ${f.severity} 수준(${f.category})의 문제가 발견되었습니다: ${f.title}.`,
        realExample: f.body || '검증되지 않은 외부 입력이 이 경로에 도달하면 오류나 보안 취약점이 발생할 수 있습니다.',
        whyFixWorks: `권장 수정(${f.recommendation})을 적용하면 중요 연산 전에 안전하지 않은 흐름을 차단합니다.`,
        goldenRule: '상태 변경이나 DB 작업을 실행하기 전에 모든 경계에서 외부 입력을 엄격히 검증하세요.',
        usedAi: false
      };
    default:
      return {
        lang: 'en',
        whatHappens: `In ${loc}, CodePulse flagged a ${f.severity} ${f.category} issue: ${f.title}.`,
        realExample: f.body || 'When unexpected or untrusted input hits this path, it can trigger a bug or security exposure.',
        whyFixWorks: `${f.recommendation} stops the unsafe data/state flow before the sensitive operation runs.`,
        goldenRule: 'Validate and constrain untrusted inputs at every boundary before executing state or DB actions.',
        usedAi: false
      };
  }
}

/**
 * Beginner-friendly "Explain Like I'm New" breakdown in all 9 CodePulse languages
 * (`EN / AR / ES / FR / DE / ZH / JA / PT / KO`) using BYOK AI with offline fallback.
 */
export async function explainFindingLikeImNew(options: {
  finding: ReviewFinding;
  lang: string;
  aiClient?: ByokAiClient;
}): Promise<SimpleFindingExplanation> {
  const rawLang = (options.lang || 'en').toLowerCase() as ExplainLang;
  const lang: ExplainLang = SUPPORTED_EXPLAIN_LANGS.has(rawLang) ? rawLang : 'en';
  const fallback = deterministicExplain(options.finding, lang);

  if (!options.aiClient?.isConfigured()) {
    return fallback;
  }

  const langNames: Record<ExplainLang, string> = {
    en: 'English',
    ar: 'Arabic (العربية)',
    es: 'Spanish (Español)',
    fr: 'French (Français)',
    de: 'German (Deutsch)',
    zh: 'Chinese Simplified (简体中文)',
    ja: 'Japanese (日本語)',
    pt: 'Portuguese (Português)',
    ko: 'Korean (한국어)'
  };

  try {
    const prompt = [
      `Respond strictly in ${langNames[lang]} as valid JSON with keys: whatHappens, realExample, whyFixWorks, goldenRule.`,
      `Keep each value 1-2 short clear sentences understandable by a junior developer.`,
      `Finding title: ${options.finding.title}`,
      `Category: ${options.finding.category} | Severity: ${options.finding.severity}`,
      `Location: ${options.finding.file}:${options.finding.line_start}`,
      `Detail: ${options.finding.body}`,
      `Recommendation: ${options.finding.recommendation}`
    ].join('\n');

    const res = await options.aiClient.complete({
      systemPrompt: 'You explain code security/reliability issues clearly to beginners. Output JSON only.',
      userPrompt: prompt,
      maxOutputTokens: 360,
      temperature: 0.2
    });
    const parsed = JSON.parse(res.text.replace(/^```json\s*|\s*```$/g, '').trim()) as Partial<SimpleFindingExplanation>;
    if (parsed.whatHappens && parsed.realExample && parsed.whyFixWorks && parsed.goldenRule) {
      return {
        lang,
        whatHappens: parsed.whatHappens,
        realExample: parsed.realExample,
        whyFixWorks: parsed.whyFixWorks,
        goldenRule: parsed.goldenRule,
        usedAi: true
      };
    }
  } catch {
    // Graceful fallback cleanly without failing user request
  }

  return fallback;
}
