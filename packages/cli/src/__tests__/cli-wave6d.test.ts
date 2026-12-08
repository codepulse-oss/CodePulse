import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBoxedSummary,
  parseArgs,
  renderCodePulseBanner,
  renderTerminalQrBridge
} from '../index.js';

test('Wave 6D: CLI Figlet static banner, Boxen gradient summary, --party/--zen/--lan flags & terminal QR render cleanly', async () => {
  const parsed = parseArgs(['ui', '--lan', '--party', '--port', '4399']);
  assert.equal(parsed.command, 'ui');
  assert.equal(parsed.flags.lan, true);
  assert.equal(parsed.flags.party, true);
  assert.equal(parsed.flags.port, '4399');

  const bannerParty = renderCodePulseBanner('3.3.2', { party: true });
  assert.ok(bannerParty.length > 60);

  const bannerZen = renderCodePulseBanner('3.3.2', { zen: true, subtitle: 'Zen Active' });
  assert.ok(bannerZen.includes('CodePulse v3.3.2'));
  assert.ok(bannerZen.includes('Zen Active'));

  const boxed = formatBoxedSummary('PR Guarantee Receipt', ['Verdict: APPROVE', 'Pulse Score: 98/100']);
  assert.ok(boxed.includes('PR Guarantee Receipt'));
  assert.ok(boxed.includes('98/100'));

  const qr = await renderTerminalQrBridge('http://192.168.1.5:4310/?token=abc123');
  assert.ok(qr.length > 50);
});
