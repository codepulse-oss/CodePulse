/**
 * @codepulse-oss/mcp-client-sdk (MIT Licensed)
 * Lightweight closed-loop client helper for connecting proprietary IDEs, CI scripts,
 * and external AI agents to a local or remote CodePulse server/MCP instance.
 */
export interface CodePulseJobRequest {
  repoId?: string;
  repoPath: string;
  target?: 'local_uncommitted' | 'branch_diff' | 'pr' | 'main_full' | 'directory';
  mode?: 'fast' | 'deep' | 'comprehensive' | 'debate' | 'adversarial' | 'security' | 'docs' | 'seo-geo' | 'test-suite';
  auditDepth?: 'standard' | 'exhaustive_fortress';
  baseRef?: string;
  headRef?: string;
}

export interface CodePulseClientConfig {
  baseUrl?: string;
  authToken?: string;
  fetchImpl?: typeof fetch;
}

export class CodePulseHttpClient {
  private readonly baseUrl: string;
  private readonly authToken?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: CodePulseClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? 'http://127.0.0.1:4310').replace(/\/$/, '');
    this.authToken = config.authToken;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.authToken) h.Authorization = `Bearer ${this.authToken}`;
    return h;
  }

  async startScan(req: CodePulseJobRequest): Promise<{ job: { id: string; status: string } }> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/jobs`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(req)
    });
    if (!res.ok) throw new Error(`startScan failed (${res.status})`);
    return (await res.json()) as { job: { id: string; status: string } };
  }

  async getJob(jobId: string): Promise<{ job: Record<string, unknown> }> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}`, {
      headers: this.headers()
    });
    if (!res.ok) throw new Error(`getJob failed (${res.status})`);
    return (await res.json()) as { job: Record<string, unknown> };
  }

  async revalidate(repoId: string, baseScanId?: string): Promise<Record<string, unknown>> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/revalidate`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ repoId, baseScanId, target: 'local_uncommitted' })
    });
    if (!res.ok) throw new Error(`revalidate failed (${res.status})`);
    return (await res.json()) as Record<string, unknown>;
  }
}
