import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import {
  generateComplianceEvidenceZip,
  generateExcelAuditWorkbook,
  generateScorecardPng,
  type ReviewOutput
} from '../index.js';

test('Wave 6C: Satori+resvg Scorecard PNG (LTR & Arabic RTL .woff), pure-fflate OOXML .xlsx & fflate compliance .zip work cleanly', async () => {
  const sampleOutput: ReviewOutput = {
    verdict: 'needs-attention',
    summary: 'Found 1 high finding',
    findings: [
      {
        id: 'f-excel-1',
        severity: 'high',
        tier: 'Important / Major',
        confidence: 0.91,
        category: 'security',
        title: 'SQL injection risk',
        body: 'Raw query string',
        file: 'src/db.ts',
        line_start: 14,
        line_end: 14,
        source: 'sast',
        rule_id: 'CP-SQLI',
        cwe: 'CWE-89',
        blast_radius: { risk_score: 75, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Use bound parameters',
        status: 'open'
      }
    ],
    next_steps: [],
    merge_gate: { passed: false, blockers_count: 0, high_count: 1, reason: '1 high' }
  };

  const pngEn = await generateScorecardPng({
    repoName: 'codepulse-demo',
    pulseScore: 86,
    verdict: 'approve',
    openCounts: { critical: 0, high: 1, medium: 2, low: 3 },
    language: 'en'
  });
  assert.equal(pngEn[0], 0x89);
  assert.equal(pngEn[1], 0x50);
  assert.ok(pngEn.length > 3000);

  const pngAr = await generateScorecardPng({
    repoName: 'مشروع-كودبالس',
    pulseScore: 92,
    verdict: 'approve',
    openCounts: { critical: 0, high: 0, medium: 1, low: 0 },
    language: 'ar'
  });
  assert.equal(pngAr[0], 0x89);
  assert.equal(pngAr[1], 0x50);
  assert.ok(pngAr.length > 3000);

  const xlsxBuf = await generateExcelAuditWorkbook({
    repoName: 'codepulse-demo',
    jobId: 'job-xlsx-1',
    mode: 'security',
    output: sampleOutput
  });
  // XLSX is a valid OOXML ZIP archive ('PK') with 4 styled sheets & metadata
  assert.equal(xlsxBuf[0], 0x50);
  assert.equal(xlsxBuf[1], 0x4b);
  assert.ok(xlsxBuf.length > 2000);
  const unzipped = unzipSync(new Uint8Array(xlsxBuf));
  for (const requiredEntry of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml',
    'xl/worksheets/sheet3.xml',
    'xl/worksheets/sheet4.xml'
  ]) {
    assert.ok(requiredEntry in unzipped, `Missing OOXML entry: ${requiredEntry}`);
  }
  const wbEntry = unzipped['xl/workbook.xml'];
  assert.ok(wbEntry);
  const workbookXml = strFromU8(wbEntry);
  assert.ok(workbookXml.includes('name="Summary"'));
  assert.ok(workbookXml.includes('name="Findings"'));
  assert.ok(workbookXml.includes('name="SBOM Licenses"'));
  assert.ok(workbookXml.includes('name="Compliance Matrix"'));
  const sheet2Entry = unzipped['xl/worksheets/sheet2.xml'];
  assert.ok(sheet2Entry);
  const findingsXml = strFromU8(sheet2Entry);
  assert.ok(findingsXml.includes('state="frozen"'));
  assert.ok(findingsXml.includes('<autoFilter ref="A1:K'));

  const zipBuf = await generateComplianceEvidenceZip({
    repoName: 'codepulse-demo',
    markdownReport: '# Audit Report\nClean',
    sarifDoc: { $schema: 'https://example.com', version: '2.1.0', runs: [] },
    sbomJson: '{"bomFormat":"CycloneDX"}',
    excelBuffer: xlsxBuf,
    scorecardPng: pngEn
  });
  assert.equal(zipBuf[0], 0x50);
  assert.equal(zipBuf[1], 0x4b);
  assert.ok(zipBuf.includes(Buffer.from('manifest.sha256.json')));
  assert.ok(zipBuf.includes(Buffer.from('audit-findings.xlsx')));
});

test('Wave 6C: OOXML .xlsx escapes XML entities, strips illegal control chars, and neutralizes formula injection', async () => {
  const adversarialOutput: ReviewOutput = {
    verdict: 'needs-attention',
    summary: 'Adversarial XML & formula check',
    findings: [
      {
        id: 'f-inj-1',
        severity: 'critical',
        tier: 'Blocker / Critical',
        confidence: 0.99,
        category: 'security',
        title: `=cmd|' /C calc'!A0 & <script>"quote"' \x00\x07\x1F`,
        body: 'Formula + XML injection test',
        file: '+1+1',
        line_start: 10,
        line_end: 10,
        source: 'sast',
        rule_id: '@SUM(1,1)',
        cwe: '-2+3',
        blast_radius: { risk_score: 90, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: `\t=HYPERLINK("http://evil") \r=1+1`,
        status: 'open'
      }
    ],
    next_steps: [],
    merge_gate: { passed: false, blockers_count: 1, high_count: 0, reason: '1 critical' }
  };

  const buf = await generateExcelAuditWorkbook({
    repoName: '  =IMPORTXML("http://bad","/")',
    jobId: 'job-ooxml-safe',
    mode: 'security',
    output: adversarialOutput
  });

  const unzipped = unzipSync(new Uint8Array(buf));
  const summaryEntry = unzipped['xl/worksheets/sheet1.xml'];
  const findingsEntry = unzipped['xl/worksheets/sheet2.xml'];
  assert.ok(summaryEntry && findingsEntry);
  const summaryXml = strFromU8(summaryEntry);
  const findingsXml = strFromU8(findingsEntry);

  // Illegal XML 1.0 control chars stripped
  assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(findingsXml), 'Illegal control chars must be stripped');
  // XML entities escaped
  assert.ok(findingsXml.includes('&lt;script&gt;'));
  assert.ok(findingsXml.includes('&amp;'));
  assert.ok(findingsXml.includes('&quot;'));
  assert.ok(findingsXml.includes('&apos;'));
  // Formula triggers neutralized with leading apostrophe (&apos;)
  assert.ok(findingsXml.includes(`&apos;=cmd`), 'Expected =cmd formula neutralized');
  assert.ok(findingsXml.includes(`&apos;+1+1`), 'Expected +1+1 formula neutralized');
  assert.ok(findingsXml.includes(`&apos;@SUM(1,1)`), 'Expected @SUM formula neutralized');
  assert.ok(findingsXml.includes(`&apos;-2+3`), 'Expected -2+3 formula neutralized');
  assert.ok(findingsXml.includes(`&apos;\t=HYPERLINK`), 'Expected tab-prefixed formula neutralized');
  assert.ok(summaryXml.includes(`&apos;  =IMPORTXML`), 'Expected space-padded formula neutralized');
});
