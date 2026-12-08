import type { ReviewFinding, ReviewOutput } from '../types/review.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';

export interface SarifExportOptions {
  toolName?: string;
  toolVersion?: string;
  informationUri?: string;
  repoUri?: string;
}

function mapSeverityToSarifLevel(severity: ReviewFinding['severity']): 'error' | 'warning' | 'note' {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

function mapSeverityToSecurityScore(severity: ReviewFinding['severity']): string {
  switch (severity) {
    case 'critical':
      return '9.5';
    case 'high':
      return '7.8';
    case 'medium':
      return '5.0';
    default:
      return '2.5';
  }
}

function extractCweTags(f: ReviewFinding): string[] {
  const tags = new Set<string>(['security', f.category]);
  const text = `${f.title} ${f.body} ${f.rule_id ?? ''}`;
  const matches = text.match(/CWE-\d+/gi) ?? [];
  for (const m of matches) {
    tags.add(`external/cwe/${m.toLowerCase()}`);
  }
  for (const c of f.compliance_tags ?? []) {
    tags.add(`compliance/${c.toLowerCase()}`);
  }
  return Array.from(tags);
}

/**
 * Emit a spec-compliant SARIF v2.1.0 report for GitHub Security -> Code Scanning (`upload-sarif`).
 */
export function renderSarifReport(output: ReviewOutput, options: SarifExportOptions = {}): Record<string, unknown> {
  const toolName = options.toolName ?? 'CodePulse';
  const toolVersion = options.toolVersion ?? '3.2.0';
  const infoUri = options.informationUri ?? 'https://github.com/codepulse-oss/CodePulse';

  const ruleMap = new Map<string, Record<string, unknown>>();
  const results: Array<Record<string, unknown>> = [];

  for (const f of output.findings) {
    if (f.status === 'dismissed' || f.status === 'verified_fixed' || f.status === 'ignored' || f.status === 'suppressed') continue;
    const ruleId =
      f.rule_id ??
      (f.cwe
        ? `CP-${f.category.toUpperCase()}-${f.cwe.toUpperCase()}`
        : `CP-${f.category.toUpperCase()}-${f.severity.toUpperCase()}`);

    if (!ruleMap.has(ruleId)) {
      ruleMap.set(ruleId, {
        id: ruleId,
        name: ruleId,
        shortDescription: { text: maskSecrets(f.title).slice(0, 120) },
        fullDescription: { text: maskSecrets(f.recommendation).slice(0, 500) },
        help: {
          text: `${maskSecrets(f.recommendation)}\n\nCategory: ${f.category}`,
          markdown: `**Recommendation:** ${maskSecrets(f.recommendation)}`
        },
        defaultConfiguration: {
          level: mapSeverityToSarifLevel(f.severity)
        },
        properties: {
          tags: extractCweTags(f),
          'security-severity': mapSeverityToSecurityScore(f.severity),
          precision: f.confidence >= 0.85 ? 'high' : 'medium'
        }
      });
    }

    const uri = toPosixPath(f.file).replace(/^\/+/, '');
    const resultObj: Record<string, unknown> = {
      ruleId,
      level: mapSeverityToSarifLevel(f.severity),
      message: {
        text: maskSecrets(`${f.title}: ${f.body}`).slice(0, 1200)
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri,
              uriBaseId: '%SRCROOT%'
            },
            region: {
              startLine: Math.max(1, f.line_start),
              endLine: Math.max(Math.max(1, f.line_start), f.line_end)
            }
          }
        }
      ],
      partialFingerprints: {
        primaryLocationLineHash: f.id
      },
      properties: {
        confidence: f.confidence,
        source: f.source,
        ...(f.cveId ? { cveId: f.cveId } : {}),
        ...(f.epssScore !== undefined ? { epssScore: f.epssScore } : {}),
        ...(f.cisaKev !== undefined ? { cisaKev: f.cisaKev } : {}),
        category: f.category,
        blastRadiusRisk: f.blast_radius.risk_score,
        ...(f.reachability ? { reachability: f.reachability } : {}),
        ...(f.call_path && f.call_path.length > 0 ? { callPath: f.call_path } : {}),
        ...(f.compliance_tags && f.compliance_tags.length > 0 ? { complianceTags: f.compliance_tags } : {}),
        ...(f.archeology ? { archeology: f.archeology } : {})
      }
    };

    const isCleanSarifReplacement =
      Boolean(f.patch_suggestion) &&
      !/<<<<<<<\s*SEARCH|=======|>>>>>>>\s*REPLACE|^---\s|^@@\s|^```/m.test(f.patch_suggestion!);
    if (isCleanSarifReplacement && f.patch_suggestion) {
      resultObj.fixes = [
        {
          description: { text: maskSecrets(f.recommendation).slice(0, 300) },
          artifactChanges: [
            {
              artifactLocation: { uri, uriBaseId: '%SRCROOT%' },
              replacements: [
                {
                  deletedRegion: {
                    startLine: Math.max(1, f.line_start),
                    endLine: Math.max(Math.max(1, f.line_start), f.line_end)
                  },
                  insertedContent: { text: maskSecrets(f.patch_suggestion) }
                }
              ]
            }
          ]
        }
      ];
    }

    results.push(resultObj);
  }

  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: toolName,
            version: toolVersion,
            informationUri: infoUri,
            rules: Array.from(ruleMap.values())
          }
        },
        ...(options.repoUri
          ? {
              versionControlProvenance: [{ repositoryUri: options.repoUri }]
            }
          : {}),
        results
      }
    ]
  };
}
