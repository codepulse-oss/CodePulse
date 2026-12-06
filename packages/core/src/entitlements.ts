import crypto from 'node:crypto';
import type { ReviewOutput } from './types/review.js';

export type CoreCapability =
  | 'local_ui'
  | 'docker_server'
  | 'byok_single_key'
  | 'tree_sitter_ast'
  | 'blast_radius'
  | 'sast_rdformat'
  | 'debate_review'
  | 'adversarial_review'
  | 'local_diff_review'
  | 'pr_review'
  | 'main_branch_scan'
  | 'project_docs_generator'
  | 'worktree_autofix'
  | 'markdown_autosave'
  | 'mcp_closed_loop'
  | 'github_poller'
  | 'github_app'
  | 'community_rule_packs';

export type EnterpriseExtensionCapability =
  | 'enterprise_sso_saml'
  | 'enterprise_scim_rbac'
  | 'enterprise_compliance_packs'
  | 'enterprise_multi_tenant_audit';

export type AnyCapability = CoreCapability | EnterpriseExtensionCapability;

export const FREE_CORE_CAPABILITIES: readonly CoreCapability[] = [
  'local_ui',
  'docker_server',
  'byok_single_key',
  'tree_sitter_ast',
  'blast_radius',
  'sast_rdformat',
  'debate_review',
  'adversarial_review',
  'local_diff_review',
  'pr_review',
  'main_branch_scan',
  'project_docs_generator',
  'worktree_autofix',
  'markdown_autosave',
  'mcp_closed_loop',
  'github_poller',
  'github_app',
  'community_rule_packs'
] as const;

export interface EntitlementContext {
  edition: 'community-agpl' | 'commercial-enterprise';
  licenseKeyPresent: boolean;
  orgId?: string;
  enabledEnterpriseCapabilities: Set<EnterpriseExtensionCapability>;
}

/**
 * Pluggable Auth Adapter interface.
 * Community Core ships `LocalTokenAuthAdapter`; Enterprise SSO/SAML/RBAC adapters
 * register cleanly without modifying the core server.
 */
export interface AuthPrincipal {
  subject: string;
  roles: string[];
  tenantId?: string;
}

export interface AuthAdapter {
  readonly name: string;
  authenticate(authHeader: string | undefined): Promise<AuthPrincipal | null>;
}

export class LocalTokenAuthAdapter implements AuthAdapter {
  public readonly name = 'local-token';
  constructor(private readonly expectedToken?: string) {}

  async authenticate(authHeader: string | undefined): Promise<AuthPrincipal | null> {
    if (!this.expectedToken) {
      return { subject: 'local-user', roles: ['admin'] };
    }
    const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
    const expectedHash = crypto.createHash('sha256').update(this.expectedToken).digest();
    const tokenHash = crypto.createHash('sha256').update(token).digest();
    if (!crypto.timingSafeEqual(tokenHash, expectedHash)) return null;
    return { subject: 'api-token-user', roles: ['admin'] };
  }
}

/**
 * Pluggable Multi-Tenant Cloud Telemetry & Org Audit Export interface.
 */
export interface OrgAuditEvent {
  timestamp: string;
  orgId?: string;
  repoId: string;
  jobId: string;
  action: string;
  verdict?: string;
  blockersCount?: number;
}

export interface TelemetrySink {
  readonly name: string;
  emitAuditEvent(event: OrgAuditEvent): Promise<void>;
  exportReport?(output: ReviewOutput, metadata: Record<string, string>): Promise<void>;
}

export class EntitlementRegistry {
  private authAdapter: AuthAdapter = new LocalTokenAuthAdapter(process.env.CODEPULSE_AUTH_TOKEN || undefined);
  private readonly telemetrySinks: TelemetrySink[] = [];
  private readonly enterpriseCapabilities = new Set<EnterpriseExtensionCapability>();
  private edition: EntitlementContext['edition'] = 'community-agpl';

  /**
   * Core capabilities are ALWAYS enabled and can never be gated or paywalled.
   */
  isAllowed(capability: AnyCapability): boolean {
    if ((FREE_CORE_CAPABILITIES as readonly string[]).includes(capability)) {
      return true;
    }
    return this.enterpriseCapabilities.has(capability as EnterpriseExtensionCapability);
  }

  enableEnterprisePack(capabilities: EnterpriseExtensionCapability[]): void {
    this.edition = 'commercial-enterprise';
    for (const cap of capabilities) {
      this.enterpriseCapabilities.add(cap);
    }
  }

  getContext(): EntitlementContext {
    return {
      edition: this.edition,
      licenseKeyPresent: this.edition === 'commercial-enterprise',
      enabledEnterpriseCapabilities: new Set(this.enterpriseCapabilities)
    };
  }

  registerAuthAdapter(adapter: AuthAdapter): void {
    this.authAdapter = adapter;
  }

  getAuthAdapter(): AuthAdapter {
    return this.authAdapter;
  }

  registerTelemetrySink(sink: TelemetrySink): void {
    this.telemetrySinks.push(sink);
  }

  async publishAuditEvent(event: OrgAuditEvent): Promise<void> {
    for (const sink of this.telemetrySinks) {
      await sink.emitAuditEvent(event).catch(() => undefined);
    }
  }
}

export const defaultEntitlements = new EntitlementRegistry();
