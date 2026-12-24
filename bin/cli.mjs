#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

import { PACKAGE_ROOT, refreshStats } from '../src/lib/refresh.mjs';
import { parseRefreshArgs } from '../scripts/refresh.mjs';
import { c, runAuthRotation, runSetupWizard } from '../src/lib/auth-wizard.mjs';
import { DEFAULT_TEMPLATE_REPO, provisionGitHubPagesRepo } from '../src/lib/github-provisioner.mjs';
import { startPreviewServer } from '../src/lib/preview-server.mjs';
import { loadDotEnv, resolveAccountToken } from '../src/lib/github-api.mjs';
import { buildShowcase } from '../scripts/build-showcase.mjs';

const execFileAsync = promisify(execFile);
const { version: VERSION } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);

function printHelp() {
  console.log(`
${c.bold('unified-git-stats')} v${VERSION}
Generate a free, auto-updating unified GitHub stats page across multiple accounts.

${c.bold('Usage:')}
  npx unified-git-stats [command] [options]

${c.bold('Commands:')}
  init          Interactive setup wizard (default when no command is passed)
  refresh       Collect commits and rebuild site/data/github-stats.json
  preview       Start a local static server for site/
  deploy        Create/update your GitHub Pages template repo and trigger Actions
  auth          Rotate read-only PATs and update .env / GitHub Actions secrets
  demo          Generate sample multi-account data into site/data/github-stats.json

${c.bold('Options:')}
  --client-id <id>   GitHub OAuth App Client ID for Device Flow
  --port <port>      Port for local preview server (default: 4173)
  --showcase         Preview the promotional showcase & examples site
  --no-open          Do not automatically open the browser during preview
  --repo <name>      Target GitHub repo for deploy/auth (default: git-stats)
  --demo             Generate sample data during refresh
  --no-fetch         Re-aggregate from local .cache/ without calling GitHub
  --new-tech         Print newly used technologies, plugins, tools, and libraries
  --since <period>   Window for --new-tech (default: last-12-months)
  -h, --help         Show this help text
  -v, --version      Show version
`);
}

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin'
      ? 'open'
      : process.platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = execFile(cmd, args, { stdio: 'ignore' });
    child.unref();
  } catch {
    // Non-fatal
  }
}

async function copyStaticTemplateIfNeeded(targetDir) {
  const targetSite = path.join(targetDir, 'site');
  const sourceSite = path.join(PACKAGE_ROOT, 'site');
  if (path.resolve(targetDir) === path.resolve(PACKAGE_ROOT)) {
    return;
  }

  // Scaffold static site files if user runs `npx unified-git-stats` inside an empty folder
  const exists = await fs.access(path.join(targetSite, 'index.html')).then(() => true).catch(() => false);
  if (!exists) {
    await fs.mkdir(path.join(targetSite, 'data'), { recursive: true });
    for (const file of ['index.html', 'styles.css', 'page.js', 'github-stats-widget.js']) {
      await fs.copyFile(path.join(sourceSite, file), path.join(targetSite, file));
    }
    const sampleDataSrc = path.join(sourceSite, 'data', 'github-stats.json');
    const sampleDataDest = path.join(targetSite, 'data', 'github-stats.json');
    const hasData = await fs.access(sampleDataDest).then(() => true).catch(() => false);
    if (!hasData) {
      await fs.copyFile(sampleDataSrc, sampleDataDest).catch(() => {});
    }
  }

  // Ensure a starter .gitignore exists so users don't accidentally commit .env or .cache/
  const gitignorePath = path.join(targetDir, '.gitignore');
  const hasGitignore = await fs.access(gitignorePath).then(() => true).catch(() => false);
  if (!hasGitignore) {
    await fs.writeFile(gitignorePath, '.cache/\n.env\n.env.*\n.DS_Store\n', 'utf8');
  }
}

function runGhWithStdin(args, stdinText) {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `gh exited with code ${code}`));
    });
    child.stdin.end(stdinText);
  });
}

async function upsertDotEnv(envPath, tokens) {
  const existing = new Map();
  try {
    const raw = await fs.readFile(envPath, 'utf8');
    for (const rawLine of raw.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      existing.set(line.slice(0, eqIdx).trim(), line.slice(eqIdx + 1));
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  for (const item of tokens) {
    existing.set(item.envName, item.token);
  }

  const lines = [
    '# Local GitHub tokens for unified-git-stats (never commit this file)',
    ...[...existing.entries()].map(([key, value]) => `${key}=${value}`)
  ];
  await fs.writeFile(envPath, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(envPath, 0o600).catch(() => {});
}

async function writeConfigAndEnv(cwd, config, tokens) {
  const configPath = path.join(cwd, 'accounts.config.json');
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  console.log(`\n${c.green('✓')} Wrote ${path.relative(cwd, configPath) || 'accounts.config.json'}`);

  if (tokens.length > 0) {
    const envPath = path.join(cwd, '.env');
    const lines = [
      '# Local GitHub tokens for unified-git-stats (never commit this file)',
      ...tokens.map((t) => `${t.envName}=${t.token}`)
    ];
    await fs.writeFile(envPath, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
    await fs.chmod(envPath, 0o600).catch(() => {});
    console.log(`${c.green('✓')} Wrote .env (mode 0600, gitignored)`);
  }
}

function getFlagValue(argv, flagName) {
  const idx = argv.indexOf(flagName);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
}

async function resolveSiteDir(cwd, { showcase = false } = {}) {
  if (showcase) {
    const localShowcase = path.join(cwd, 'showcase');
    const pkgShowcase = path.join(PACKAGE_ROOT, 'showcase');
    const hasLocal = await fs.access(path.join(localShowcase, 'index.html')).then(() => true).catch(() => false);
    const hasPkg = !hasLocal
      ? await fs.access(path.join(pkgShowcase, 'index.html')).then(() => true).catch(() => false)
      : false;

    if (!hasLocal && !hasPkg) {
      throw new Error(
        'The promotional showcase is not bundled in the npm package. ' +
        'View it live at https://daveklee.github.io/unified-git-stats/ or clone ' +
        'https://github.com/daveklee/unified-git-stats to preview locally.'
      );
    }

    const target = hasLocal ? localShowcase : pkgShowcase;
    const rootForBuild = hasLocal ? cwd : PACKAGE_ROOT;
    const hasWidget = await fs.access(path.join(target, 'github-stats-widget.js')).then(() => true).catch(() => false);
    const hasData = await fs.access(path.join(target, 'data', 'duo-builder.json')).then(() => true).catch(() => false);
    if (!hasWidget || !hasData) {
      await buildShowcase({ cwd: rootForBuild });
    }
    return target;
  }

  const localSite = path.join(cwd, 'site');
  const hasLocal = await fs.access(path.join(localSite, 'index.html')).then(() => true).catch(() => false);
  return hasLocal ? localSite : path.join(PACKAGE_ROOT, 'site');
}

async function runPreview(cwd, port, { open = true, showcase = false } = {}) {
  const siteDir = await resolveSiteDir(cwd, { showcase });
  const { server, url } = await startPreviewServer({ siteDir, port });
  console.log(`\n${c.green('✓')} ${showcase ? 'Showcase preview' : 'Preview'} running at ${c.cyan(url)}`);
  console.log(c.dim('  Press Ctrl+C to stop.\n'));
  if (open) openBrowser(url);

  await new Promise((resolve) => {
    const shutdown = () => {
      server.close(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}

async function runDeploy(cwd, { config, tokens = [], primaryToken = null, repoName = 'git-stats' }) {
  const primaryOwner = config.accounts[0]?.username;
  if (!primaryOwner) {
    throw new Error('No accounts found in accounts.config.json.');
  }

  let resolvedOwner = primaryOwner;
  let resolvedRepo = repoName;
  if (input.isTTY) {
    const rl = readline.createInterface({ input, output });
    try {
      const ownerAns = (await rl.question(`\nGitHub account to host the Pages repo [${primaryOwner}]: `)).trim().replace(/^@/, '');
      if (ownerAns) resolvedOwner = ownerAns;
      const repoAns = (await rl.question(`Repository name [${repoName}]: `)).trim();
      if (repoAns) resolvedRepo = repoAns;
    } finally {
      rl.close();
    }
  }

  const result = await provisionGitHubPagesRepo({
    owner: resolvedOwner,
    repoName: resolvedRepo,
    templateRepo: DEFAULT_TEMPLATE_REPO,
    config,
    tokens,
    primaryToken,
    cwd
  });

  console.log(`\n${c.bold(c.green('Deployment kicked off!'))}`);
  console.log(`  Repo:       ${result.repoUrl}`);
  console.log(`  Build logs: ${result.actionsUrl}`);
  console.log(`  Live URL:   ${c.cyan(result.pagesUrl)} ${c.dim('(live once first Action finishes)')}\n`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return;
  }
  if (argv.includes('-v') || argv.includes('--version')) {
    console.log(VERSION);
    return;
  }

  const first = argv[0];
  const command = first && !first.startsWith('-') ? first : 'init';
  const restArgs = first && !first.startsWith('-') ? argv.slice(1) : argv;
  const cwd = process.cwd();

  if (command === 'demo') {
    const parsed = parseRefreshArgs(restArgs);
    await copyStaticTemplateIfNeeded(cwd);
    await refreshStats({ cwd, ...parsed, demo: true });
    return;
  }

  if (command === 'refresh') {
    const parsed = parseRefreshArgs(restArgs);
    await copyStaticTemplateIfNeeded(cwd);
    await refreshStats({ cwd, ...parsed });
    return;
  }

  if (command === 'preview') {
    const port = Number(getFlagValue(restArgs, '--port') || 4173);
    const noOpen = restArgs.includes('--no-open');
    const showcase = restArgs.includes('--showcase');
    await runPreview(cwd, port, { open: !noOpen, showcase });
    return;
  }

  if (command === 'auth') {
    await loadDotEnv(path.join(cwd, '.env'));
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'accounts.config.json'), 'utf8'));
    const accounts = Array.isArray(config.accounts) ? config.accounts : [];
    if (accounts.length === 0) {
      throw new Error(
        'No accounts found in accounts.config.json. Run this command inside your git-stats repo, or run `npx unified-git-stats` first.'
      );
    }

    const repoFlag = getFlagValue(restArgs, '--repo') || 'git-stats';
    const owner = accounts[0].username;
    const fullRepo = repoFlag.includes('/') ? repoFlag : `${owner}/${repoFlag}`;
    let canUploadSecrets = false;
    try {
      await execFileAsync('gh', ['auth', 'token', '--user', owner], { encoding: 'utf8' });
      canUploadSecrets = true;
    } catch {
      canUploadSecrets = false;
    }

    const tokens = await runAuthRotation({
      accounts,
      uploadSecret: canUploadSecrets
        ? (envName, token) => runGhWithStdin(['secret', 'set', envName, '--repo', fullRepo], token)
        : null
    });

    if (tokens.length > 0) {
      await upsertDotEnv(path.join(cwd, '.env'), tokens);
      let configChanged = false;
      for (const item of tokens) {
        const account = accounts.find(
          (entry) => entry.username?.toLowerCase() === item.username?.toLowerCase()
        );
        if (!account) continue;
        if (account.auth?.method !== 'env' || account.auth?.tokenEnv !== item.envName) {
          account.auth = { method: 'env', tokenEnv: item.envName };
          configChanged = true;
        }
      }
      if (configChanged) {
        await fs.writeFile(
          path.join(cwd, 'accounts.config.json'),
          `${JSON.stringify(config, null, 2)}\n`,
          'utf8'
        );
        console.log(`${c.green('✓')} Updated accounts.config.json to use env tokens`);
      }
      console.log(`${c.green('✓')} Updated .env (mode 0600, gitignored)`);
      if (!canUploadSecrets) {
        console.log(c.yellow(`gh is not signed in as @${owner}; update Actions secrets manually for ${fullRepo}.`));
        console.log(c.dim('  Paste each token when prompted. Do not put the token on the command line.'));
        for (const item of tokens) {
          console.log(c.dim(`  gh secret set ${item.envName} --repo ${fullRepo}`));
        }
      } else {
        console.log(`${c.green('✓')} Uploaded rotated secrets to ${fullRepo}`);
        console.log(c.dim(`  Re-run the Refresh Unified Git Stats workflow on ${fullRepo} to publish fresh stats.`));
      }
    } else {
      console.log('No tokens were rotated.');
    }
    return;
  }

  if (command === 'deploy') {
    await loadDotEnv(path.join(cwd, '.env'));
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'accounts.config.json'), 'utf8'));
    const tokens = [];
    let primaryToken = null;
    for (const acc of config.accounts || []) {
      try {
        const info = await resolveAccountToken(acc, { allowPublicFallback: true });
        if (info.token && !info.isActionsDefault) {
          if (!primaryToken) primaryToken = info.token;
          if (acc.auth?.method === 'env' && acc.auth.tokenEnv) {
            tokens.push({ envName: acc.auth.tokenEnv, token: info.token, username: acc.username });
          }
        }
      } catch {
        // Skip unresolved
      }
    }
    const repoName = getFlagValue(restArgs, '--repo') || 'git-stats';
    await runDeploy(cwd, { config, tokens, primaryToken, repoName });
    return;
  }

  if (command === 'init') {
    const clientId = getFlagValue(restArgs, '--client-id') || '';
    const repoName = getFlagValue(restArgs, '--repo') || 'git-stats';
    const port = Number(getFlagValue(restArgs, '--port') || 4173);

    const { config, tokens, allVerifiedTokens, nextStep } = await runSetupWizard({ clientId });
    await copyStaticTemplateIfNeeded(cwd);
    await writeConfigAndEnv(cwd, config, tokens);

    if (nextStep === 'local' || nextStep === 'both') {
      await refreshStats({ cwd, allowPublicFallback: true });
    }
    if (nextStep === 'deploy' || nextStep === 'both') {
      await runDeploy(cwd, {
        config,
        tokens,
        primaryToken: allVerifiedTokens[0]?.token || null,
        repoName
      });
    }
    if (nextStep === 'local' || nextStep === 'both') {
      await runPreview(cwd, port);
    }
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(`\n${c.red('Error:')} ${err.message}`);
  process.exit(1);
});
