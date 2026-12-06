import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArgs, resolveCliTargetContext } from '../index.js';

test('CLI parseArgs and resolveCliTargetContext support remote Repo & PR URLs without cloning in preview mode', async () => {
  const { command, rest, flags } = parseArgs([
    'scan',
    'https://github.com/codepulse-oss/CodePulse',
    '--mode',
    'fast',
    '--format',
    'sarif',
    '--out',
    'report.sarif'
  ]);
  assert.equal(command, 'scan');
  assert.equal(flags.mode, 'fast');
  assert.equal(flags.format, 'sarif');

  const ctxRepo = await resolveCliTargetContext(rest, flags, { cloneRemote: false });
  assert.equal(ctxRepo.repoName, 'codepulse-oss/CodePulse');
  assert.equal(ctxRepo.parsedRemote?.provider, 'github');
  assert.equal(ctxRepo.parsedRemote?.kind, 'repo');

  const prParsed = parseArgs(['review', 'https://github.com/org/app/pull/123', '--mode', 'ultrareview']);
  const ctxPr = await resolveCliTargetContext(prParsed.rest, prParsed.flags, { cloneRemote: false });
  assert.equal(ctxPr.prNumber, 123);
  assert.equal(ctxPr.parsedRemote?.kind, 'pr');

  // Reject unsafe CLI flag injection or file:// URLs cleanly
  await assert.rejects(() =>
    resolveCliTargetContext([], { url: 'file:///etc/passwd' }, { cloneRemote: false })
  );
  await assert.rejects(() =>
    resolveCliTargetContext([], { url: '--upload-pack=sh' }, { cloneRemote: false })
  );
});
