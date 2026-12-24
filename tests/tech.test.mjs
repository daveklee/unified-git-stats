import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGitLogNumstat, COMMIT_MARKER } from '../src/lib/git-parser.mjs';
import { readBareRepoGitLog, listBareRepoFilesAtCommit, readBareRepoFileAtCommit } from '../src/lib/github-api.mjs';
import { refreshStats } from '../src/lib/refresh.mjs';
import { parseRefreshArgs } from '../scripts/refresh.mjs';
import {
  classifyDependency,
  extractDependencies,
  detectPathSignals,
  resolveTechPeriod,
  buildNewTechReport,
  formatNewTechReport
} from '../src/lib/tech-inventory.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

async function makeTempDir(prefix) {
  const base = path.join(REPO_ROOT, '.cache', 'test-tmp');
  await fs.mkdir(base, { recursive: true });
  return fs.mkdtemp(path.join(base, prefix));
}

async function git(cwd, args, env = {}) {
  await execFileAsync('git', args, {
    cwd,
    env: { ...process.env, ...env }
  });
}

async function createHistoryRepo() {
  const root = await makeTempDir('ugs-tech-src-');
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.name', 'Alex Rivera']);
  await git(root, ['config', 'user.email', 'alex@example.com']);

  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'old-app',
      dependencies: { lodash: '^4.17.21' }
    }, null, 2)
  );
  await fs.writeFile(path.join(root, 'index.js'), 'console.log("hello")\n');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'initial javascript app'], {
    GIT_AUTHOR_DATE: '2024-06-01T12:00:00Z',
    GIT_COMMITTER_DATE: '2024-06-01T12:00:00Z'
  });

  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'old-app',
      dependencies: {
        lodash: '^4.17.21',
        react: '^19.0.0',
        zod: '^3.24.0'
      },
      devDependencies: {
        vite: '^6.0.0',
        'eslint-plugin-react': '^7.37.0'
      }
    }, null, 2)
  );
  await fs.writeFile(path.join(root, 'app.ts'), 'export const n: number = 1;\n');
  await fs.writeFile(path.join(root, 'Dockerfile'), 'FROM node:22\n');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'adopt typescript, react, vite, and docker'], {
    GIT_AUTHOR_DATE: '2026-03-15T12:00:00Z',
    GIT_COMMITTER_DATE: '2026-03-15T12:00:00Z'
  });

  const bare = `${root}.git`;
  await execFileAsync('git', ['clone', '--bare', '--quiet', root, bare]);
  return { root, bare };
}

test('parseRefreshArgs keeps --new-tech off by default and enables it with --since', () => {
  const defaults = parseRefreshArgs(['--no-fetch']);
  assert.equal(defaults.newTech, false);
  assert.equal(defaults.since, undefined);

  const flagged = parseRefreshArgs(['--new-tech', '--no-fetch']);
  assert.equal(flagged.newTech, true);

  const parsed = parseRefreshArgs(['--since', '90d', '--no-fetch']);
  assert.equal(parsed.since, '90d');
  assert.equal(parsed.newTech, true);
  assert.equal(parsed.noFetch, true);
});

test('resolveTechPeriod defaults to the last 12 months', () => {
  const period = resolveTechPeriod(undefined, {
    referenceDate: new Date('2026-12-24T12:00:00Z'),
    timezone: 'UTC'
  });
  assert.equal(period.key, 'last-12-months');
  assert.equal(period.rangeEnd, '2026-12-24');
  assert.equal(period.rangeStart, '2025-12-25');
});

test('extractDependencies and classifyDependency read common manifests', () => {
  const npm = extractDependencies('package.json', JSON.stringify({
    dependencies: { react: '^19.0.0', zod: '^3.24.0' },
    devDependencies: { vite: '^6.0.0', 'eslint-plugin-react': '^7.0.0', '@types/node': '^22.0.0' }
  }));
  const names = npm.map((d) => d.name).sort();
  assert.deepEqual(names, ['eslint-plugin-react', 'react', 'vite', 'zod']);
  assert.equal(classifyDependency('react').group, 'technologies');
  assert.equal(classifyDependency('vite').group, 'tools');
  assert.equal(classifyDependency('vite').name, 'Vite');
  assert.equal(classifyDependency('eslint-plugin-react').group, 'plugins');
  assert.equal(classifyDependency('zod').group, 'libraries');

  const py = extractDependencies('requirements.txt', 'fastapi==0.115.0\nhttpx>=0.27\n# comment\n');
  assert.deepEqual(py.map((d) => d.name).sort(), ['fastapi', 'httpx']);

  const cargo = extractDependencies('Cargo.toml', '[dependencies]\nserde = "1"\ntokio = { version = "1" }\n');
  assert.deepEqual(cargo.map((d) => d.name).sort(), ['serde', 'tokio']);

  const go = extractDependencies('go.mod', 'module example.com/app\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n)\n');
  assert.equal(go[0].name, 'github.com/gin-gonic/gin');
  assert.equal(classifyDependency(go[0].name, 'go').name, 'Gin');
});

test('detectPathSignals finds languages and tools', () => {
  const ts = detectPathSignals('src/app.ts').map((s) => s.name);
  assert.ok(ts.includes('TypeScript'));
  const docker = detectPathSignals('Dockerfile').map((s) => s.name);
  assert.ok(docker.includes('Docker'));
  const actions = detectPathSignals('.github/workflows/refresh.yml').map((s) => s.name);
  assert.ok(actions.includes('GitHub Actions'));
});

test('parseGitLogNumstat keeps changed file paths', () => {
  const sample = [
    `${COMMIT_MARKER}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\x1f1700000000\x1falex@personal.dev\x1fAlex Rivera`,
    '12\t4\tsrc/index.ts',
    '3\t1\tpackage.json'
  ].join('\n');
  const commits = parseGitLogNumstat(sample);
  assert.deepEqual(commits[0].paths, ['src/index.ts', 'package.json']);
});

test('buildNewTechReport lists only items first used in the selected window', async () => {
  const { root, bare } = await createHistoryRepo();
  try {
    const logOut = await readBareRepoGitLog(bare);
    const commits = parseGitLogNumstat(logOut).map((commit) => ({
      ...commit,
      accountId: 'personal',
      repoName: 'old-app',
      repoFullName: 'alex/old-app',
      isPrivate: false
    }));
    const report = await buildNewTechReport({
      repoSnapshots: [{
        commits,
        listFilesAtCommit: (sha) => listBareRepoFilesAtCommit(bare, sha),
        readFileAtCommit: (sha, filePath) => readBareRepoFileAtCommit(bare, sha, filePath)
      }],
      since: 'last-12-months',
      timezone: 'UTC',
      referenceDate: new Date('2026-12-24T12:00:00Z')
    });

    const names = [
      ...report.groups.technologies,
      ...report.groups.tools,
      ...report.groups.plugins,
      ...report.groups.libraries
    ].map((item) => item.name);

    assert.ok(names.includes('TypeScript'));
    assert.ok(names.includes('React'));
    assert.ok(names.includes('Vite'));
    assert.ok(names.includes('Docker'));
    assert.ok(names.includes('eslint-plugin-react'));
    assert.ok(names.includes('zod'));
    assert.ok(!names.includes('JavaScript'));
    assert.ok(!names.includes('lodash'));
    assert.ok(!names.includes('JSON'));

    const printed = formatNewTechReport(report);
    assert.match(printed, /New technologies, plugins, tools, and libraries/);
    assert.match(printed, /zod/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(bare, { recursive: true, force: true });
  }
});

test('refresh --no-fetch skips the new-tech list unless --new-tech is enabled', async () => {
  const { root, bare } = await createHistoryRepo();
  const workspace = await makeTempDir('ugs-tech-ws-');
  try {
    const cacheRepo = path.join(workspace, '.cache', 'github-stats-repos', 'personal', 'old-app.git');
    await fs.mkdir(path.dirname(cacheRepo), { recursive: true });
    await fs.cp(bare, cacheRepo, { recursive: true });
    await fs.writeFile(
      path.join(workspace, '.cache', 'github-stats-manifest.json'),
      JSON.stringify({
        updatedAt: new Date().toISOString(),
        accounts: {
          personal: [{
            name: 'old-app',
            fullName: 'alex/old-app',
            htmlUrl: 'https://github.com/alex/old-app',
            isPrivate: false
          }]
        }
      })
    );
    await fs.writeFile(
      path.join(workspace, 'accounts.config.json'),
      JSON.stringify({
        timezone: 'UTC',
        options: { includePrivate: true, exposePrivateRepoNames: true },
        accounts: [{ id: 'personal', username: 'alex', label: 'Personal', color: '#34d399' }]
      })
    );

    const skipped = await refreshStats({
      cwd: workspace,
      noFetch: true,
      quiet: true,
      timezone: 'UTC',
      referenceDate: new Date('2026-12-24T12:00:00Z')
    });
    assert.equal(skipped.mode, 'live');
    assert.equal(skipped.newTech, null);
    assert.ok(skipped.dataset.scopes.all['all-time'].summary.commits >= 2);

    const result = await refreshStats({
      cwd: workspace,
      noFetch: true,
      quiet: true,
      newTech: true,
      since: 'last-12-months',
      timezone: 'UTC',
      referenceDate: new Date('2026-12-24T12:00:00Z')
    });

    const names = [
      ...result.newTech.groups.technologies,
      ...result.newTech.groups.tools,
      ...result.newTech.groups.plugins,
      ...result.newTech.groups.libraries
    ].map((item) => item.name);

    assert.equal(result.mode, 'live');
    assert.ok(names.includes('React'));
    assert.ok(names.includes('zod'));
    assert.ok(!names.includes('lodash'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(bare, { recursive: true, force: true });
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test('refresh --help documents --new-tech and --since', async () => {
  const ref = await execFileAsync('node', [path.join(REPO_ROOT, 'scripts', 'refresh.mjs'), '--help']);
  assert.match(ref.stdout, /--new-tech/);
  assert.match(ref.stdout, /--since/);
});

test('demo refresh omits the new-tech list unless --new-tech is set', async () => {
  const tmpDir = await makeTempDir('ugs-tech-demo-');
  try {
    const skipped = await refreshStats({
      cwd: tmpDir,
      demo: true,
      quiet: true,
      referenceDate: new Date('2026-12-24T12:00:00Z')
    });
    assert.equal(skipped.newTech, null);

    const enabled = await refreshStats({
      cwd: tmpDir,
      demo: true,
      quiet: true,
      newTech: true,
      since: 'last-12-months',
      referenceDate: new Date('2026-12-24T12:00:00Z')
    });
    assert.ok(enabled.newTech);
    assert.ok(enabled.newTech.total > 0);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
