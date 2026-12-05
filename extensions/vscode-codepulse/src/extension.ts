import * as vscode from 'vscode';
import * as path from 'node:path';

interface RemoteFinding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  body: string;
  file: string;
  line_start: number;
  line_end: number;
  recommendation: string;
  reachability?: string;
  status: string;
}

function getConfig() {
  const cfg = vscode.workspace.getConfiguration('codepulse');
  const serverUrl = (cfg.get<string>('serverUrl') || 'http://127.0.0.1:4310').replace(/\/+$/, '');
  const authToken = cfg.get<string>('authToken') || '';
  return { serverUrl, authToken };
}

async function apiFetch<T>(apiPath: string, init?: RequestInit): Promise<T> {
  const { serverUrl, authToken } = getConfig();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(`${serverUrl}${apiPath}`, {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) {
    throw new Error(`CodePulse HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function mapSeverity(sev: string): vscode.DiagnosticSeverity {
  if (sev === 'critical' || sev === 'high') return vscode.DiagnosticSeverity.Error;
  if (sev === 'medium') return vscode.DiagnosticSeverity.Warning;
  return vscode.DiagnosticSeverity.Information;
}

export function activate(context: vscode.ExtensionContext): void {
  const diagnostics = vscode.languages.createDiagnosticCollection('codepulse');
  context.subscriptions.push(diagnostics);

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.text = '$(shield) CodePulse';
  statusBar.tooltip = 'Open CodePulse Cockpit or Refresh Diagnostics';
  statusBar.command = 'codepulse.refreshDiagnostics';
  statusBar.show();
  context.subscriptions.push(statusBar);

  async function refreshDiagnostics(): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return;
    try {
      const reposRes = await apiFetch<{ repos: Array<{ id: string; localPath?: string }> }>('/api/repos');
      const wsPath = path.resolve(folder.uri.fsPath).toLowerCase();
      const repo = reposRes.repos.find((r) => r.localPath && path.resolve(r.localPath).toLowerCase() === wsPath);
      if (!repo) {
        statusBar.text = '$(shield) CodePulse (Unregistered)';
        return;
      }

      const jobsRes = await apiFetch<{ jobs: Array<{ id: string; repoId: string; status: string }> }>('/api/jobs?limit=20');
      const latestCompleted = jobsRes.jobs.find((j) => j.repoId === repo.id && j.status === 'completed');
      if (!latestCompleted) {
        statusBar.text = '$(shield) CodePulse (Ready)';
        return;
      }

      const detail = await apiFetch<{ job: { resultJson?: { findings: RemoteFinding[]; merge_gate?: { blockers_count: number; high_count: number } } } }>(
        `/api/jobs/${encodeURIComponent(latestCompleted.id)}`
      );
      const findings = (detail.job.resultJson?.findings ?? []).filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed');

      diagnostics.clear();
      const byFile = new Map<string, vscode.Diagnostic[]>();
      for (const f of findings) {
        const absFile = path.resolve(folder.uri.fsPath, f.file);
        const startLine = Math.max(0, (f.line_start || 1) - 1);
        const endLine = Math.max(startLine, (f.line_end || f.line_start || 1) - 1);
        const range = new vscode.Range(startLine, 0, endLine, 200);
        const diag = new vscode.Diagnostic(
          range,
          `[${f.severity.toUpperCase()}] ${f.title} — ${f.recommendation}${f.reachability ? ` (${f.reachability})` : ''}`,
          mapSeverity(f.severity)
        );
        diag.source = 'CodePulse';
        diag.code = f.id;
        const arr = byFile.get(absFile) ?? [];
        arr.push(diag);
        byFile.set(absFile, arr);
      }

      for (const [filePath, list] of byFile.entries()) {
        diagnostics.set(vscode.Uri.file(filePath), list);
      }
      statusBar.text = `$(shield) CodePulse: ${findings.length} open`;
    } catch {
      statusBar.text = '$(shield) CodePulse (Offline)';
    }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('codepulse.refreshDiagnostics', refreshDiagnostics),
    vscode.commands.registerCommand('codepulse.openCockpit', () => {
      const { serverUrl } = getConfig();
      void vscode.env.openExternal(vscode.Uri.parse(serverUrl));
    }),
    vscode.commands.registerCommand('codepulse.scanWorkspace', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) return;
      try {
        const reg = await apiFetch<{ repo: { id: string } }>('/api/repos', {
          method: 'POST',
          body: JSON.stringify({ name: folder.name, localPath: folder.uri.fsPath })
        });
        await apiFetch('/api/jobs', {
          method: 'POST',
          body: JSON.stringify({ repoId: reg.repo.id, target: 'local_uncommitted', mode: 'comprehensive' })
        });
        void vscode.window.showInformationMessage('CodePulse Comprehensive scan queued.');
        setTimeout(() => void refreshDiagnostics(), 4000);
      } catch (err) {
        void vscode.window.showErrorMessage(`CodePulse scan failed: ${(err as Error).message}`);
      }
    }),
    vscode.commands.registerCommand('codepulse.generateUnitTests', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      const editor = vscode.window.activeTextEditor;
      if (!folder || !editor) return;
      const rel = path.relative(folder.uri.fsPath, editor.document.uri.fsPath).replace(/\\/g, '/');
      try {
        const reg = await apiFetch<{ repo: { id: string } }>('/api/repos', {
          method: 'POST',
          body: JSON.stringify({ name: folder.name, localPath: folder.uri.fsPath })
        });
        const gen = await apiFetch<{ suggestedTestPath: string; framework: string; testCode: string }>('/api/testing/generate', {
          method: 'POST',
          body: JSON.stringify({ repoId: reg.repo.id, targetFile: rel, writeToDisk: true })
        });
        const doc = await vscode.workspace.openTextDocument(path.resolve(folder.uri.fsPath, gen.suggestedTestPath));
        await vscode.window.showTextDocument(doc);
        void vscode.window.showInformationMessage(`Generated ${gen.framework} tests at ${gen.suggestedTestPath}`);
      } catch (err) {
        void vscode.window.showErrorMessage(`CodePulse test generation failed: ${(err as Error).message}`);
      }
    })
  );

  void refreshDiagnostics();
}

export function deactivate(): void {}
