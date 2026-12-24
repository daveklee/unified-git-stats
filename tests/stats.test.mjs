import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COMMIT_MARKER, parseGitLogNumstat } from '../src/lib/git-parser.mjs';
import { aggregateStats } from '../src/lib/aggregator.mjs';
import { generateDemoStats, generateTripleAccountDemoStats } from '../src/lib/demo-data.mjs';
import { refreshStats, resolveFallbackAccounts } from '../src/lib/refresh.mjs';
import { parseGhAuthStatus } from '../src/lib/github-api.mjs';
import { buildFineGrainedPatUrl, formatInvalidTokenError } from '../src/lib/pat.mjs';
import { startPreviewServer } from '../src/lib/preview-server.mjs';
import { buildShowcase } from '../scripts/build-showcase.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('parseGitLogNumstat parses commits, ignores lockfiles, handles renames, and applies authorFilter', () => {
  const sample = [
    `${COMMIT_MARKER}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\x1f1700000000\x1falex@personal.dev\x1fAlex Rivera`,
    '12\t4\tsrc/index.ts',
    '500\t10\tpackage-lock.json',
    '3\t1\tsrc/{old.js => new.js}',
    '-\t-\tassets/logo.png',
    `${COMMIT_MARKER}bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\x1f1700086400\x1fbot@dependabot.com\x1fdependabot[bot]`,
    '20\t20\tsrc/deps.ts'
  ].join('\n');

  const all = parseGitLogNumstat(sample, { ignoreLockfiles: true });
  assert.equal(all.length, 2);
  assert.equal(all[0].additions, 15);
  assert.equal(all[0].deletions, 5);
  assert.equal(all[0].filesChanged, 3);
  assert.equal(all[0].languages.TypeScript.additions, 12);
  assert.equal(all[0].languages.JavaScript.additions, 3);

  const filtered = parseGitLogNumstat(sample, {
    ignoreLockfiles: true,
    authorFilter: ['alex@personal.dev']
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].sha, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
});

test('aggregateStats aggregates private repos safely when exposePrivateRepoNames is false', () => {
  const refDate = new Date('2026-12-10T12:00:00Z');
  const dataset = aggregateStats({
    accounts: [
      { id: 'personal', username: 'alex', label: 'Personal', color: '#34d399', totalRepos: 2, publicRepos: 1, privateRepos: 1 },
      { id: 'work', username: 'alex-work', label: 'Work', color: '#a78bfa', totalRepos: 1, publicRepos: 0, privateRepos: 1 }
    ],
    rawCommits: [
      {
        sha: '1111111111111111111111111111111111111111',
        timestamp: Math.floor(new Date('2026-12-09T15:00:00Z').getTime() / 1000),
        additions: 40,
        deletions: 10,
        filesChanged: 2,
        languages: { TypeScript: { additions: 40, deletions: 10, files: 2 } },
        accountId: 'personal',
        repoName: 'open-tool',
        repoFullName: 'alex/open-tool',
        repoUrl: 'https://github.com/alex/open-tool',
        isPrivate: false
      },
      {
        sha: '2222222222222222222222222222222222222222',
        timestamp: Math.floor(new Date('2026-12-10T10:00:00Z').getTime() / 1000),
        additions: 25,
        deletions: 5,
        filesChanged: 1,
        languages: { Python: { additions: 25, deletions: 5, files: 1 } },
        accountId: 'work',
        repoName: 'secret-monorepo',
        repoFullName: 'alex-work/secret-monorepo',
        repoUrl: 'https://github.com/alex-work/secret-monorepo',
        isPrivate: true
      }
    ],
    meta: {
      title: 'My Unified Stats',
      subtitle: 'Custom subtitle',
      timezone: 'UTC',
      profile: { name: 'Alex', website: 'https://alex.dev', accent: '#34d399' },
      options: { exposePrivateRepoNames: false }
    },
    referenceDate: refDate
  });

  assert.equal(dataset.schemaVersion, 1);
  assert.equal(dataset.meta.profile.name, 'Alex');
  assert.equal(dataset.scopes.all['last-12-months'].summary.commits, 2);
  assert.equal(dataset.scopes.work['all-time'].summary.commits, 1);

  const repoNames = dataset.scopes.all['all-time'].topRepos.map((r) => r.name);
  assert.ok(repoNames.includes('open-tool'));
  assert.ok(!repoNames.includes('secret-monorepo'));
  assert.ok(repoNames.some((n) => n.startsWith('Private Repos (')));
});

test('generateDemoStats produces a valid multi-account dataset', () => {
  const demo = generateDemoStats({ referenceDate: new Date('2026-12-13T12:00:00Z') });
  assert.equal(demo.schemaVersion, 1);
  assert.equal(demo.meta.isDemo, true);
  assert.equal(demo.accounts.length, 2);
  assert.ok(demo.scopes.all['last-12-months'].summary.commits > 100);
  assert.ok(demo.scopes.all['last-12-months'].languages.length >= 3);
});

test('resolveFallbackAccounts configures GITHUB_REPOSITORY_OWNER when accounts is empty', () => {
  const pub = resolveFallbackAccounts(
    { profile: { accent: '#38bdf8' }, accounts: [] },
    { GITHUB_REPOSITORY_OWNER: 'OctoUser' }
  );
  assert.equal(pub.length, 1);
  assert.equal(pub[0].username, 'OctoUser');
  assert.equal(pub[0].auth.method, 'github_actions_default');

  const priv = resolveFallbackAccounts(
    { accounts: [] },
    { GITHUB_REPOSITORY_OWNER: 'OctoUser', GH_TOKEN_1: 'test_token_value' }
  );
  assert.equal(priv[0].auth.method, 'env');
  assert.equal(priv[0].auth.tokenEnv, 'GH_TOKEN_1');
});

test('parseGhAuthStatus detects multiple github.com accounts', () => {
  const sample = `
github.com
  ✓ Logged in to github.com account alice (keyring)
  - Active account: true
  - Token: gho_***

  ✓ Logged in to github.com account bob-work (keyring)
  - Active account: false
  - Token: gho_***
`;
  const accounts = parseGhAuthStatus(sample);
  assert.deepEqual(accounts, [
    { login: 'alice', active: true },
    { login: 'bob-work', active: false }
  ]);
});

test('refreshStats --demo writes valid JSON to temp workspace', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ugs-test-'));
  try {
    const res = await refreshStats({ cwd: tmpDir, demo: true, quiet: true });
    const raw = await fs.readFile(res.outputPath, 'utf8');
    const parsed = JSON.parse(raw);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.meta.isDemo, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('CLI --help, --version, and refresh --help exit with code 0', async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const cli = await execFileAsync('node', [path.join(REPO_ROOT, 'bin', 'cli.mjs'), '--help']);
  assert.match(cli.stdout, /unified-git-stats/);

  const ver = await execFileAsync('node', [path.join(REPO_ROOT, 'bin', 'cli.mjs'), '--version']);
  assert.equal(ver.stdout.trim(), pkg.version);

  const ref = await execFileAsync('node', [path.join(REPO_ROOT, 'scripts', 'refresh.mjs'), '--help']);
  assert.match(ref.stdout, /--allow-public-fallback/);
  assert.match(ref.stdout, /--new-tech/);
  assert.match(cli.stdout, /--new-tech/);
  assert.match(cli.stdout, /\bauth\b/);
});

test('buildFineGrainedPatUrl prefills a read-only token form', () => {
  const url = new URL(buildFineGrainedPatUrl({ username: '@alice' }));
  assert.equal(url.origin + url.pathname, 'https://github.com/settings/personal-access-tokens/new');
  assert.equal(url.searchParams.get('contents'), 'read');
  assert.equal(url.searchParams.get('expires_in'), 'none');
  assert.equal(url.searchParams.get('target_name'), 'alice');
  assert.equal(url.searchParams.get('name'), 'git-stats-alice');
});

test('formatInvalidTokenError points at the auth rotate command', () => {
  const message = formatInvalidTokenError(
    { username: 'alice', auth: { tokenEnv: 'GH_TOKEN_1' } },
    'GH_TOKEN_1'
  );
  assert.match(message, /@alice/);
  assert.match(message, /GH_TOKEN_1/);
  assert.match(message, /npx unified-git-stats auth/);
});

test('preview server serves index.html and demo github-stats.json', async () => {
  const { server, url } = await startPreviewServer({
    siteDir: path.join(REPO_ROOT, 'site'),
    port: 0
  });
  try {
    const htmlRes = await fetch(url);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /<github-yearly-stats/);

    const jsonRes = await fetch(`${url}data/github-stats.json`);
    assert.equal(jsonRes.status, 200);
    const json = await jsonRes.json();
    assert.equal(json.schemaVersion, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('generateTripleAccountDemoStats produces 3 accounts across 3+ calendar years with safe private aggregation', () => {
  const refDate = new Date('2026-12-13T12:00:00Z');
  const triple = generateTripleAccountDemoStats({ referenceDate: refDate });
  assert.equal(triple.schemaVersion, 1);
  assert.equal(triple.meta.isDemo, true);
  assert.equal(triple.accounts.length, 3);
  assert.ok(triple.years.length >= 3);
  assert.ok(triple.scopes.all['all-time'].summary.commits > 300);

  const allTimeRepos = triple.scopes.all['all-time'].topRepos.map((r) => r.name);
  assert.ok(!allTimeRepos.includes('core-platform'));
  assert.ok(allTimeRepos.some((n) => n.startsWith('Private Repos (')));
});

test('buildShowcase generates showcase data and syncs widget/styles', async () => {
  const result = await buildShowcase({ cwd: REPO_ROOT, quiet: true });
  assert.equal(result.files.length, 4);
  for (const filePath of result.files) {
    const stat = await fs.stat(filePath);
    assert.ok(stat.size > 0, `${filePath} should be non-empty`);
  }
});

test('preview server serves all showcase pages and JSON datasets with HTTP 200', async () => {
  await buildShowcase({ cwd: REPO_ROOT, quiet: true });
  const { server, url } = await startPreviewServer({
    siteDir: path.join(REPO_ROOT, 'showcase'),
    port: 0
  });
  try {
    const paths = [
      '',
      'index.html',
      'showcase.css',
      'showcase.js',
      'example-page.js',
      'site-styles.css',
      'github-stats-widget.js',
      'examples/duo-builder.html',
      'examples/triple-stack.html',
      'examples/portfolio-embed.html',
      'data/duo-builder.json',
      'data/triple-stack.json'
    ];
    for (const p of paths) {
      const res = await fetch(`${url}${p}`);
      assert.equal(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
    }

    const tripleJson = await (await fetch(`${url}data/triple-stack.json`)).json();
    assert.equal(tripleJson.accounts.length, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
