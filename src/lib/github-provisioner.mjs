import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);

export const DEFAULT_TEMPLATE_REPO = 'daveklee/unified-git-stats';

async function hasGhCliForOwner(owner) {
  try {
    await execFileAsync('gh', ['auth', 'token', '--user', owner], { encoding: 'utf8' });
    return true;
  } catch {
    return false;
  }
}

function runGhWithStdin(args, stdinText) {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || `gh exited with code ${code}`));
    });
    child.stdin.end(stdinText);
  });
}

async function githubApi(endpoint, token, { method = 'GET', body } = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'unified-git-stats/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, data: json, text };
}

async function waitForFileInRepo(owner, repo, filePath, token, retries = 10) {
  for (let i = 0; i < retries; i += 1) {
    const res = await githubApi(`/repos/${owner}/${repo}/contents/${filePath}`, token);
    if (res.ok && res.data?.sha) return res.data.sha;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

/**
 * Provisions a free auto-updating GitHub Pages repo from the unified-git-stats template,
 * commits `accounts.config.json`, uploads `GH_TOKEN_*` secrets (via `gh` stdin), enables
 * GitHub Pages (`workflow`), and triggers the initial workflow run.
 */
export async function provisionGitHubPagesRepo({
  owner,
  repoName = 'git-stats',
  templateRepo = DEFAULT_TEMPLATE_REPO,
  config,
  tokens = [],
  primaryToken = null,
  cwd = process.cwd()
}) {
  const fullRepo = `${owner}/${repoName}`;
  const ghReady = await hasGhCliForOwner(owner);
  const apiToken =
    primaryToken ||
    (ghReady ? (await execFileAsync('gh', ['auth', 'token', '--user', owner], { encoding: 'utf8' })).stdout.trim() : null);

  if (!apiToken) {
    throw new Error(
      `No GitHub token available for @${owner} to create ${fullRepo}. ` +
      `Log in with \`gh auth login\` or authenticate @${owner} with a token.`
    );
  }

  // 1. Check if repo already exists; otherwise create from template
  const existing = await githubApi(`/repos/${fullRepo}`, apiToken);
  if (!existing.ok) {
    console.log(`\nCreating public repository ${fullRepo} from template ${templateRepo}...`);
    const [tplOwner, tplName] = templateRepo.split('/');
    const createRes = await githubApi(`/repos/${tplOwner}/${tplName}/generate`, apiToken, {
      method: 'POST',
      body: {
        owner,
        name: repoName,
        description: 'My unified multi-account GitHub code statistics',
        include_all_branches: false,
        private: false
      }
    });
    if (!createRes.ok) {
      throw new Error(
        `Failed to create repository ${fullRepo} from template (${createRes.status}): ${createRes.text.slice(0, 300)}`
      );
    }
    console.log(`  ✓ Created https://github.com/${fullRepo}`);
  } else {
    console.log(`\nUsing existing repository https://github.com/${fullRepo}`);
  }

  // 2. Wait for template files to populate, then upload accounts.config.json
  const existingSha = await waitForFileInRepo(owner, repoName, 'accounts.config.json', apiToken);
  const configText = `${JSON.stringify(config, null, 2)}\n`;
  const putRes = await githubApi(`/repos/${fullRepo}/contents/accounts.config.json`, apiToken, {
    method: 'PUT',
    body: {
      message: 'Configure unified-git-stats accounts',
      content: Buffer.from(configText, 'utf8').toString('base64'),
      ...(existingSha ? { sha: existingSha } : {})
    }
  });
  if (!putRes.ok) {
    throw new Error(`Failed to update accounts.config.json (${putRes.status}): ${putRes.text.slice(0, 250)}`);
  }
  console.log('  ✓ Uploaded accounts.config.json');

  // If local site/data/github-stats.json exists and is non-demo, keep workflow fresh; workflow will also build it.
  const localStatsPath = path.join(cwd, 'site', 'data', 'github-stats.json');
  try {
    await fs.access(localStatsPath);
  } catch {
    // Optional local data
  }

  // 3. Upload Actions secrets via `gh secret set` stdin (never via CLI args)
  let secretsUploaded = false;
  if (tokens.length > 0) {
    if (ghReady) {
      for (const item of tokens) {
        await runGhWithStdin(
          ['secret', 'set', item.envName, '--repo', fullRepo],
          item.token
        );
        console.log(`  ✓ Set GitHub Actions secret ${item.envName} (@${item.username})`);
      }
      secretsUploaded = true;
    } else {
      console.log('\n  Add these GitHub Actions secrets manually (since `gh` CLI is not signed into @' + owner + '):');
      console.log(`  Open: https://github.com/${fullRepo}/settings/secrets/actions/new`);
      for (const item of tokens) {
        console.log(`    • ${item.envName}  (token for @${item.username})`);
      }
    }
  }

  // 4. Enable GitHub Pages (Actions workflow build)
  const pagesRes = await githubApi(`/repos/${fullRepo}/pages`, apiToken, {
    method: 'POST',
    body: { build_type: 'workflow' }
  });
  if (pagesRes.ok || pagesRes.status === 409) {
    console.log('  ✓ GitHub Pages enabled (GitHub Actions workflow mode)');
  } else {
    console.warn(`  [warn] Could not enable GitHub Pages automatically (${pagesRes.status}). Enable Pages → Source: GitHub Actions in repo Settings.`);
  }

  // 5. Trigger refresh-stats.yml workflow
  const dispatchRes = await githubApi(
    `/repos/${fullRepo}/actions/workflows/refresh-stats.yml/dispatches`,
    apiToken,
    { method: 'POST', body: { ref: 'main' } }
  );
  if (dispatchRes.ok) {
    console.log('  ✓ Triggered initial GitHub Actions build');
  } else {
    console.warn(`  [warn] Workflow dispatch returned ${dispatchRes.status}; you can run it from the Actions tab.`);
  }

  const pagesUrl = `https://${owner.toLowerCase()}.github.io/${repoName}/`;
  return {
    repoUrl: `https://github.com/${fullRepo}`,
    actionsUrl: `https://github.com/${fullRepo}/actions`,
    pagesUrl,
    secretsUploaded
  };
}
