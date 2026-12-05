import { openSplitDiffModal } from './diff-viewer';
import { state } from './types';
import { highlightActiveFindingRow } from './virtual-list';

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
  openSavedReportUi: () => void;
  openGitUrlModal: () => void;
  setSeoStudioSubMode: (mode: 'code' | 'live' | 'history') => void;
  runFullAudit: () => void;
  closeAllDropdowns: () => void;
}): void {
  const TAB_ORDER = ['findings', 'graph', 'mainAudit', 'trends', 'seoGeo', 'docs', 'rules', 'bridge'];

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const keyLower = e.key.toLowerCase();

    if (e.key === 'Escape') {
      deps.closeAllDropdowns();
      if (document.body.classList.contains('zen-mode')) {
        deps.toggleZenMode(false);
      }
      return;
    }

    if (mod && keyLower === 'k') {
      e.preventDefault();
      deps.openCommandPalette();
      return;
    }
    if (mod && e.key === ',') {
      e.preventDefault();
      deps.openSettingsModal('general');
      return;
    }
    if (mod && !e.shiftKey && keyLower === 'b') {
      e.preventDefault();
      deps.toggleSidebar();
      return;
    }
    if (mod && e.shiftKey && keyLower === 'z') {
      e.preventDefault();
      deps.toggleZenMode();
      return;
    }
    if (mod && !e.shiftKey && keyLower === 'l') {
      e.preventDefault();
      deps.toggleAiDrawer();
      return;
    }
    if (mod && e.shiftKey && keyLower === 'o') {
      e.preventDefault();
      deps.openSavedReportUi();
      return;
    }
    if (mod && !e.shiftKey && keyLower === 'o') {
      e.preventDefault();
      document.getElementById('addRepoBtn')?.click();
      return;
    }
    if (mod && e.shiftKey && keyLower === 'l') {
      e.preventDefault();
      deps.switchTab('seoGeo');
      deps.setSeoStudioSubMode('live');
      return;
    }
    if (mod && e.shiftKey && keyLower === 'u') {
      e.preventDefault();
      deps.openGitUrlModal();
      return;
    }
    if (mod && e.shiftKey && keyLower === 'a') {
      e.preventDefault();
      deps.runFullAudit();
      return;
    }
    if (mod && !e.shiftKey && /^[1-8]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const targetTab = TAB_ORDER[idx];
      if (targetTab) {
        e.preventDefault();
        deps.switchTab(targetTab);
        return;
      }
    }
    if (mod && !e.shiftKey && keyLower === 'f') {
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

    const activeTag = document.activeElement?.tagName.toLowerCase() || '';
    if (['input', 'textarea', 'select'].includes(activeTag)) return;
    if (document.querySelector('dialog[open]')) return;

    const ids = state.visibleFindingIds;
    if (e.key === '/' && document.getElementById('tab-findings')?.classList.contains('active')) {
      e.preventDefault();
      document.getElementById('findingsSearchInput')?.focus();
      return;
    }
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
