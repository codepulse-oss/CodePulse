import { createRequire } from 'node:module';
import fsSync from 'node:fs';
import boxen from 'boxen';
import figlet from 'figlet';
import gradient from 'gradient-string';
import QRCode from 'qrcode';
import * as clack from '@clack/prompts';

const require = createRequire(import.meta.url);
let fontLoaded = false;

function ensureStaticFigletFont(): void {
  if (fontLoaded) return;
  fontLoaded = true;
  try {
    // Load bundled static Standard.js font module first (zero fs latency in ESBuild/CJS bundles), fall back to .flf
    const mod = require('figlet/importable-fonts/Standard.js') as { default?: string } | string;
    const fontData = typeof mod === 'string' ? mod : mod?.default;
    if (fontData) {
      figlet.parseFont('Standard', fontData);
      return;
    }
  } catch {
    // fallback below
  }
  try {
    const flfPath = require.resolve('figlet/fonts/Standard.flf');
    if (fsSync.existsSync(flfPath)) {
      figlet.parseFont('Standard', fsSync.readFileSync(flfPath, 'utf8'));
    }
  } catch {
    // Graceful text fallback if font missing
  }
}

export function renderCodePulseBanner(
  version: string,
  options: { party?: boolean; zen?: boolean; subtitle?: string } = {}
): string {
  if (options.zen) {
    return `CodePulse v${version}${options.subtitle ? ` · ${options.subtitle}` : ''}`;
  }
  ensureStaticFigletFont();
  let ascii = 'CodePulse';
  try {
    ascii = figlet.textSync('CodePulse', { font: 'Standard' });
  } catch {
    ascii = '=== CodePulse ===';
  }
  const colored = options.party
    ? gradient.pastel.multiline(ascii)
    : gradient(['#60a5fa', '#34d399']).multiline(ascii);
  return `${colored}\n${options.subtitle || `AI Code Intelligence & Verification Cockpit v${version}`}\n`;
}

export function formatBoxedSummary(title: string, lines: string[]): string {
  return boxen(lines.join('\n'), {
    title,
    padding: 1,
    borderStyle: 'round',
    borderColor: 'cyan'
  });
}

export async function renderTerminalQrBridge(lanUrl: string): Promise<string> {
  return await QRCode.toString(lanUrl, { type: 'terminal', small: true });
}

export async function promptInteractiveInitChoices(defaultProvider = 'gemini'): Promise<{
  aiProvider: string;
  withWorkflow: boolean;
  withHooks: boolean;
} | null> {
  if (!process.stdout.isTTY || !process.stdin.isTTY) return null;
  clack.intro('CodePulse Interactive Setup (v3.3.2)');
  const aiProvider = await clack.select({
    message: 'Select primary BYOK / local AI provider:',
    initialValue: defaultProvider,
    options: [
      { value: 'gemini', label: 'Google Gemini (2.5 Flash / Pro)' },
      { value: 'openai', label: 'OpenAI (GPT-4.1 / o4-mini)' },
      { value: 'anthropic', label: 'Anthropic Claude (3.7 / 4)' },
      { value: 'ollama', label: 'Ollama (100% Offline 127.0.0.1)' }
    ]
  });
  if (clack.isCancel(aiProvider)) {
    clack.cancel('Initialization cancelled.');
    return null;
  }
  const withWorkflow = await clack.confirm({
    message: 'Scaffold GitHub Actions SARIF workflow (.github/workflows/codepulse.yml)?',
    initialValue: true
  });
  if (clack.isCancel(withWorkflow)) return null;
  const withHooks = await clack.confirm({
    message: 'Install 0-token pre-commit security git hook?',
    initialValue: true
  });
  if (clack.isCancel(withHooks)) return null;
  clack.outro('Writing CodePulse configuration...');
  return {
    aiProvider: String(aiProvider),
    withWorkflow: Boolean(withWorkflow),
    withHooks: Boolean(withHooks)
  };
}
