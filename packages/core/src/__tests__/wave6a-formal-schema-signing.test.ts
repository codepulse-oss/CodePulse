import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  GitAdapter,
  applySmtProofVerification,
  applySurgicalSpanEdits,
  formatPatchedSource,
  generateProjectSbom,
  parseGuardExpressionAst,
  renderSarifReport,
  runApiSchemaAudit,
  scanSecretsWithRegistry,
  shutdownSmtSolver,
  signExportBundle,
  validateCodePulseYamlSchema,
  validateSarifDocument,
  validateSbomDocument,
  verifyAuthGuardReachability,
  verifyExportBundle,
  verifyNumericBoundGuard
} from '../index.js';

after(async () => {
  await shutdownSmtSolver();
});

test('Wave 6A: Z3 SMT formally proves numeric vulnerability (counterexample) & suppresses safe guards', async () => {
  const ast = parseGuardExpressionAst('amount > 0 && amount <= 5000');
  assert.ok(ast && ast.kind === 'binary');

  const safeCode = `
    export async function chargeWallet(amount: number) {
      if (amount <= 0) {
        throw new Error('Must be positive');
      }
      return stripe.charges.create({ amount });
    }
  `;
  const safeProof = await verifyNumericBoundGuard({
    variable: 'amount',
    codeWindow: safeCode,
    hazard: 'non_positive'
  });
  assert.equal(safeProof.status, 'safe_unsat');

  const vulnCode = `
    export async function chargeWallet(amount: number) {
      if (amount > 100000) {
        throw new Error('Too big');
      }
      return stripe.charges.create({ amount });
    }
  `;
  const vulnProof = await verifyNumericBoundGuard({
    variable: 'amount',
    codeWindow: vulnCode,
    hazard: 'non_positive'
  });
  assert.equal(vulnProof.status, 'vulnerable_sat');
  assert.ok(vulnProof.counterexample);
  assert.ok(Number(vulnProof.counterexample.amount) <= 0);

  const authBypass = await verifyAuthGuardReachability({
    guardCondition: '!isAuthenticated || hasAdminRole',
    untrustedBooleans: ['isAuthenticated', 'hasAdminRole']
  });
  assert.equal(authBypass.status, 'vulnerable_sat');

  const smtStage = await applySmtProofVerification(
    [
      {
        id: 'fin-safe',
        severity: 'high',
        tier: 'Important / Major',
        confidence: 0.85,
        category: 'finance',
        title: '[CP-FIN-NEGATIVE] Financial parameter "amount" lacks positive finite bounds validation',
        body: 'check',
        file: 'safe.ts',
        line_start: 2,
        line_end: 2,
        source: 'sast',
        rule_id: 'CP-FIN-NEGATIVE',
        blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'validate > 0',
        status: 'open'
      }
    ],
    async () => safeCode
  );
  assert.equal(smtStage.suppressedUnsatCount, 1);
  assert.equal(smtStage.findings.length, 0);
});

test('Wave 6A: OpenAPI Spectral & GraphQL AST audit catch cleartext servers, unpaged root lists, and cyclic DoS', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-wave6a-schema-'));
  try {
    await fs.writeFile(
      path.join(tmpDir, 'openapi.yaml'),
      [
        'openapi: 3.0.3',
        'info:',
        '  title: Sample API',
        '  version: 1.0.0',
        'servers:',
        '  - url: http://api.example.com/v1',
        'paths:',
        '  /users:',
        '    get:',
        '      responses:',
        '        "200":',
        '          description: ok'
      ].join('\n'),
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'schema.graphql'),
      [
        'type User {',
        '  id: ID!',
        '  friends: [User!]!',
        '}',
        'type Query {',
        '  users: [User!]!',
        '}'
      ].join('\n'),
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'server.ts'),
      'const server = new ApolloServer({ typeDefs, resolvers, introspection: true });\n',
      'utf8'
    );

    const findings = await runApiSchemaAudit({
      repoPath: tmpDir,
      files: ['openapi.yaml', 'schema.graphql', 'server.ts']
    });
    const ruleIds = new Set(findings.map((f) => f.rule_id));
    assert.ok(ruleIds.has('CP-API-CLEARTEXT-SERVER'));
    assert.ok(ruleIds.has('CP-GQL-DEEP-NESTING'));
    assert.ok(ruleIds.has('CP-GQL-UNPAGED-LIST'));
    assert.ok(ruleIds.has('CP-GQL-INTROSPECTION'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 6A: zxcvbn-ts detects weak hardcoded passwords, MagicString+Prettier format patches, SPDX+Ajv+Sigstore+isomorphic-git work cleanly', async () => {
  const diags = scanSecretsWithRegistry(
    'src/auth/config.ts',
    `const jwtSecret = 'password123';\nconst safeRef = process.env.JWT_SECRET;\n`
  );
  assert.ok(diags.some((d) => d.ruleId === 'CP-AUTH-WEAK-SECRET' && d.lineStart === 1));
  assert.ok(!diags.some((d) => d.lineStart === 2));

  const edited = applySurgicalSpanEdits('const a:number=1;const b=2;', [
    { start: 15, end: 16, replacement: '42' }
  ]);
  assert.equal(edited.appliedCount, 1);
  const formatted = await formatPatchedSource('sample.ts', edited.updatedContent);
  assert.ok(formatted.includes('const a: number = 42;'));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-wave6a-sbom-'));
  try {
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'app', license: 'MIT' }), 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'package-lock.json'),
      JSON.stringify({
        name: 'app',
        lockfileVersion: 3,
        packages: {
          '': { name: 'app', license: 'MIT' },
          'node_modules/dual-ok': { version: '1.0.0', license: '(MIT OR GPL-3.0-only)' },
          'node_modules/gpl-only': { version: '2.0.0', license: 'GPL-3.0-only' }
        }
      }),
      'utf8'
    );

    const sbom = await generateProjectSbom({ repoPath: tmpDir, format: 'cyclonedx' });
    assert.equal(sbom.licenseConflicts.length, 1);
    assert.equal(sbom.licenseConflicts[0]?.packageName, 'gpl-only');
    assert.equal(validateSbomDocument(sbom.document, 'cyclonedx').valid, true);

    const spdx = await generateProjectSbom({ repoPath: tmpDir, format: 'spdx' });
    assert.equal(validateSbomDocument(spdx.document, 'spdx').valid, true);

    const sarif = renderSarifReport({
      verdict: 'approve',
      summary: 'ok',
      findings: [],
      next_steps: [],
      merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: 'ok' }
    });
    assert.equal(validateSarifDocument(sarif).valid, true);
    assert.equal(validateCodePulseYamlSchema('privacy_firewall: true\npr_review:\n  inline_limit: 20\n').valid, true);
    assert.equal(validateCodePulseYamlSchema('privacy_firewall: "not_bool"').valid, false);

    const att = await signExportBundle({
      artifactName: 'sbom.cdx.json',
      payload: sbom.serializedJson,
      airGapMode: true,
      tufCachePath: path.join(tmpDir, 'tuf-cache')
    });
    assert.equal(att.mode, 'local-sha256-envelope');
    const ver = await verifyExportBundle({ payload: sbom.serializedJson, attestation: att, airGapMode: true });
    assert.equal(ver.verified, true);
    assert.equal(ver.sha256Match, true);

    // isomorphic-git / GitAdapter gracefully handles non-git dir cleanly without throwing
    const gitAdapter = new GitAdapter(tmpDir);
    assert.equal(await gitAdapter.isGitRepo(), false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
