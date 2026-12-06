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
    }),
    vscode.commands.registerCommand('codepulse.testSuiteAudit', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) return;
      try {
        const reg = await apiFetch<{ repo: { id: string } }>('/api/repos', {
          method: 'POST',
          body: JSON.stringify({ name: folder.name, localPath: folder.uri.fsPath })
        });
        await apiFetch('/api/jobs', {
          method: 'POST',
          body: JSON.stringify({ repoId: reg.repo.id, target: 'local_uncommitted', mode: 'test-suite' })
        });
        void vscode.window.showInformationMessage('CodePulse Test Suite & Coverage Audit queued.');
        setTimeout(() => void refreshDiagnostics(), 4000);
      } catch (err) {
        void vscode.window.showErrorMessage(`CodePulse Test Suite Audit failed: ${(err as Error).message}`);
      }
    }),
    vscode.commands.registerCommand('codepulse.inspectBlastRadius', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      const editor = vscode.window.activeTextEditor;
      if (!folder) return;
      const rel = editor ? path.relative(folder.uri.fsPath, editor.document.uri.fsPath).replace(/\\/g, '/') : '';
      try {
        const reposRes = await apiFetch<{ repos: Array<{ id: string; localPath?: string }> }>('/api/repos');
        const wsPath = path.resolve(folder.uri.fsPath).toLowerCase();
        const repo = reposRes.repos.find((r) => r.localPath && path.resolve(r.localPath).toLowerCase() === wsPath);
        if (!repo) {
          void vscode.window.showWarningMessage('Workspace is not yet registered in CodePulse. Run "Scan Workspace" first.');
          return;
        }
        const graphRes = await apiFetch<{
          nodes?: Array<{ id: string; file?: string; label?: string }>;
          edges?: Array<{ from: string; to: string; kind?: string }>;
        }>(`/api/repos/${encodeURIComponent(repo.id)}/graph`);
        const fileNodes = (graphRes.nodes ?? []).filter((n) => !rel || n.file === rel || n.id.includes(rel));
        const output = vscode.window.createOutputChannel('CodePulse Blast Radius');
        output.clear();
        output.appendLine(`CodePulse AST Blast Radius (${rel || folder.name})`);
        output.appendLine(`Matched symbols: ${fileNodes.length} | Graph edges: ${(graphRes.edges ?? []).length}`);
        for (const node of fileNodes.slice(0, 40)) {
          const outbound = (graphRes.edges ?? []).filter((e) => e.from === node.id).length;
          const inbound = (graphRes.edges ?? []).filter((e) => e.to === node.id).length;
          output.appendLine(` - ${node.label ?? node.id} (${node.file ?? 'repo'}): in=${inbound}, out=${outbound}`);
        }
        output.show(true);
      } catch (err) {
        void vscode.window.showErrorMessage(`CodePulse Blast Radius lookup failed: ${(err as Error).message}`);
      }
    }),
    vscode.commands.registerCommand('codepulse.openTerminal', () => {
      const term = vscode.window.createTerminal({ name: 'CodePulse Cockpit CLI' });
      term.show();
      term.sendText('npx @codepulse-oss/cli status');
    }),
    vscode.commands.registerCommand('codepulse.explainFinding', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        void vscode.window.showInformationMessage('Open a file with CodePulse diagnostics first.');
        return;
      }
      const diags = diagnostics.get(editor.document.uri) ?? [];
      if (diags.length === 0) {
        void vscode.window.showInformationMessage('No active CodePulse diagnostics on this file.');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        diags.map((d) => ({
          label: `Line ${d.range.start.line + 1}: ${d.message.slice(0, 90)}`,
          description: String(d.code ?? 'codepulse'),
          detail: d.message
        })),
        { placeHolder: 'Select a CodePulse finding to inspect' }
      );
      if (picked) {
        const output = vscode.window.createOutputChannel('CodePulse Finding Details');
        output.clear();
        output.appendLine(picked.label);
        output.appendLine(`Rule/Finding ID: ${picked.description}`);
        output.appendLine(picked.detail ?? '');
        output.show(true);
      }
    })
  );

  void refreshDiagnostics();
}

export function deactivate(): void {}
