import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();

const KNOWN_HANDLE_ALIASES = {
  ymorningstar: { handle: 'ymorningstar', displayName: 'Youssif Abdo (@ymorningstar)', role: 'Creator & Lead Architect' },
  youssifabdo: { handle: 'ymorningstar', displayName: 'Youssif Abdo (@ymorningstar)', role: 'Creator & Lead Architect' },
  'youssifabdo902@gmail.com': { handle: 'ymorningstar', displayName: 'Youssif Abdo (@ymorningstar)', role: 'Creator & Lead Architect' }
};

function normalizeAuthor(rawName, rawEmail) {
  const emailLow = rawEmail.trim().toLowerCase();
  const nameLow = rawName.trim().toLowerCase();
  const noreply = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(emailLow);
  const fromEmail = noreply ? noreply[1].toLowerCase() : '';

  const hit = KNOWN_HANDLE_ALIASES[emailLow] || KNOWN_HANDLE_ALIASES[fromEmail] || KNOWN_HANDLE_ALIASES[nameLow];
  if (hit) return { ...hit, isBot: false };

  const isBot = /\[bot\]$|dependabot|github-actions|renovate/i.test(nameLow);
  const handle = fromEmail || nameLow.replace(/[^a-z0-9_-]/g, '') || 'contributor';
  return {
    handle,
    displayName: rawName.trim() || handle,
    role: isBot ? 'Automated Agent' : 'Contributor',
    isBot
  };
}

async function main() {
  const { stdout } = await execFileAsync(
    'git',
    ['log', '--reverse', '--use-mailmap', '--format=%aI|%aN|%aE'],
    { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 }
  );

  const byHandle = new Map();
  for (const line of stdout.split(/\r?\n/)) {
    const parts = line.split('|');
    if (parts.length < 3) continue;
    const dateIso = parts[0].trim();
    const name = parts[1].trim();
    const email = parts.slice(2).join('|').trim();
    if (!dateIso || Number.isNaN(Date.parse(dateIso))) continue;

    const norm = normalizeAuthor(name, email);
    const cur = byHandle.get(norm.handle);
    if (!cur) {
      byHandle.set(norm.handle, {
        canonicalHandle: norm.handle,
        displayName: norm.displayName,
        role: norm.role,
        firstCommitAt: dateIso,
        lastCommitAt: dateIso,
        commitCount: 1,
        ...(!norm.isBot ? { profileUrl: `https://github.com/${encodeURIComponent(norm.handle)}` } : {})
      });
    } else {
      cur.commitCount += 1;
      if (new Date(dateIso) < new Date(cur.firstCommitAt)) cur.firstCommitAt = dateIso;
      if (new Date(dateIso) > new Date(cur.lastCommitAt)) cur.lastCommitAt = dateIso;
    }
  }

  const contributors = Array.from(byHandle.values()).sort(
    (a, b) => new Date(a.firstCommitAt).getTime() - new Date(b.firstCommitAt).getTime()
  );

  const core = await import('../packages/core/dist/contributors/contributors-registry.js').catch(() => null);
  const ecosystems = core?.CORE_ECOSYSTEM_ATTRIBUTIONS ?? [];

  const payload = {
    generatedAt: new Date().toISOString(),
    sortOrder: 'oldest_to_newest',
    creator: 'ymorningstar',
    contributors,
    ecosystems
  };

  await fs.writeFile(path.join(ROOT, 'CONTRIBUTORS.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  const md = core?.renderContributorsMarkdown
    ? core.renderContributorsMarkdown(payload)
    : [
        '# Contributors',
        '',
        ...contributors.map((c, i) => `${i + 1}. **${c.displayName}** (@${c.canonicalHandle}) — ${c.role} (${c.firstCommitAt.slice(0, 10)}, ${c.commitCount} commits)`),
        ''
      ].join('\n');
  await fs.writeFile(path.join(ROOT, 'CONTRIBUTORS.md'), md, 'utf8');
  console.log(`Synced ${contributors.length} deduplicated contributor(s) cleanly (Oldest -> Newest).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
