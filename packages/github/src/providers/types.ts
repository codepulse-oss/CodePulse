import crypto from 'node:crypto';
import { maskSecrets, trimTrailingSlashes, type ReviewFinding } from '@codepulse-oss/core';

export type GitForgeId =
  | 'github'
  | 'gitlab'
  | 'bitbucket'
  | 'azure-devops'
  | 'gitea'
  | 'generic-git';

export interface GitForgeConfig {
  provider: GitForgeId;
  token: string;
  username?: string;
  baseUrl?: string;
  organization?: string;
  project?: string;
  webhookSecret?: string;
  /** Optional explicit allowlist for self-hosted HTTP LAN instances */
  allowedInsecureHosts?: string[];
  allowInsecureLanHttp?: boolean;
  fetchImpl?: typeof fetch;
}

export interface ForgeIdentity {
  provider: GitForgeId;
  handle: string;
  displayName?: string;
  instanceUrl: string;
  organizations?: string[];
}

export interface ForgeRepoRef {
  owner: string;
  repo: string;
  project?: string;
  fullName?: string;
}

export interface ForgeRepoSummary {
  provider: GitForgeId;
  id: string;
  owner: string;
  repo: string;
  fullName: string;
  webUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
}

export interface ForgePrSummary {
  id: number;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  headSha?: string;
  baseSha?: string;
  webUrl: string;
  state: string;
  author?: string;
}

export interface ForgeDiffFile {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  patch: string;
}

export interface ForgePullRequestDiff {
  prId: number;
  title: string;
  headSha: string;
  baseSha: string;
  unifiedDiff: string;
  files: ForgeDiffFile[];
}

export interface ForgeInlineFinding {
  file: string;
  line: number;
  severity: ReviewFinding['severity'];
  title: string;
  body: string;
  recommendation?: string;
  patchSuggestion?: string;
}

export interface ForgeGateStatus {
  state: 'pending' | 'success' | 'failure' | 'error';
  context: string;
  description: string;
  targetUrl?: string;
}

export interface ForgeAutoFixRequest {
  sourceBranch: string;
  targetBranch: string;
  title: string;
  description: string;
  commitMessage: string;
  filePath: string;
  updatedContent: string;
}

export interface ForgeWebhookEvent {
  provider: GitForgeId;
  eventType: 'push' | 'pull_request' | 'comment' | 'unknown';
  repoFullName: string;
  owner: string;
  repo: string;
  prNumber?: number;
  headSha?: string;
  baseRef?: string;
  headRef?: string;
  commentBody?: string;
  commentId?: string | number;
}

export interface ForgeSetupGuide {
  provider: GitForgeId;
  displayName: string;
  requiredScopes: string[];
  tokenUrlHint: string;
  botNotes: string;
}

export interface GitForgeProvider {
  readonly id: GitForgeId;
  readonly displayName: string;
  verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity>;
  listRepositories(cfg: GitForgeConfig): Promise<ForgeRepoSummary[]>;
  listOpenPullRequests(cfg: GitForgeConfig, repoRef: ForgeRepoRef): Promise<ForgePrSummary[]>;
  getPullRequestDiff(cfg: GitForgeConfig, repoRef: ForgeRepoRef, prId: number): Promise<ForgePullRequestDiff>;
  postInlineReviewComments(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    prId: number,
    findings: ForgeInlineFinding[],
    summaryMarkdown: string
  ): Promise<{ postedCount: number; summaryId?: string | number }>;
  updateCommitStatus(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    sha: string,
    gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean; statusUrl?: string }>;
  createAutoFixPullRequest(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }>;
  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string, secret: string): boolean;
  parseWebhookEvent(headers: Record<string, string | string[] | undefined>, rawBody: string): ForgeWebhookEvent | null;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function normalizeHostname(hostname: string): string {
  const noBrackets = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return noBrackets.startsWith('::ffff:') ? noBrackets.slice(7) : noBrackets;
}

function isPrivateLanHost(hostname: string): boolean {
  const raw = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const h = normalizeHostname(raw);
  if (LOOPBACK_HOSTS.has(h) || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\./.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^(?:fc|fd)[0-9a-f]{0,2}:/i.test(raw)) return true;
  return h.endsWith('.local') || h.endsWith('.internal');
}

function isBlockedMetadataHost(hostname: string): boolean {
  const raw = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const h = normalizeHostname(raw);
  return (
    h === '169.254.169.254' ||
    h.startsWith('169.254.') ||
    h === 'metadata.google.internal' ||
    h === 'metadata.azure.internal' ||
    h === '100.100.100.200' ||
    h === '0.0.0.0' ||
    raw === '::' ||
    raw.startsWith('fe80:') ||
    h.startsWith('fe80:')
  );
}

/**
 * Normalize & validate forge base URL against SSRF & insecure plaintext transport rules.
 */
export function assertSafeForgeBaseUrl(
  rawUrl: string,
  options: { allowInsecureLanHttp?: boolean; allowedInsecureHosts?: string[] } = {}
): string {
  const trimmed = trimTrailingSlashes(rawUrl.trim());
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid forge base URL "${rawUrl}"`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Forge base URL must not embed credentials.');
  }
  const host = normalizeHostname(parsed.hostname);
  if (isBlockedMetadataHost(parsed.hostname)) {
    throw new Error(`Blocked restricted metadata host "${host}"`);
  }
  if (parsed.protocol === 'https:') {
    return `${parsed.protocol}//${parsed.host}${trimTrailingSlashes(parsed.pathname)}`;
  }
  if (parsed.protocol === 'http:') {
    const explicitlyAllowed = (options.allowedInsecureHosts ?? []).some((x) => normalizeHostname(x) === host);
    const lanAllowed = Boolean(options.allowInsecureLanHttp) && isPrivateLanHost(parsed.hostname);
    if (LOOPBACK_HOSTS.has(host) || explicitlyAllowed || lanAllowed) {
      return `${parsed.protocol}//${parsed.host}${trimTrailingSlashes(parsed.pathname)}`;
    }
    throw new Error(`Insecure http:// forge URL "${host}" rejected. Use https:// or explicitly allow LAN host in Settings.`);
  }
  throw new Error(`Unsupported protocol "${parsed.protocol}" for Git forge.`);
}

export function timingSafeHexEquals(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (!normA || normA.length !== normB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(normA, 'utf8'), Buffer.from(normB, 'utf8'));
}

export function verifyHmacSha256Signature(
  rawBody: string,
  secret: string,
  providedHeader: string | undefined,
  prefix = ''
): boolean {
  if (!secret || !providedHeader) return false;
  const actual = providedHeader.trim();
  const digest = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const expected = prefix ? `${prefix}${digest}` : digest;
  return timingSafeHexEquals(actual, expected) || timingSafeHexEquals(actual, digest);
}

export function readHeaderCaseInsensitive(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

export function sanitizeForgeCommentMarkdown(markdown: string): string {
  return maskSecrets(markdown);
}
