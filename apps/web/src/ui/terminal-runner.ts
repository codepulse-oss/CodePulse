import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { api, showToast } from './api';
import { state } from './types';

let termInstance: Terminal | null = null;
let fitAddon: FitAddon | null = null;
let termOpened = false;
const runnerLogLines: string[] = [];
const cmdHistory: string[] = [];
let historyCursor = -1;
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

export function bindRunnerResizeHandle(): void {
  const handle = document.getElementById('runnerResizeHandle');
  const host = document.getElementById('xtermContainer');
  if (!handle || !host || handle.dataset.boundResize === '1') return;
  handle.dataset.boundResize = '1';

  let startY = 0;
  let startH = 175;
  const onMove = (e: MouseEvent) => {
    const maxH = Math.max(180, Math.round(window.innerHeight * 0.42));
    const next = Math.max(120, Math.min(maxH, startH + (startY - e.clientY)));
    host.style.height = `${next}px`;
    try {
      fitAddon?.fit();
    } catch {
      // Ignore resize fit
    }
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };
  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    startY = e.clientY;
    startH = host.getBoundingClientRect().height || 175;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
}

export function toggleRunnerMinimize(): void {
  const drawer = document.getElementById('runnerDrawer');
  const host = document.getElementById('xtermContainer');
  if (!drawer || !host) return;
  const minimized = drawer.classList.toggle('is-minimized');
  if (!minimized) {
    setTimeout(() => {
      try {
        fitAddon?.fit();
      } catch {
        // Ignore fit
      }
    }, 40);
  }
}

export function toggleRunnerDrawer(forceOpen?: boolean): void {
  const drawer = document.getElementById('runnerDrawer');
  if (!drawer) return;
  const open = forceOpen !== undefined ? forceOpen : !drawer.classList.contains('is-open');
  drawer.classList.remove('hidden', 'is-minimized');
  drawer.classList.toggle('is-open', open);
  drawer.setAttribute('aria-hidden', String(!open));
  termOpened = open;
  if (open) {
    ensureRunnerTerminal();
    bindRunnerResizeHandle();
    bindTerminalPromptKeys();
    setTimeout(() => {
      try {
        fitAddon?.fit();
      } catch {
        // ignore
      }
    }, 60);
    setTimeout(() => {
      try {
        fitAddon?.fit();
      } catch {
        // ignore
      }
    }, 240);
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
  for (const line of String(output || '').split(/\r?\n/)) {
    runnerLogLines.push(line);
  }
  if (runnerLogLines.length > 600) runnerLogLines.splice(0, runnerLogLines.length - 600);
  const hostEl = document.getElementById('xtermContainer');
  if (hostEl) hostEl.dataset.runnerLog = runnerLogLines.slice(-20).join('\n');
  if (!termInstance) return;
  const color = isError ? '\x1b[31m' : '\x1b[32m';
  termInstance.writeln(`\r\n${color}[${stamp}] ${heading}\x1b[0m`);
  for (const line of String(output || '').split(/\r?\n/)) {
    termInstance.writeln(line);
  }
}

export function clearRunnerTerminal(): void {
  runnerLogLines.length = 0;
  termInstance?.clear();
  termInstance?.writeln('\x1b[36m[CodePulse Safe Interactive Terminal]\x1b[0m Cleared. Run allowlisted dev commands below.');
}

export async function runTerminalCommand(rawCommand: string): Promise<void> {
  const command = rawCommand.trim();
  if (!command) return;
  if (cmdHistory[cmdHistory.length - 1] !== command) cmdHistory.push(command);
  historyCursor = cmdHistory.length;

  toggleRunnerDrawer(true);
  setLastRunnerCommand(() => runTerminalCommand(command));
  logToRunnerTerminal(`$ ${command}`, 'Running inside locked workspace CWD...', false);

  const res = await api<{
    ok?: boolean;
    exitCode?: number;
    durationMs?: number;
    output?: string;
    error?: string;
  }>('/api/terminal/run', {
    method: 'POST',
    body: JSON.stringify({ repoId: state.selectedRepoId || undefined, command })
  });

  if (res.error) {
    logToRunnerTerminal(`Command Blocked / Failed: ${command}`, res.error, true);
    showToast('err', res.error);
    return;
  }
  logToRunnerTerminal(
    `$ ${command} (${res.ok ? 'PASS' : `exit ${res.exitCode}`} · ${res.durationMs ?? 0}ms)`,
    res.output || '(no output)',
    !res.ok
  );
}

export function bindTerminalPromptKeys(): void {
  const input = document.getElementById('terminalCmdInput') as HTMLInputElement | null;
  if (!input || input.dataset.boundHistory) return;
  input.dataset.boundHistory = '1';
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
      e.preventDefault();
      historyCursor = Math.max(0, historyCursor - 1);
      input.value = cmdHistory[historyCursor] || '';
    } else if (e.key === 'ArrowDown' && cmdHistory.length > 0) {
      e.preventDefault();
      historyCursor = Math.min(cmdHistory.length, historyCursor + 1);
      input.value = cmdHistory[historyCursor] || '';
    }
  });
}
