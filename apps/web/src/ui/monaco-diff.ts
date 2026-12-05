import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import 'monaco-editor/esm/vs/language/typescript/monaco.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/sql/sql.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution.js';

// Self-contained worker fallback so Monaco runs offline inside Electron without CDN or external workers
const g = globalThis as unknown as {
  MonacoEnvironment?: { getWorker: () => Worker };
  CodePulseMonacoDiff?: {
    mount: (
      container: HTMLElement,
      opts: { original: string; modified: string; language?: string; theme?: string }
    ) => { getModifiedValue: () => string; dispose: () => void };
  };
};

if (!g.MonacoEnvironment) {
  g.MonacoEnvironment = {
    getWorker() {
      const blob = new Blob(['self.onmessage = function() {};'], { type: 'application/javascript' });
      return new Worker(URL.createObjectURL(blob));
    }
  };
}

function guessMonacoLang(fileOrLang?: string): string {
  const s = (fileOrLang || '').toLowerCase();
  if (s.endsWith('.py') || s === 'python') return 'python';
  if (s.endsWith('.go') || s === 'go') return 'go';
  if (s.endsWith('.sql') || s === 'sql') return 'sql';
  if (s.endsWith('.yml') || s.endsWith('.yaml') || s === 'yaml') return 'yaml';
  if (s.endsWith('.js') || s.endsWith('.jsx') || s.endsWith('.mjs')) return 'javascript';
  return 'typescript';
}

g.CodePulseMonacoDiff = {
  mount(container, opts) {
    container.innerHTML = '';
    const diffEditor = monaco.editor.createDiffEditor(container, {
      theme: opts.theme === 'light' || opts.theme === 'paper' ? 'vs' : 'vs-dark',
      automaticLayout: true,
      readOnly: false,
      originalEditable: false,
      renderSideBySide: true,
      minimap: { enabled: false },
      fontSize: 12,
      fontFamily: "'JetBrains Mono', monospace",
      scrollBeyondLastLine: false
    });
    const lang = guessMonacoLang(opts.language);
    const origModel = monaco.editor.createModel(opts.original, lang);
    const modModel = monaco.editor.createModel(opts.modified, lang);
    diffEditor.setModel({ original: origModel, modified: modModel });
    return {
      getModifiedValue: () => modModel.getValue(),
      dispose: () => {
        diffEditor.dispose();
        origModel.dispose();
        modModel.dispose();
      }
    };
  }
};
