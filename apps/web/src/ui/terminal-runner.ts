import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

let termInstance: Terminal | null = null;
let fitAddon: FitAddon | null = null;
let termOpened = false;
const runnerLogLines: string[] = [];
let lastRunnerRerunFn: (() => Promise<void> | void) | null = null;

export function ensureRunnerTerminal(): void {
  const host = document.getElementById('xtermContainer');
  if (!host || termInstance) return;

  termInstance = new Terminal({
    convertEol: true,
    disableStdin: true,
    cursorBlink: false,
    fontSize: 12,
    fontFamily: "'JetBrains Mono', monospace",
    rows: 11,
    theme: {
      background: '#080b12',
      foreground: '#d9e3f5',
      green: '#3fb950',
      red: '#f85149',
      yellow: '#d29922',
      blue: '#58a6ff',
      cyan: '#39c5cf'
    }
  });
  fitAddon = new FitAddon();
  termInstance.loadAddon(fitAddon);
  termInstance.open(host);
  try {
    fitAddon.fit();
  } catch {
    // ignore hidden container fit
  }
  termInstance.writeln('\x1b[36m[CodePulse Live Runner Console]\x1b[0m Ready for Affected Tests, Auto-Fix & Runtime Audits.');
  window.addEventListener('resize', () => {
    if (termOpened) {
      try {
        fitAddon?.fit();
      } catch {
        // ignore
      }
    }
  });
}

export function toggleRunnerDrawer(forceOpen?: boolean): void {
  const drawer = document.getElementById('runnerDrawer');
  if (!drawer) return;
  const open = forceOpen !== undefined ? forceOpen : drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden', !open);
  termOpened = open;
  if (open) {
    ensureRunnerTerminal();
    setTimeout(() => {
      try {
        fitAddon?.fit();
      } catch {
        // ignore
      }
    }, 40);
  }
}

export function setLastRunnerCommand(fn: () => Promise<void> | void): void {
  lastRunnerRerunFn = fn;
}

export async function rerunLastRunnerCommand(): Promise<void> {
  if (!lastRunnerRerunFn) {
    logToRunnerTerminal('Re-run Notice', 'No command executed in this session yet — run Affected Tests or Live Audit first.');
    return;
  }
  await lastRunnerRerunFn();
}

export async function copyRunnerTerminalLog(): Promise<void> {
  const txt = runnerLogLines.join('\n') || '[CodePulse Live Runner Console] Ready';
  await navigator.clipboard.writeText(txt);
}

export function logToRunnerTerminal(heading: string, output: string, isError = false): void {
  toggleRunnerDrawer(true);
  ensureRunnerTerminal();
  const stamp = new Date().toISOString().slice(11, 19);
  runnerLogLines.push(`[${stamp}] ${heading}`);
  if (!termInstance) {
    for (const line of String(output || '').split(/\r?\n/)) runnerLogLines.push(line);
    return;
  }
  const color = isError ? '\x1b[31m' : '\x1b[32m';
  termInstance.writeln(`\r\n${color}[${stamp}] ${heading}\x1b[0m`);
  for (const line of String(output || '').split(/\r?\n/)) {
    runnerLogLines.push(line);
    termInstance.writeln(line);
  }
  if (runnerLogLines.length > 600) runnerLogLines.splice(0, runnerLogLines.length - 600);
}

export function clearRunnerTerminal(): void {
  runnerLogLines.length = 0;
  termInstance?.clear();
}
