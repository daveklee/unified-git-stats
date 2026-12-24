import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);

/**
 * Simple zero-dependency .env file loader (does not overwrite existing process.env vars).
 */
export async function loadDotEnv(envPath) {
  try {
    const raw = await fs.readFile(envPath, 'utf8');
    for (const rawLine of raw.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

async function githubFetchJson(url, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'unified-git-stats/1.0',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`GitHub API ${res.status} for ${url}: ${body.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  const scopesHeader = res.headers.get('x-oauth-scopes') || '';
  return {
    data: await res.json(),
    linkHeader: res.headers.get('link') || '',
    scopes: scopesHeader
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  };
}

/**
 * Verifies a personal/OAuth token against GET /user.
 * Never call this with GitHub Actions' installation GITHUB_TOKEN.
 */
export async function verifyGitHubToken(token) {
  const { data, scopes } = await githubFetchJson('https://api.github.com/user', token);
  return {
    login: data.login,
    name: data.name || data.login,
    htmlUrl: data.html_url,
    avatarUrl: data.avatar_url,
    scopes
  };
}

/**
 * Fetches public profile metadata for a GitHub username without requiring auth.
 */
export async function fetchPublicUser(username, token = null) {
  const { data } = await githubFetchJson(
    `https://api.github.com/users/${encodeURIComponent(username)}`,
    token
  );
  return {
    login: data.login,
    name: data.name || data.login,
    htmlUrl: data.html_url,
    avatarUrl: data.avatar_url,
    publicRepos: data.public_repos ?? 0
  };
}

/**
 * Parses `gh auth status` output to discover logged-in GitHub accounts on github.com.
 */
export function parseGhAuthStatus(output) {
  const accounts = [];
  const seen = new Set();
  const lines = String(output || '').split('\n');
  let inGithubCom = false;
  let currentUser = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t')) {
      inGithubCom = line === 'github.com' || line.startsWith('github.com ');
      currentUser = null;
      continue;
    }
    if (!inGithubCom) continue;

    const loggedInMatch = line.match(/Logged in to github\.com account\s+([^\s(]+)/i);
    if (loggedInMatch) {
      const login = loggedInMatch[1];
      currentUser = login;
      if (!seen.has(login.toLowerCase())) {
        seen.add(login.toLowerCase());
        accounts.push({ login, active: false });
      }
      continue;
    }

    if (currentUser && /Active account:\s*true/i.test(line)) {
      const entry = accounts.find((a) => a.login === currentUser);
      if (entry) entry.active = true;
    }
  }

  return accounts;
}

export async function listGhCliAccounts() {
  try {
    const { stdout, stderr } = await execFileAsync('gh', ['auth', 'status', '--hostname', 'github.com'], {
      encoding: 'utf8'
    });
    return parseGhAuthStatus(`${stdout}\n${stderr}`);
  } catch (err) {
    // `gh auth status` exits 1 if not logged in, or may print accounts on stderr
    const combined = `${err.stdout || ''}\n${err.stderr || ''}`;
    const parsed = parseGhAuthStatus(combined);
    if (parsed.length > 0) return parsed;
    return [];
  }
}

export async function getGhCliToken(username) {
  const args = ['auth', 'token'];
  if (username) {
    args.push('--user', username);
  }
  const { stdout } = await execFileAsync('gh', args, { encoding: 'utf8' });
  const token = stdout.trim();
  if (!token) {
    throw new Error(`gh auth token returned empty output for "${username || 'active account'}"`);
  }
  return token;
}

/**
 * Resolves the GitHub token for a given account configuration.
 * Returns { token: string | null, isActionsDefault: boolean, mode: string }.
 */
export async function resolveAccountToken(account, { allowPublicFallback = false } = {}) {
  const auth = account.auth || { method: 'none' };

  if (auth.method === 'github_actions_default') {
    return {
      token: process.env.GITHUB_TOKEN?.trim() || null,
      isActionsDefault: true,
      mode: 'actions_public'
    };
  }

  if (auth.method === 'env') {
    const envVar = auth.tokenEnv;
    const token = envVar ? process.env[envVar] : null;
    if (!token || token.startsWith('ghp_replace_me')) {
      if (allowPublicFallback) {
        console.warn(
          `  [warn] ${envVar || 'Token'} not set for "${account.id}" (@${account.username}); ` +
          `falling back to public repositories only.`
        );
        return { token: null, isActionsDefault: false, mode: 'public' };
      }
      throw new Error(
        `Account "${account.id}" (@${account.username}) requires environment variable ${envVar}. ` +
        `Set it in .env / GitHub Actions Secrets, or run with --allow-public-fallback.`
      );
    }
    return { token: token.trim(), isActionsDefault: false, mode: 'env' };
  }

  if (auth.method === 'gh') {
    try {
      const token = await getGhCliToken(account.username);
      return { token, isActionsDefault: false, mode: 'gh' };
    } catch (err) {
      if (allowPublicFallback) {
        console.warn(
          `  [warn] GitHub CLI token unavailable for "@${account.username}"; ` +
          `falling back to public repositories only.`
        );
        return { token: null, isActionsDefault: false, mode: 'public' };
      }
      throw new Error(
        `Failed to get token from GitHub CLI for "${account.username}". ` +
        `Make sure you have logged in with "gh auth login" for that account.\nOriginal error: ${err.message}`
      );
    }
  }

  return { token: null, isActionsDefault: false, mode: 'public' };
}

function toRepoRecord(repo) {
  return {
    id: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    cloneUrl: repo.clone_url,
    htmlUrl: repo.html_url,
    isPrivate: Boolean(repo.private),
    isFork: Boolean(repo.fork),
    defaultBranch: repo.default_branch,
    pushedAt: repo.pushed_at
  };
}

/**
 * Lists all owned repositories for an account (paginated) plus optional account.extraRepos.
 */
export async function listAccountRepositories(account, tokenOrInfo, options = {}) {
  const tokenInfo = typeof tokenOrInfo === 'string' || tokenOrInfo === null
    ? { token: tokenOrInfo, isActionsDefault: false }
    : (tokenOrInfo || { token: null, isActionsDefault: false });

  const token = tokenInfo.token || null;
  const isActionsDefault = Boolean(tokenInfo.isActionsDefault);
  const includePrivate = options.includePrivate ?? true;
  const includeForks = options.includeForks ?? false;
  const excludeSet = new Set((options.excludeRepos || []).map((r) => r.toLowerCase()));

  const hasUserToken = Boolean(token && !isActionsDefault);

  if (hasUserToken) {
    const { data: viewer } = await githubFetchJson('https://api.github.com/user', token);
    if (
      account.username &&
      viewer.login &&
      viewer.login.toLowerCase() !== account.username.toLowerCase()
    ) {
      console.warn(
        `  [warn] Token for account "${account.id}" belongs to "@${viewer.login}", ` +
        `but config specifies "${account.username}". Using "@${viewer.login}" repos.`
      );
    }
  } else if (includePrivate) {
    console.warn(
      `  [warn] Account "${account.id}" has no user token; fetching public repositories only.`
    );
  }

  const repos = [];
  const seenFullNames = new Set();
  let page = 1;

  while (true) {
    const url = hasUserToken
      ? `https://api.github.com/user/repos?affiliation=owner&visibility=${includePrivate ? 'all' : 'public'}&per_page=100&page=${page}&sort=pushed`
      : `https://api.github.com/users/${encodeURIComponent(account.username)}/repos?type=owner&per_page=100&page=${page}&sort=pushed`;

    const { data } = await githubFetchJson(url, token);
    if (!Array.isArray(data) || data.length === 0) break;

    for (const repo of data) {
      if (!includeForks && repo.fork) continue;
      if (!includePrivate && repo.private) continue;
      if (repo.size === 0) continue;

      const fullLower = repo.full_name.toLowerCase();
      const nameLower = repo.name.toLowerCase();
      if (excludeSet.has(fullLower) || excludeSet.has(nameLower)) continue;

      seenFullNames.add(fullLower);
      repos.push(toRepoRecord(repo));
    }

    if (data.length < 100) break;
    page += 1;
  }

  // Optional extraRepos (e.g., org repos where the user contributes)
  if (Array.isArray(account.extraRepos) && account.extraRepos.length > 0) {
    for (const rawSpec of account.extraRepos) {
      const spec = String(rawSpec || '').trim();
      if (!spec || !spec.includes('/')) continue;
      const lower = spec.toLowerCase();
      if (seenFullNames.has(lower) || excludeSet.has(lower)) continue;

      const [owner, repoName] = spec.split('/');
      try {
        const { data: repo } = await githubFetchJson(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`,
          token
        );
        if (!includePrivate && repo.private) continue;
        if (repo.size === 0) continue;
        seenFullNames.add(repo.full_name.toLowerCase());
        repos.push(toRepoRecord(repo));
      } catch (err) {
        console.warn(`  [warn] Could not load extra repo "${spec}": ${err.message}`);
      }
    }
  }

  return repos;
}

/**
 * Builds git command arguments with ephemeral HTTP auth header (never written to .git/config).
 */
function buildGitAuthArgs(token) {
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return ['-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`];
}

/**
 * Clones or updates a bare mirror of the repository in cacheDir.
 */
export async function syncBareRepository({
  repo,
  accountId,
  token,
  isActionsDefault = false,
  cacheRoot
}) {
  const safeName = repo.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const repoDir = path.join(cacheRoot, accountId, `${safeName}.git`);
  await fs.mkdir(path.dirname(repoDir), { recursive: true });

  // Never pass GitHub Actions' installation GITHUB_TOKEN to external clones
  const cloneToken = isActionsDefault ? null : token;
  const authArgs = buildGitAuthArgs(cloneToken);
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0'
  };

  let exists = false;
  try {
    await fs.access(path.join(repoDir, 'HEAD'));
    exists = true;
  } catch {
    exists = false;
  }

  if (exists) {
    await execFileAsync(
      'git',
      [...authArgs, '--git-dir', repoDir, 'fetch', '--prune', 'origin', '+refs/heads/*:refs/heads/*'],
      { env, maxBuffer: 64 * 1024 * 1024 }
    );
  } else {
    await execFileAsync(
      'git',
      [...authArgs, 'clone', '--bare', '--quiet', repo.cloneUrl, repoDir],
      { env, maxBuffer: 64 * 1024 * 1024 }
    );
  }

  return repoDir;
}

/**
 * Extracts raw git log --numstat output from a bare repository across all branches.
 */
export async function readBareRepoGitLog(repoDir, { includeMerges = false, marker = '<<<GHS_COMMIT>>>' } = {}) {
  const args = [
    '--git-dir',
    repoDir,
    'log',
    '--all',
    '--numstat',
    `--format=${marker}%H%x1f%at%x1f%ae%x1f%an`
  ];
  if (!includeMerges) {
    args.splice(4, 0, '--no-merges');
  }

  try {
    const { stdout } = await execFileAsync('git', args, {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024
    });
    return stdout;
  } catch (err) {
    if (String(err.stderr || err.message).includes('does not have any commits')) {
      return '';
    }
    throw err;
  }
}

/**
 * Lists every file path present in a commit tree of a bare repository.
 */
export async function listBareRepoFilesAtCommit(repoDir, sha) {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['--git-dir', repoDir, 'ls-tree', '-r', '--name-only', sha],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    );
    return stdout.split('\n').map((line) => line.trim()).filter(Boolean);
  } catch (err) {
    if (String(err.stderr || err.message).includes('does not have any commits')) {
      return [];
    }
    return [];
  }
}

/**
 * Reads a single file from a commit in a bare repository. Returns null when missing.
 */
export async function readBareRepoFileAtCommit(repoDir, sha, filePath) {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['--git-dir', repoDir, 'show', `${sha}:${filePath}`],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    );
    return stdout;
  } catch {
    return null;
  }
}
