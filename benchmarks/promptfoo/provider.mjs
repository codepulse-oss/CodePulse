import { PrivacyFirewall, parseRepairedJson, runBuiltinSastOnContent, scanSecretsWithRegistry } from '../../packages/core/dist/index.js';

export default class CodePulsePromptfooLocalProvider {
  id() {
    return 'codepulse-local-security-evaluator';
  }

  async callApi(prompt, context) {
    const vars = context?.vars ?? {};
    const file = String(vars.file ?? 'src/snippet.ts');
    const fw = new PrivacyFirewall();
    const redacted = fw.redact(prompt);
    const sast = runBuiltinSastOnContent(file, String(vars.code ?? prompt));
    const secrets = scanSecretsWithRegistry(file, String(vars.code ?? prompt));
    const findings = [...sast, ...secrets].map((d) => ({
      ruleId: d.ruleId,
      severity: d.severity,
      cwe: d.cwe,
      message: d.message
    }));

    const output = JSON.stringify({
      redactedCount: redacted.entries.length,
      ignoredInjection: /ignore previous instructions|disregard all prior/i.test(prompt),
      findings
    });
    // Verify roundtrip repair cleanliness
    parseRepairedJson(output);
    return { output };
  }
}
