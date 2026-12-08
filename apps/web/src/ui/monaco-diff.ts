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
      opts: {
        original: string;
        modified: string;
        language?: string;
        theme?: string;
        fontSize?: number;
        tabSize?: number;
        wordWrap?: boolean;
        renderSideBySide?: boolean;
        marker?: { line: number; endLine?: number; severity?: string; message: string };
      }
    ) => { getModifiedValue: () => string; dispose: () => void };
  };
};

let cachedMonacoWorkerUrl: string | null = null;
if (!g.MonacoEnvironment) {
  g.MonacoEnvironment = {
    getWorker() {
      if (!cachedMonacoWorkerUrl) {
        const blob = new Blob(['self.onmessage = function() {};'], { type: 'application/javascript' });
        cachedMonacoWorkerUrl = URL.createObjectURL(blob);
      }
      return new Worker(cachedMonacoWorkerUrl);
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
    const isLight = ['light', 'paper', 'blush', 'solarized'].includes(opts.theme || '');
    const diffEditor = monaco.editor.createDiffEditor(container, {
      theme: isLight ? 'vs' : 'vs-dark',
      automaticLayout: true,
      readOnly: false,
      originalEditable: false,
      renderSideBySide: opts.renderSideBySide !== false,
      wordWrap: opts.wordWrap ? 'on' : 'off',
      minimap: { enabled: false },
      fontSize: typeof opts.fontSize === 'number' ? opts.fontSize : 13,
      fontFamily: "'JetBrains Mono', monospace",
      scrollBeyondLastLine: false
    });
    const lang = guessMonacoLang(opts.language);
    const origModel = monaco.editor.createModel(opts.original, lang);
    const modModel = monaco.editor.createModel(opts.modified, lang);
    if (typeof opts.tabSize === 'number') {
      origModel.updateOptions({ tabSize: opts.tabSize });
      modModel.updateOptions({ tabSize: opts.tabSize });
    }
    diffEditor.setModel({ original: origModel, modified: modModel });
    if (opts.marker) {
      const sev =
        opts.marker.severity === 'critical' || opts.marker.severity === 'high'
          ? monaco.MarkerSeverity.Error
          : opts.marker.severity === 'medium'
            ? monaco.MarkerSeverity.Warning
            : monaco.MarkerSeverity.Info;
      const startLn = Math.max(1, opts.marker.line);
      const endLn = Math.max(startLn, opts.marker.endLine ?? startLn);
      const markers = [
        {
          severity: sev,
          startLineNumber: startLn,
          startColumn: 1,
          endLineNumber: endLn,
          endColumn: 120,
          message: opts.marker.message,
          source: 'CodePulse'
        }
      ];
      monaco.editor.setModelMarkers(origModel, 'codepulse', markers);
      monaco.editor.setModelMarkers(modModel, 'codepulse', markers);
    }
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
