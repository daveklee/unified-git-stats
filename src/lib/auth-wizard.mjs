import { execFile } from 'node:child_process';
import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';
import {
  fetchPublicUser,
  getGhCliToken,
  listGhCliAccounts,
  verifyGitHubToken
} from './github-api.mjs';
import { buildFineGrainedPatUrl } from './pat.mjs';

export const ACCOUNT_COLORS = [
  '#34d399', // emerald
  '#a78bfa', // violet
  '#38bdf8', // sky
  '#fb923c', // amber/orange
  '#f472b6', // pink
  '#facc15'  // yellow
];

// Overridable via UNIFIED_GIT_STATS_OAUTH_CLIENT_ID or --client-id.
// When empty, the wizard walks the user through creating/passing a free GitHub OAuth App Client ID
// or seamlessly switching to `gh` CLI / Fine-Grained PAT.
export const DEFAULT_OAUTH_CLIENT_ID = '';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m'
};

const useColor = Boolean(output.isTTY && !process.env.NO_COLOR);
export const c = {
  bold: (s) => (useColor ? `${ANSI.bold}${s}${ANSI.reset}` : s),
  dim: (s) => (useColor ? `${ANSI.dim}${s}${ANSI.reset}` : s),
  green: (s) => (useColor ? `${ANSI.green}${s}${ANSI.reset}` : s),
  cyan: (s) => (useColor ? `${ANSI.cyan}${s}${ANSI.reset}` : s),
  yellow: (s) => (useColor ? `${ANSI.yellow}${s}${ANSI.reset}` : s),
  red: (s) => (useColor ? `${ANSI.red}${s}${ANSI.reset}` : s)
};

function openUrlInBrowser(url) {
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
    // Non-fatal: the URL is always printed in the terminal.
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function slugifyAccountId(username, existingIds = new Set()) {
  const base = String(username || 'account')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'account';
  let candidate = base;
  let n = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

/**
 * Prompts for a secret token without echoing characters in interactive TTYs.
 */
async function promptSecret(rl, label) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return (await rl.question(label)).trim();
  }

  output.write(label);
  return new Promise((resolve) => {
    let buffer = '';
    const onData = (chunk) => {
      const str = chunk.toString('utf8');
      for (const ch of str) {
        if (ch === '\r' || ch === '\n') {
          input.setRawMode(false);
          input.pause();
          input.removeListener('data', onData);
          output.write('\n');
          resolve(buffer.trim());
          return;
        }
        if (ch === '\u0003') {
          input.setRawMode(false);
          output.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (buffer.length > 0) {
            buffer = buffer.slice(0, -1);
            output.write('\b \b');
          }
          continue;
        }
        buffer += ch;
        output.write('*');
      }
    };
    input.resume();
    input.setRawMode(true);
    input.on('data', onData);
  });
}

async function promptChoice(rl, heading, choices, defaultIndex = 0) {
  console.log(`\n${c.bold(heading)}`);
  choices.forEach((choice, idx) => {
    const marker = idx === defaultIndex ? c.cyan('>') : ' ';
    const suffix = choice.hint ? ` ${c.dim(`— ${choice.hint}`)}` : '';
    console.log(`  ${marker} [${idx + 1}] ${choice.label}${suffix}`);
  });
  const answer = (await rl.question(`Choose [1-${choices.length}] (default ${defaultIndex + 1}): `)).trim();
  if (!answer) return choices[defaultIndex];
  const num = Number.parseInt(answer, 10);
  if (Number.isInteger(num) && num >= 1 && num <= choices.length) {
    return choices[num - 1];
  }
  return choices[defaultIndex];
}

async function promptYesNo(rl, question, defaultYes = true) {
  const hint = defaultYes ? 'Y/n' : 'y/N';
  const answer = (await rl.question(`${question} [${hint}]: `)).trim().toLowerCase();
  if (!answer) return defaultYes;
  return answer === 'y' || answer === 'yes';
}

/**
 * Authenticates one account via GitHub OAuth Device Flow (RFC 8628).
 */
async function authenticateWithDeviceFlow({ clientId, includePrivate = true }) {
  const scope = includePrivate ? 'read:user repo' : 'read:user';
  const codeRes = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({ client_id: clientId, scope })
  });

  if (!codeRes.ok) {
    const txt = await codeRes.text().catch(() => '');
    throw new Error(`Device Flow init failed (${codeRes.status}): ${txt.slice(0, 200)}`);
  }

  const codeData = await codeRes.json();
  if (codeData.error) {
    throw new Error(codeData.error_description || codeData.error);
  }

  const verificationUri = codeData.verification_uri || 'https://github.com/login/device';
  console.log(`\n  ${c.bold('One-time verification code:')} ${c.cyan(c.bold(codeData.user_code))}`);
  console.log(`  ${c.dim('Open:')} ${verificationUri}`);
  console.log(c.dim('  Tip: To authorize a second GitHub account, open that URL in another browser profile or incognito window.'));

  openUrlInBrowser(verificationUri);

  let intervalSec = Math.max(5, Number(codeData.interval) || 5);
  const expiresAt = Date.now() + (Number(codeData.expires_in) || 900) * 1000;

  process.stdout.write('  Waiting for GitHub authorization...');
  while (Date.now() < expiresAt) {
    await sleep(intervalSec * 1000);
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        client_id: clientId,
        device_code: codeData.device_code,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      })
    });

    const tokenData = await tokenRes.json();
    if (tokenData.access_token) {
      process.stdout.write(` ${c.green('authorized!')}\n`);
      return tokenData.access_token;
    }

    if (tokenData.error === 'authorization_pending') {
      process.stdout.write('.');
      continue;
    }
    if (tokenData.error === 'slow_down') {
      intervalSec += 5;
      process.stdout.write('.');
      continue;
    }
    process.stdout.write('\n');
    throw new Error(tokenData.error_description || tokenData.error || 'Device Flow failed');
  }

  process.stdout.write('\n');
  throw new Error('GitHub Device Flow timed out before authorization completed.');
}

export async function collectReadOnlyPat(rl, { username, index = 0 } = {}) {
  const url = buildFineGrainedPatUrl({ username });
  console.log(`\n  Create a read-only fine-grained PAT for ${username ? `@${username}` : 'this account'}:`);
  console.log(`  ${c.cyan(url)}`);
  console.log(c.dim('    • Sign in as that GitHub account before generating the token'));
  console.log(c.dim('    • Repository access: All repositories'));
  console.log(c.dim('    • Contents: Read-only (Metadata stays Read-only)'));
  console.log(c.dim('    • Expiration: No expiration, unless GitHub requires a date'));
  console.log(c.dim('  GitHub shows the token only once. It is stored in .env / Actions secrets, never committed.\n'));
  openUrlInBrowser(url);

  const token = await promptSecret(rl, '  Paste token: ');
  if (!token) {
    throw new Error('No token entered.');
  }
  let viewer;
  try {
    viewer = await verifyGitHubToken(token);
  } catch (err) {
    if (err.status === 401) {
      throw new Error('GitHub rejected that token. Generate a new one and paste it again.');
    }
    throw err;
  }
  if (username && viewer.login.toLowerCase() !== username.toLowerCase()) {
    throw new Error(`That token belongs to @${viewer.login}, not @${username}.`);
  }
  return {
    token,
    tokenEnv: `GH_TOKEN_${index + 1}`,
    viewer
  };
}

async function addAccountFromToken(rl, { token, existingIds, index, defaultAuthMethod = 'env' }) {
  const viewer = await verifyGitHubToken(token);
  const id = slugifyAccountId(viewer.login, existingIds);
  existingIds.add(id);

  console.log(c.green(`  ✓ Verified @${viewer.login} (${viewer.name})`));
  const labelInput = (await rl.question(`  Display label [${viewer.login}]: `)).trim();
  const defaultColor = ACCOUNT_COLORS[index % ACCOUNT_COLORS.length];
  const colorInput = (await rl.question(`  Accent hex color [${defaultColor}]: `)).trim();

  const tokenEnv = `GH_TOKEN_${index + 1}`;
  return {
    account: {
      id,
      username: viewer.login,
      label: labelInput || viewer.login,
      color: /^#[0-9a-fA-F]{3,8}$/.test(colorInput) ? colorInput : defaultColor,
      auth: defaultAuthMethod === 'gh'
        ? { method: 'gh' }
        : defaultAuthMethod === 'none'
          ? { method: 'none' }
          : { method: 'env', tokenEnv }
    },
    token: defaultAuthMethod === 'none' ? null : token,
    tokenEnv: defaultAuthMethod === 'none' ? null : tokenEnv,
    viewer
  };
}

/**
 * Runs the interactive multi-account authentication & profile configuration wizard.
 */
export async function runSetupWizard({ clientId: cliClientId = '' } = {}) {
  const rl = readline.createInterface({ input, output });
  try {
    console.log(c.bold('\nUnified Git Stats — Setup Wizard'));
    console.log(c.dim('Combine commits, line diffs, languages, and streaks across multiple GitHub accounts.\n'));

    const ghAccounts = await listGhCliAccounts();
    if (ghAccounts.length > 0) {
      console.log(
        `${c.green('✓')} Detected GitHub CLI (${c.bold('gh')}) signed in as: ` +
        ghAccounts.map((a) => c.cyan(`@${a.login}`)).join(', ')
      );
    }

    const collected = [];
    const existingIds = new Set();
    let oauthClientId =
      cliClientId ||
      process.env.UNIFIED_GIT_STATS_OAUTH_CLIENT_ID?.trim() ||
      DEFAULT_OAUTH_CLIENT_ID;

    // Fast path when multiple gh accounts are already detected
    if (ghAccounts.length > 0) {
      const useDetected = await promptYesNo(
        rl,
        `Import account${ghAccounts.length > 1 ? 's' : ''} from GitHub CLI (${ghAccounts.map((a) => `@${a.login}`).join(', ')})?`,
        true
      );
      if (useDetected) {
        const createPats = await promptYesNo(
          rl,
          'Create read-only fine-grained PATs for GitHub Actions so weekly cloud builds include private repos?',
          true
        );

        for (const ghAcc of ghAccounts) {
          const includeThis =
            ghAccounts.length === 1 ||
            (await promptYesNo(rl, `  Include @${ghAcc.login}?`, true));
          if (!includeThis) continue;

          if (createPats) {
            const pat = await collectReadOnlyPat(rl, {
              username: ghAcc.login,
              index: collected.length
            });
            const entry = await addAccountFromToken(rl, {
              token: pat.token,
              existingIds,
              index: collected.length,
              defaultAuthMethod: 'env'
            });
            collected.push(entry);
          } else {
            const token = await getGhCliToken(ghAcc.login);
            const entry = await addAccountFromToken(rl, {
              token,
              existingIds,
              index: collected.length,
              defaultAuthMethod: 'gh'
            });
            collected.push(entry);
          }
        }
      }
    }

    while (true) {
      if (collected.length > 0) {
        const addMore = await promptYesNo(
          rl,
          `\nAdd another GitHub account? (${collected.length} configured so far)`,
          collected.length < 2
        );
        if (!addMore) break;
      }

      const authChoice = await promptChoice(rl, `Connect GitHub account #${collected.length + 1}`, [
        {
          id: 'device',
          label: 'GitHub OAuth Device Flow (browser code)',
          hint: 'One-click browser login, great for multiple accounts'
        },
        {
          id: 'pat',
          label: 'Fine-Grained Personal Access Token (least privilege)',
          hint: 'Read-only Contents + Metadata PAT'
        },
        {
          id: 'gh',
          label: 'GitHub CLI (`gh auth token`)',
          hint: 'Use an account already signed into gh'
        },
        {
          id: 'public',
          label: 'Public repositories only (no token)',
          hint: 'Zero auth setup; excludes private repos'
        }
      ], ghAccounts.length > 0 && collected.length === 0 ? 2 : 1);

      try {
        if (authChoice.id === 'device') {
          if (!oauthClientId) {
            console.log(c.yellow('\n  No GitHub OAuth Client ID is set yet.'));
            console.log('  To use Device Flow:');
            console.log('    1. Create a free OAuth App at https://github.com/settings/developers');
            console.log('    2. Check "Enable Device Flow" on the app settings page');
            console.log('    3. Paste the Client ID below (or set UNIFIED_GIT_STATS_OAUTH_CLIENT_ID)\n');
            const entered = (await rl.question('  OAuth Client ID (leave blank to switch method): ')).trim();
            if (!entered) continue;
            oauthClientId = entered;
          }

          const includePriv = await promptYesNo(rl, '  Request private repository read access?', true);
          const deviceToken = await authenticateWithDeviceFlow({
            clientId: oauthClientId,
            includePrivate: includePriv
          });
          const deviceViewer = await verifyGitHubToken(deviceToken);
          const usePatForActions = includePriv
            ? await promptYesNo(
                rl,
                `  Create a read-only PAT for @${deviceViewer.login} so GitHub Actions never stores a write-capable token?`,
                true
              )
            : false;
          if (usePatForActions) {
            const pat = await collectReadOnlyPat(rl, {
              username: deviceViewer.login,
              index: collected.length
            });
            const entry = await addAccountFromToken(rl, {
              token: pat.token,
              existingIds,
              index: collected.length,
              defaultAuthMethod: 'env'
            });
            collected.push(entry);
          } else {
            const entry = await addAccountFromToken(rl, {
              token: deviceToken,
              existingIds,
              index: collected.length,
              defaultAuthMethod: includePriv ? 'env' : 'none'
            });
            collected.push(entry);
          }
        } else if (authChoice.id === 'pat') {
          const usernameHint = (await rl.question('  GitHub username for this token (optional): ')).trim().replace(/^@/, '');
          const pat = await collectReadOnlyPat(rl, {
            username: usernameHint,
            index: collected.length
          });
          const entry = await addAccountFromToken(rl, {
            token: pat.token,
            existingIds,
            index: collected.length,
            defaultAuthMethod: 'env'
          });
          collected.push(entry);
        } else if (authChoice.id === 'gh') {
          const detected = await listGhCliAccounts();
          let username = '';
          if (detected.length > 0) {
            console.log(`  Logged-in gh accounts: ${detected.map((a) => `@${a.login}`).join(', ')}`);
          }
          username = (await rl.question('  GitHub username for `gh`: ')).trim().replace(/^@/, '');
          const createPat = await promptYesNo(
            rl,
            '  Create a read-only PAT for GitHub Actions instead of reusing the gh login token?',
            true
          );
          if (createPat) {
            const pat = await collectReadOnlyPat(rl, {
              username,
              index: collected.length
            });
            const entry = await addAccountFromToken(rl, {
              token: pat.token,
              existingIds,
              index: collected.length,
              defaultAuthMethod: 'env'
            });
            collected.push(entry);
          } else {
            const token = await getGhCliToken(username || undefined);
            const entry = await addAccountFromToken(rl, {
              token,
              existingIds,
              index: collected.length,
              defaultAuthMethod: 'gh'
            });
            collected.push(entry);
          }
        } else {
          const username = (await rl.question('  GitHub username: ')).trim().replace(/^@/, '');
          if (!username) continue;
          const user = await fetchPublicUser(username);
          const id = slugifyAccountId(user.login, existingIds);
          existingIds.add(id);
          console.log(c.green(`  ✓ Found @${user.login} (${user.publicRepos} public repos)`));
          const labelInput = (await rl.question(`  Display label [${user.login}]: `)).trim();
          const defaultColor = ACCOUNT_COLORS[collected.length % ACCOUNT_COLORS.length];
          const colorInput = (await rl.question(`  Accent hex color [${defaultColor}]: `)).trim();
          collected.push({
            account: {
              id,
              username: user.login,
              label: labelInput || user.login,
              color: /^#[0-9a-fA-F]{3,8}$/.test(colorInput) ? colorInput : defaultColor,
              auth: { method: 'none' }
            },
            token: null,
            tokenEnv: null,
            viewer: user
          });
        }
      } catch (err) {
        console.log(c.red(`  ✗ ${err.message}`));
      }
    }

    if (collected.length === 0) {
      throw new Error('At least one GitHub account is required.');
    }

    console.log(c.bold('\nPage & Privacy Preferences'));
    const defaultName = collected[0].viewer?.name || collected[0].account.username;
    const nameInput = (await rl.question(`  Your name [${defaultName}]: `)).trim();
    const titleInput = (await rl.question('  Page title [Yearly Code Activity]: ')).trim();
    const defaultSub = `Unified commits, lines, languages, and coding rhythms across ${collected.map((e) => `@${e.account.username}`).join(' + ')}`;
    const subtitleInput = (await rl.question(`  Subtitle [${defaultSub}]: `)).trim();
    const websiteInput = (await rl.question('  Personal website URL (optional): ')).trim();
    const includeForks = await promptYesNo(rl, '  Include forked repositories?', false);
    const exposePrivateRepoNames = await promptYesNo(
      rl,
      '  Expose private repository names publicly? (No = aggregate safely as "Private Repos (N)")',
      false
    );

    const config = {
      profile: {
        name: nameInput || defaultName,
        title: titleInput || 'Yearly Code Activity',
        subtitle: subtitleInput || defaultSub,
        website: websiteInput || '',
        accent: collected[0].account.color
      },
      timezone: 'auto',
      options: {
        includePrivate: collected.some((e) => e.account.auth.method !== 'none'),
        includeForks,
        includeMerges: false,
        ignoreLockfiles: true,
        exposePrivateRepoNames,
        concurrency: 4,
        excludeRepos: []
      },
      accounts: collected.map((e) => e.account)
    };

    const nextStep = await promptChoice(rl, 'What would you like to do next?', [
      {
        id: 'both',
        label: 'Generate stats locally + Deploy free auto-updating GitHub Pages site',
        hint: 'Recommended'
      },
      {
        id: 'local',
        label: 'Generate stats locally and open preview server',
        hint: 'Writes site/data/github-stats.json'
      },
      {
        id: 'deploy',
        label: 'Deploy free auto-updating GitHub Pages site only',
        hint: 'Creates repo from template, uploads secrets, triggers Actions'
      },
      {
        id: 'save',
        label: 'Save accounts.config.json & .env only',
        hint: 'Run refresh/deploy later'
      }
    ], 0);

    return {
      config,
      tokens: collected
        .filter((e) => e.token && e.account.auth.method === 'env')
        .map((e) => ({ envName: e.tokenEnv, token: e.token, username: e.account.username })),
      allVerifiedTokens: collected
        .filter((e) => e.token)
        .map((e) => ({ username: e.account.username, token: e.token })),
      nextStep: nextStep.id
    };
  } finally {
    rl.close();
  }
}

/**
 * Rotates read-only PATs for configured accounts and optionally uploads Actions secrets.
 */
export async function runAuthRotation({
  accounts = [],
  uploadSecret
} = {}) {
  const rl = readline.createInterface({ input, output });
  const tokens = [];
  try {
    console.log(c.bold('\nUnified Git Stats — Rotate read-only tokens'));
    console.log(c.dim('GitHub requires you to generate each fine-grained PAT in the browser.\n'));

    for (const [index, account] of accounts.entries()) {
      if (!account?.username) continue;
      if (account.auth?.method === 'none' || account.auth?.method === 'github_actions_default') {
        console.log(c.dim(`  Skipping @${account.username} (public repos only; no token needed).`));
        continue;
      }
      const tokenEnv = account.auth?.tokenEnv || `GH_TOKEN_${index + 1}`;
      const rotate = await promptYesNo(
        rl,
        `Rotate ${tokenEnv} for @${account.username}?`,
        true
      );
      if (!rotate) continue;

      const pat = await collectReadOnlyPat(rl, {
        username: account.username,
        index
      });
      tokens.push({
        envName: tokenEnv,
        token: pat.token,
        username: account.username
      });
      if (typeof uploadSecret === 'function') {
        await uploadSecret(tokenEnv, pat.token);
        console.log(c.green(`  ✓ Updated GitHub Actions secret ${tokenEnv}`));
      }
    }

    return tokens;
  } finally {
    rl.close();
  }
}
