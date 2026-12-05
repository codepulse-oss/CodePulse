import { openSplitDiffModal } from './diff-viewer';
import { state } from './types';
import { highlightActiveFindingRow } from './virtual-list';

export function registerKeyboardShortcuts(deps: {
  openCommandPalette: () => void;
  openSettingsModal: (pane: string) => void;
  autofixFinding: (id: string) => Promise<void>;
  generateTestsForFinding: (file: string, id: string) => Promise<void>;
  suppressToBaseline: (id: string) => Promise<void>;
}): void {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      deps.openCommandPalette();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ',') {
      e.preventDefault();
      deps.openSettingsModal('general');
      return;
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
