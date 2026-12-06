import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createCodePulseServer } from '../index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../../public');
const ALL_LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'ja', 'ko', 'pt', 'zh'] as const;

test('i18n dictionary defaults to English (en), sets RTL only for ar, and has 100% key parity across all 9 locales', async () => {
  const sandbox: { globalThis: Record<string, unknown> } = { globalThis: {} };
  for (const loc of ALL_LOCALES) {
    const raw = await fs.readFile(path.join(publicDir, 'i18n', `${loc}.js`), 'utf8');
    vm.runInNewContext(raw, sandbox);
  }
  const i18nRaw = await fs.readFile(path.join(publicDir, 'i18n.js'), 'utf8');
  vm.runInNewContext(i18nRaw, sandbox);

  const bundle = sandbox.globalThis.CODEPULSE_I18N as {
    DEFAULT_LOCALE: string;
    LOCALE_META: Record<string, { label: string; dir: string }>;
    I18N: Record<string, Record<string, string>>;
  };

  assert.equal(bundle.DEFAULT_LOCALE, 'en');
  assert.deepEqual(Object.keys(bundle.I18N).sort(), [...ALL_LOCALES]);
  for (const loc of ALL_LOCALES) {
    assert.equal(bundle.LOCALE_META[loc]?.dir, loc === 'ar' ? 'rtl' : 'ltr', `Unexpected dir for ${loc}`);
  }

  const enKeys = Object.keys(bundle.I18N.en!).sort();
  assert.ok(enKeys.length >= 295, `Expected >=295 UI keys, got ${enKeys.length}`);

  for (const locale of ALL_LOCALES) {
    const keys = Object.keys(bundle.I18N[locale]!).sort();
    assert.deepEqual(keys, enKeys, `Translation keys mismatch for locale "${locale}"`);
    for (const k of keys) {
      assert.ok(
        bundle.I18N[locale]![k] && bundle.I18N[locale]![k]!.trim().length > 0,
        `Empty translation for ${locale}.${k}`
      );
    }
  }

  // index.html must default strictly to English LTR and expose all 9 locales in Settings
  const html = await fs.readFile(path.join(publicDir, 'index.html'), 'utf8');
  assert.ok(html.includes('<html lang="en" dir="ltr"'));
  assert.ok(html.includes('id="settingsLangSelect"'));
  assert.ok(!html.includes('id="headerLangSelect"'));
  for (const loc of ALL_LOCALES) {
    assert.ok(html.includes(`src="/i18n/${loc}.js"`), `Missing script include for /i18n/${loc}.js`);
    assert.ok(html.includes(`value="${loc}"`), `Missing language selector option "${loc}"`);
  }
});

test('Settings API defaults language to "en" and persists all 9 locales across requests', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-i18n-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    skipRemoteSync: true,
    pollIntervalSeconds: 0
  });

  try {
    const initialRes = await fetch(`${srv.url}/api/settings`);
    const initial = (await initialRes.json()) as { language: string };
    assert.equal(initial.language, 'en');

    for (const lang of ['es', 'ar', 'fr', 'de', 'zh', 'ja', 'pt', 'ko', 'en']) {
      const putRes = await fetch(`${srv.url}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: lang })
      });
      assert.equal(putRes.status, 200);
      const putJson = (await putRes.json()) as { language: string };
      assert.equal(putJson.language, lang);

      const getRes = await fetch(`${srv.url}/api/settings`);
      const getJson = (await getRes.json()) as { language: string };
      assert.equal(getJson.language, lang);
    }
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
