import { tinykeys } from 'tinykeys';
import { api, showToast } from './api';
import { openSplitDiffModal } from './diff-viewer';
import { escapeHtml, state } from './types';
import { highlightActiveFindingRow } from './virtual-list';

export interface ShortcutDefinition {
  id: string;
  label: string;
  description: string;
  defaultCombo: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  { id: 'cmdPalette', label: 'Command Palette', description: 'Open quick command search', defaultCombo: 'Mod+K' },
  { id: 'openSettings', label: 'Open Settings', description: 'Open Preferences modal', defaultCombo: 'Mod+,' },
  { id: 'toggleSidebar', label: 'Toggle Sidebar', description: 'Show or collapse left navigation', defaultCombo: 'Mod+B' },
  { id: 'toggleZen', label: 'Toggle Zen Focus Mode', description: 'Hide side panels for distraction-free review', defaultCombo: 'Mod+Shift+Z' },
  { id: 'toggleAiDrawer', label: 'Toggle AI Assistant', description: 'Open or close AI chat drawer', defaultCombo: 'Mod+L' },
  { id: 'toggleTerminal', label: 'Toggle Developer Terminal', description: 'Slide live runner console open/closed', defaultCombo: 'Mod+`' },
  { id: 'openSavedReport', label: 'Open Saved Report', description: 'Inspect exported HTML/SARIF/MD report', defaultCombo: 'Mod+Shift+O' },
  { id: 'addRepo', label: 'Open Local Folder', description: 'Connect a local workspace folder', defaultCombo: 'Mod+O' },
  { id: 'liveBrowserAudit', label: 'Live Browser Audit', description: 'Switch to Live URL A11y & Web Vitals', defaultCombo: 'Mod+Shift+L' },
  { id: 'openGitUrl', label: 'Connect Remote URL', description: 'Inspect or clone a remote Git repository', defaultCombo: 'Mod+Shift+U' },
  { id: 'runFullAudit', label: 'Run Full Audit', description: 'Launch comprehensive codebase review', defaultCombo: 'Mod+Shift+A' },
  { id: 'focusSearch', label: 'Focus Findings Filter', description: 'Jump cursor to findings filter input', defaultCombo: '/' }
];

const STORAGE_KEY = 'codepulse_shortcuts';
let customShortcuts: Record<string, string> = loadSavedShortcuts();
let listeningShortcutId: string | null = null;

function isMacLike(): boolean {
  return typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '');
}

export function loadSavedShortcuts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const def of SHORTCUT_DEFINITIONS) {
      const val = parsed[def.id];
      if (typeof val === 'string' && val.trim()) {
        clean[def.id] = normalizeComboString(val);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function getActiveShortcutMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const def of SHORTCUT_DEFINITIONS) {
    out[def.id] = customShortcuts[def.id] || def.defaultCombo;
  }
  return out;
}

export function getCustomShortcutsPatch(): Record<string, string> {
  return { ...customShortcuts };
}

export function setCustomShortcuts(map: Record<string, string> | undefined, persist = true): void {
  const clean: Record<string, string> = {};
  if (map && typeof map === 'object') {
    for (const def of SHORTCUT_DEFINITIONS) {
      const val = map[def.id];
      if (typeof val === 'string' && val.trim()) {
        const norm = normalizeComboString(val);
        if (norm !== def.defaultCombo) clean[def.id] = norm;
      }
    }
  }
  customShortcuts = clean;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customShortcuts));
    } catch {
      // ignore storage quota
    }
  }
  syncShortcutHintsInDom();
}

export function normalizeComboString(combo: string): string {
  const parts = String(combo || '')
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  let hasMod = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';
  for (const raw of parts) {
    const low = raw.toLowerCase();
    if (low === 'mod' || low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta') hasMod = true;
    else if (low === 'alt' || low === 'option') hasAlt = true;
    else if (low === 'shift') hasShift = true;
    else mainKey = raw.length === 1 ? raw.toUpperCase() : raw[0]!.toUpperCase() + raw.slice(1);
  }
  const out: string[] = [];
  if (hasMod) out.push('Mod');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  if (mainKey) out.push(mainKey);
  return out.join('+');
}

export function displayComboLabel(combo: string): string {
  const norm = normalizeComboString(combo);
  const modLabel = isMacLike() ? 'Cmd' : 'Ctrl';
  return norm.replace(/\bMod\b/g, modLabel);
}

export function comboFromKeyboardEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Meta', 'Shift', 'Alt', 'CapsLock', 'Tab', 'Escape'].includes(e.key)) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(key);
  return normalizeComboString(parts.join('+'));
}

export function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  const norm = normalizeComboString(combo);
  const parts = norm.split('+');
  const wantMod = parts.includes('Mod');
  const wantAlt = parts.includes('Alt');
  const wantShift = parts.includes('Shift');
  const keyPart = parts.find((p) => p !== 'Mod' && p !== 'Alt' && p !== 'Shift') || '';
  if (!keyPart) return false;
  const hasMod = Boolean(e.ctrlKey || e.metaKey);
  if (hasMod !== wantMod || Boolean(e.altKey) !== wantAlt || Boolean(e.shiftKey) !== wantShift) return false;
  const actualKey = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return actualKey.toLowerCase() === keyPart.toLowerCase();
}

function syncShortcutHintsInDom(): void {
  const map = getActiveShortcutMap();
  const cmdHint = document.querySelector('#cmdPaletteBtn .kbd-hint');
  if (cmdHint) cmdHint.textContent = displayComboLabel(map.cmdPalette || 'Mod+K');
  const aiHint = document.querySelector('#aiDrawerToggleBtn .kbd-hint');
  if (aiHint) aiHint.textContent = displayComboLabel(map.toggleAiDrawer || 'Mod+L');
  const setBtn = document.getElementById('settingsBtn');
  if (setBtn) setBtn.setAttribute('data-tip', `Open CodePulse Settings (${displayComboLabel(map.openSettings || 'Mod+,')}).`);
}

function persistShortcutsToServer(): void {
  void api('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ shortcuts: getCustomShortcutsPatch() })
  }).catch(() => undefined);
}

export function renderShortcutsSettingsUi(conflictMsg = ''): void {
  const host = document.getElementById('shortcutsCustomList');
  const warnEl = document.getElementById('shortcutsConflictAlert');
  if (warnEl) {
    warnEl.textContent = conflictMsg;
    warnEl.classList.toggle('hidden', !conflictMsg);
  }
  if (!host) return;
  const map = getActiveShortcutMap();
  host.innerHTML = SHORTCUT_DEFINITIONS.map((def) => {
    const binding = map[def.id] || def.defaultCombo;
    const isCustom = binding !== def.defaultCombo;
    const isListening = listeningShortcutId === def.id;
    return `
      <div class="list-item shortcut-row">
        <div class="finding-top">
          <div>
            <strong>${escapeHtml(def.label)}</strong>
            <div class="muted" style="font-size:11.5px">${escapeHtml(def.description)}</div>
          </div>
          <div class="row-gap">
            <button type="button" class="btn btn-xs ${isListening ? 'btn-primary' : 'btn-secondary'} shortcut-bind-btn" data-shortcut-id="${escapeHtml(def.id)}" data-tip="Click, then press your preferred key combination">
              ${isListening ? 'Press keys... (Esc cancels)' : escapeHtml(displayComboLabel(binding))}
            </button>
            ${
              isCustom
                ? `<button type="button" class="btn btn-xs btn-ghost shortcut-reset-row-btn" data-shortcut-reset="${escapeHtml(def.id)}" data-tip="Restore default (${escapeHtml(displayComboLabel(def.defaultCombo))})">Reset</button>`
                : ''
            }
          </div>
        </div>
      </div>`;
  }).join('');

  host.querySelectorAll<HTMLButtonElement>('[data-shortcut-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      listeningShortcutId = listeningShortcutId === btn.dataset.shortcutId ? null : btn.dataset.shortcutId || null;
      renderShortcutsSettingsUi();
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-shortcut-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.shortcutReset;
      if (!id) return;
      const next = { ...customShortcuts };
      delete next[id];
      listeningShortcutId = null;
      setCustomShortcuts(next, true);
      persistShortcutsToServer();
      renderShortcutsSettingsUi();
      showToast('ok', 'Restored default shortcut.');
    });
  });
}

export function resetAllShortcutsUi(): void {
  listeningShortcutId = null;
  setCustomShortcuts({}, true);
  persistShortcutsToServer();
  renderShortcutsSettingsUi();
  showToast('ok', 'All keyboard shortcuts reset to defaults.');
}

export function registerKeyboardShortcuts(deps: {
  openCommandPalette: () => void;
  openSettingsModal: (pane: string) => void;
  autofixFinding: (id: string) => Promise<void>;
  generateTestsForFinding: (file: string, id: string) => Promise<void>;
  suppressToBaseline: (id: string) => Promise<void>;
  switchTab: (tab: string) => void;
  toggleSidebar: () => void;
  toggleZenMode: (force?: boolean) => void;
  toggleAiDrawer: () => void;
  toggleTerminal?: () => void;
  openSavedReportUi: () => void;
  openGitUrlModal: () => void;
  setSeoStudioSubMode: (mode: 'code' | 'live' | 'history') => void;
  runFullAudit: () => void;
  closeAllDropdowns: () => void;
}): void {
  const TAB_ORDER = ['findings', 'graph', 'mainAudit', 'trends', 'seoGeo', 'docs', 'rules', 'bridge'];
  syncShortcutHintsInDom();

  const canRunChord = () => {
    if (listeningShortcutId) return false;
    const tag = document.activeElement?.tagName.toLowerCase() || '';
    if (['input', 'textarea', 'select'].includes(tag)) return false;
    if ((document.activeElement as HTMLElement | null)?.isContentEditable) return false;
    if (document.querySelector('dialog[open]')) return false;
    return true;
  };
  const chordTab = (tab: string) => () => {
    if (!canRunChord()) return;
    deps.switchTab(tab);
  };
  tinykeys(window, {
    'g f': chordTab('findings'),
    'g g': chordTab('graph'),
    'g m': chordTab('mainAudit'),
    'g t': chordTab('trends'),
    'g s': chordTab('seoGeo'),
    'g d': chordTab('docs'),
    'g r': chordTab('rules'),
    'g b': chordTab('bridge')
  });

  document.addEventListener('keydown', (e) => {
    // Capture custom keybinding while user clicked "Press keys..." inside Settings -> Shortcuts
    if (listeningShortcutId) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        listeningShortcutId = null;
        renderShortcutsSettingsUi();
        return;
      }
      const combo = comboFromKeyboardEvent(e);
      if (!combo) return;
      const activeMap = getActiveShortcutMap();
      const conflict = SHORTCUT_DEFINITIONS.find(
        (d) => d.id !== listeningShortcutId && normalizeComboString(activeMap[d.id] || d.defaultCombo) === combo
      );
      if (conflict) {
        renderShortcutsSettingsUi(
          `${displayComboLabel(combo)} is already assigned to "${conflict.label}". Choose another key combination or reset "${conflict.label}" first.`
        );
        return;
      }
      const next = { ...customShortcuts, [listeningShortcutId]: combo };
      listeningShortcutId = null;
      setCustomShortcuts(next, true);
      persistShortcutsToServer();
      renderShortcutsSettingsUi();
      showToast('ok', `Shortcut updated to ${displayComboLabel(combo)}.`);
      return;
    }

    if (e.key === 'Escape') {
      deps.closeAllDropdowns();
      if (document.body.classList.contains('zen-mode')) {
        deps.toggleZenMode(false);
      }
      return;
    }

    const activeTag = document.activeElement?.tagName.toLowerCase() || '';
    const inTextField = ['input', 'textarea', 'select'].includes(activeTag);
    const hasOpenModal = Boolean(document.querySelector('dialog[open]'));
    const map = getActiveShortcutMap();

    // Global modifier shortcuts work anytime unless binding a shortcut
    const runGlobalMatch = (): boolean => {
      if (matchesCombo(e, map.cmdPalette!)) {
        deps.openCommandPalette();
        return true;
      }
      if (matchesCombo(e, map.openSettings!)) {
        deps.openSettingsModal('general');
        return true;
      }
      if (matchesCombo(e, map.toggleSidebar!)) {
        deps.toggleSidebar();
        return true;
      }
      if (matchesCombo(e, map.toggleZen!)) {
        deps.toggleZenMode();
        return true;
      }
      if (matchesCombo(e, map.toggleAiDrawer!)) {
        deps.toggleAiDrawer();
        return true;
      }
      if (deps.toggleTerminal && matchesCombo(e, map.toggleTerminal!)) {
        deps.toggleTerminal();
        return true;
      }
      if (matchesCombo(e, map.openSavedReport!)) {
        deps.openSavedReportUi();
        return true;
      }
      if (matchesCombo(e, map.addRepo!)) {
        document.getElementById('addRepoBtn')?.click();
        return true;
      }
      if (matchesCombo(e, map.liveBrowserAudit!)) {
        deps.switchTab('seoGeo');
        deps.setSeoStudioSubMode('live');
        return true;
      }
      if (matchesCombo(e, map.openGitUrl!)) {
        deps.openGitUrlModal();
        return true;
      }
      if (matchesCombo(e, map.runFullAudit!)) {
        deps.runFullAudit();
        return true;
      }
      return false;
    };

    if ((e.ctrlKey || e.metaKey || e.altKey) && runGlobalMatch()) {
      e.preventDefault();
      return;
    }

    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && /^[1-8]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const targetTab = TAB_ORDER[idx];
      if (targetTab) {
        e.preventDefault();
        deps.switchTab(targetTab);
        return;
      }
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'f') {
      if (document.getElementById('tab-findings')?.classList.contains('active')) {
        e.preventDefault();
        document.getElementById('findingsSearchInput')?.focus();
        return;
      }
      if (document.getElementById('tab-docs')?.classList.contains('active')) {
        e.preventDefault();
        document.getElementById('docsSearchInput')?.focus();
        return;
      }
    }

    if (inTextField || hasOpenModal) return;

    if (matchesCombo(e, map.focusSearch!)) {
      if (document.getElementById('tab-findings')?.classList.contains('active')) {
        e.preventDefault();
        document.getElementById('findingsSearchInput')?.focus();
        return;
      }
    }

    const ids = state.visibleFindingIds;
    if (ids.length === 0) return;

    const currentId = ids[state.activeFindingIndex] ?? ids[0];
    if (!currentId) return;

    if (e.key === 'j') {
      e.preventDefault();
      state.activeFindingIndex = Math.min(ids.length - 1, state.activeFindingIndex + 1);
      highlightActiveFindingRow();
    } else if (e.key === 'k') {
      e.preventDefault();
      state.activeFindingIndex = Math.max(0, state.activeFindingIndex - 1);
      highlightActiveFindingRow();
    } else if (e.key === 'Enter' || e.key === 'd') {
      e.preventDefault();
      void openSplitDiffModal(currentId);
    } else if (e.key === 'f') {
      e.preventDefault();
      void deps.autofixFinding(currentId);
    } else if (e.key === 't') {
      e.preventDefault();
      const job = (state.selectedJobId && state.fullJobCache[state.selectedJobId]) || state.jobs.find((j) => j.id === state.selectedJobId);
      const found = job?.resultJson?.findings.find((x) => x.id === currentId);
      if (found) void deps.generateTestsForFinding(found.file, currentId);
    } else if (e.key === 'w') {
      e.preventDefault();
      void deps.suppressToBaseline(currentId);
    }
  });
}
