import type { ByokAiClient } from '../ai/provider.js';
import type { ReviewFinding } from '../types/review.js';

export type ExplainLang = 'en' | 'ar' | 'es' | 'fr';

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
  if (lang === 'ar') {
    return {
      lang,
      whatHappens: `في الملف ${loc}، توجد مشكلة ${f.severity} في (${f.category}): ${f.title}.`,
      realExample: f.body || 'قد يسمح هذا النمط بمرور مدخلات غير موثوقة أو حدوث عطل غير متوقع أثناء التشغيل.',
      whyFixWorks: `الحل المقترح: ${f.recommendation} — يغلق نقطة الخطر من المصدر قبل وصولها إلى المستخدم أو قاعدة البيانات.`,
      goldenRule: 'تحقق دائماً من صحة المدخلات عند حدود النظام ولا تثق بالبيانات الخارجية مباشرة.',
      usedAi: false
    };
  }
  if (lang === 'es') {
    return {
      lang,
      whatHappens: `En ${loc}, hay un problema de severidad ${f.severity} (${f.category}): ${f.title}.`,
      realExample: f.body || 'Si llegan datos sin validar o inesperados, este código puede fallar o quedar expuesto.',
      whyFixWorks: `La corrección (${f.recommendation}) valida o aísla los datos antes de ejecutar operaciones críticas.`,
      goldenRule: 'Valida siempre los datos en la frontera del sistema antes de procesarlos o almacenarlos.',
      usedAi: false
    };
  }
  if (lang === 'fr') {
    return {
      lang,
      whatHappens: `Dans ${loc}, un problème ${f.severity} (${f.category}) a été détecté : ${f.title}.`,
      realExample: f.body || 'En production, une entrée inattendue ou malveillante peut provoquer une faille ou un crash.',
      whyFixWorks: `Le correctif (${f.recommendation}) sécurise l'opération avant qu'elle n'atteigne le système cible.`,
      goldenRule: 'Ne faites jamais confiance aux données externes sans validation ni paramétrage strict.',
      usedAi: false
    };
  }
  return {
    lang: 'en',
    whatHappens: `In ${loc}, CodePulse flagged a ${f.severity} ${f.category} issue: ${f.title}.`,
    realExample: f.body || 'When unexpected or untrusted input hits this path, it can trigger a bug or security exposure.',
    whyFixWorks: `${f.recommendation} stops the unsafe data/state flow before the sensitive operation runs.`,
    goldenRule: 'Validate and constrain untrusted inputs at every boundary before executing state or DB actions.',
    usedAi: false
  };
}

/**
 * Beginner-friendly "Explain Like I'm New" breakdown in EN / AR / ES / FR
 * using BYOK AI when configured and falling back cleanly offline.
 */
export async function explainFindingLikeImNew(options: {
  finding: ReviewFinding;
  lang: string;
  aiClient?: ByokAiClient;
}): Promise<SimpleFindingExplanation> {
  const lang: ExplainLang =
    options.lang === 'ar' || options.lang === 'es' || options.lang === 'fr' ? options.lang : 'en';
  const fallback = deterministicExplain(options.finding, lang);

  if (!options.aiClient?.isConfigured()) {
    return fallback;
  }

  const langNames: Record<ExplainLang, string> = {
    en: 'English',
    ar: 'Arabic (العربية)',
    es: 'Spanish (Español)',
    fr: 'French (Français)'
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
        whatHappens: String(parsed.whatHappens),
        realExample: String(parsed.realExample),
        whyFixWorks: String(parsed.whyFixWorks),
        goldenRule: String(parsed.goldenRule),
        usedAi: true
      };
    }
  } catch {
    // Graceful deterministic fallback
  }
  return fallback;
}
