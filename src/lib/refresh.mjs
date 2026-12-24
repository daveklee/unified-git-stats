import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  loadDotEnv,
  resolveAccountToken,
  listAccountRepositories,
  syncBareRepository,
  readBareRepoGitLog,
  listBareRepoFilesAtCommit,
  readBareRepoFileAtCommit
} from './github-api.mjs';
import { COMMIT_MARKER, parseGitLogNumstat } from './git-parser.mjs';
import { aggregateStats, createDatePartsFormatter } from './aggregator.mjs';
import { generateDemoStats } from './demo-data.mjs';
import { formatInvalidTokenError } from './pat.mjs';
import {
  buildDemoNewTechReport,
  buildNewTechReport,
  printNewTechReport,
  resolveTechPeriod
} from './tech-inventory.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(__dirname, '../..');

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runWorker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const count = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: count }, () => runWorker()));
  return results;
}

/**
 * Resolves the effective account list when `accounts.config.json` has an empty `accounts` array,
 * enabling zero-config public stats when a user creates a repo from the GitHub Template.
 */
export function resolveFallbackAccounts(config, env = process.env) {
  if (Array.isArray(config.accounts) && config.accounts.length > 0) {
    return config.accounts;
  }

  const owner = env.GITHUB_REPOSITORY_OWNER?.trim();
  if (!owner) {
    return [];
  }

  const hasFirstSecret = Boolean(env.GH_TOKEN_1 && !env.GH_TOKEN_1.startsWith('ghp_replace_me'));
  return [
    {
      id: owner.toLowerCase(),
      username: owner,
      label: owner,
      color: config.profile?.accent || '#34d399',
      auth: hasFirstSecret
        ? { method: 'env', tokenEnv: 'GH_TOKEN_1' }
        : { method: 'github_actions_default' }
    }
  ];
}

/**
 * Generates or refreshes `site/data/github-stats.json` from `accounts.config.json`.
 */
export async function refreshStats(opts = {}) {
  const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
  const configPath = opts.config ? path.resolve(cwd, opts.config) : path.join(cwd, 'accounts.config.json');
  const outputPath = opts.output ? path.resolve(cwd, opts.output) : path.join(cwd, 'site', 'data', 'github-stats.json');
  const cacheDir = opts.cacheDir ? path.resolve(cwd, opts.cacheDir) : path.join(cwd, '.cache', 'github-stats-repos');
  const cacheManifestPath = path.join(path.dirname(cacheDir), 'github-stats-manifest.json');
  const envPath = opts.envPath ? path.resolve(cwd, opts.envPath) : path.join(cwd, '.env');
  const log = opts.quiet ? () => {} : (...a) => console.log(...a);

  if (opts.demo) {
    const referenceDate = opts.referenceDate || new Date();
    const dataset = generateDemoStats({ referenceDate });
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, JSON.stringify(dataset), 'utf8');
    log(`✓ Wrote sample stats dataset to ${path.relative(cwd, outputPath) || outputPath}`);
    let newTech = null;
    if (opts.newTech) {
      newTech = buildDemoNewTechReport(
        resolveTechPeriod(opts.since, { referenceDate, timezone: dataset.meta.timezone })
      );
      if (!opts.quiet) printNewTechReport(newTech, log);
    }
    return { dataset, outputPath, mode: 'demo', newTech };
  }

  await loadDotEnv(envPath);

  let config;
  try {
    config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read config at ${configPath}: ${err.message}`);
  }

  const effectiveAccounts = resolveFallbackAccounts(config, process.env);
  if (effectiveAccounts.length === 0) {
    throw new Error(
      'No accounts configured in accounts.config.json.\n' +
      'Run `npx unified-git-stats` to configure your GitHub accounts, or pass `--demo` to generate sample data.'
    );
  }

  if ((!config.accounts || config.accounts.length === 0) && process.env.GITHUB_REPOSITORY_OWNER) {
    log(
      `No accounts listed in accounts.config.json — auto-configured @${process.env.GITHUB_REPOSITORY_OWNER} ` +
      `from GITHUB_REPOSITORY_OWNER.`
    );
  }

  const options = {
    includePrivate: config.options?.includePrivate ?? true,
    includeForks: opts.includeForks ?? config.options?.includeForks ?? false,
    includeMerges: opts.includeMerges ?? config.options?.includeMerges ?? false,
    ignoreLockfiles: opts.ignoreLockfiles ?? config.options?.ignoreLockfiles ?? true,
    exposePrivateRepoNames:
      opts.exposePrivateRepoNames ?? config.options?.exposePrivateRepoNames ?? false,
    concurrency: config.options?.concurrency ?? 4,
    excludeRepos: config.options?.excludeRepos ?? []
  };

  let cachedManifest = null;
  if (opts.noFetch) {
    try {
      cachedManifest = JSON.parse(await fs.readFile(cacheManifestPath, 'utf8'));
      log('Using cached repository clones (--no-fetch)...');
    } catch {
      throw new Error('No local cache found in .cache/. Run once without --no-fetch first.');
    }
  }

  const enrichedAccounts = [];
  const rawCommits = [];
  const repoSnapshots = [];
  const nextManifest = { updatedAt: new Date().toISOString(), accounts: {} };

  for (const account of effectiveAccounts) {
    log(`\n==> Account: ${account.label || account.username} (@${account.username})`);

    let repos = [];
    let tokenInfo = { token: null, isActionsDefault: false, mode: 'public' };

    if (opts.noFetch) {
      repos = cachedManifest.accounts?.[account.id] || [];
      log(`  Loaded ${repos.length} cached repositories`);
    } else {
      tokenInfo = await resolveAccountToken(account, {
        allowPublicFallback: Boolean(opts.allowPublicFallback)
      });
      const effectiveIncludePrivate =
        options.includePrivate && Boolean(tokenInfo.token && !tokenInfo.isActionsDefault);
      try {
        repos = await listAccountRepositories(account, tokenInfo, {
          ...options,
          includePrivate: effectiveIncludePrivate
        });
      } catch (err) {
        if (err.status === 401) {
          throw new Error(formatInvalidTokenError(account, account.auth?.tokenEnv));
        }
        throw err;
      }
      const privCount = repos.filter((r) => r.isPrivate).length;
      log(`  Found ${repos.length} repositories (${repos.length - privCount} public, ${privCount} private)`);
    }

    enrichedAccounts.push({
      ...account,
      totalRepos: repos.length,
      publicRepos: repos.filter((r) => !r.isPrivate).length,
      privateRepos: repos.filter((r) => r.isPrivate).length
    });
    nextManifest.accounts[account.id] = repos;

    let completed = 0;
    const authorFilter = Array.isArray(account.authorFilter)
      ? account.authorFilter
      : Array.isArray(config.options?.authorFilter)
        ? config.options.authorFilter
        : [];

    const perRepoCommits = await runWithConcurrency(repos, options.concurrency, async (repo) => {
      try {
        const safeName = repo.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        let repoDir = path.join(cacheDir, account.id, `${safeName}.git`);

        if (!opts.noFetch) {
          repoDir = await syncBareRepository({
            repo,
            accountId: account.id,
            token: tokenInfo.token,
            isActionsDefault: tokenInfo.isActionsDefault,
            cacheRoot: cacheDir
          });
        }

        const logOut = await readBareRepoGitLog(repoDir, {
          includeMerges: options.includeMerges,
          marker: COMMIT_MARKER
        });
        const parsed = parseGitLogNumstat(logOut, {
          ignoreLockfiles: options.ignoreLockfiles,
          authorFilter
        });

        completed += 1;
        if (!opts.quiet && process.stdout.isTTY) {
          process.stdout.write(
            `\r  Processed ${completed}/${repos.length} repos (${repo.name.slice(0, 28).padEnd(28)})`
          );
        }

        const commits = parsed.map((c) => ({
          ...c,
          accountId: account.id,
          repoName: repo.name,
          repoFullName: repo.fullName,
          repoUrl: repo.htmlUrl,
          isPrivate: repo.isPrivate,
          exposePrivateRepoNames: options.exposePrivateRepoNames
        }));

        if (opts.newTech) {
          repoSnapshots.push({
            commits,
            listFilesAtCommit: (sha) => listBareRepoFilesAtCommit(repoDir, sha),
            readFileAtCommit: (sha, filePath) => readBareRepoFileAtCommit(repoDir, sha, filePath)
          });
        }

        return commits;
      } catch (err) {
        completed += 1;
        console.warn(`\n  [warn] Skipping ${repo.fullName}: ${err.message}`);
        return [];
      }
    });

    if (repos.length > 0 && !opts.quiet && process.stdout.isTTY) {
      process.stdout.write('\n');
    }

    let accountCommitCount = 0;
    for (const list of perRepoCommits) {
      accountCommitCount += list.length;
      for (const commit of list) {
        rawCommits.push(commit);
      }
    }
    log(`  Collected ${accountCommitCount.toLocaleString()} commits`);
  }

  if (!opts.noFetch) {
    await fs.mkdir(path.dirname(cacheManifestPath), { recursive: true });
    await fs.writeFile(cacheManifestPath, JSON.stringify(nextManifest, null, 2), 'utf8');
  }

  const profile = config.profile || {};
  const defaultTitle = profile.title || config.title || 'Yearly Code Activity';
  const defaultSubtitle =
    profile.subtitle ||
    config.subtitle ||
    `Unified commits, lines, languages, and coding rhythms across ${effectiveAccounts.map((a) => `@${a.username}`).join(' + ')}`;

  log('\nAggregating unified & per-account statistics...');
  const dataset = aggregateStats({
    accounts: enrichedAccounts,
    rawCommits,
    meta: {
      title: defaultTitle,
      subtitle: defaultSubtitle,
      timezone: opts.timezone || config.timezone || 'auto',
      isDemo: false,
      profile: {
        name: profile.name || '',
        website: profile.website || '',
        accent: profile.accent || effectiveAccounts[0]?.color || '#34d399'
      },
      options
    },
    referenceDate: opts.referenceDate || new Date()
  });

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const jsonString = JSON.stringify(dataset);
  await fs.writeFile(outputPath, jsonString, 'utf8');

  const kb = (Buffer.byteLength(jsonString, 'utf8') / 1024).toFixed(1);
  const summary12m = dataset.scopes.all['last-12-months'].summary;
  const summaryAll = dataset.scopes.all['all-time'].summary;
  log(`\n✓ Updated ${path.relative(cwd, outputPath) || outputPath} (${kb} KB)`);
  log(
    `  Last 12 months: ${summary12m.commits.toLocaleString()} commits, ` +
    `+${summary12m.additions.toLocaleString()} / -${summary12m.deletions.toLocaleString()} lines`
  );
  log(
    `  All time:       ${summaryAll.commits.toLocaleString()} commits across ${summaryAll.reposTouched} active repos`
  );

  let newTech = null;
  if (opts.newTech) {
    const timezone = opts.timezone || config.timezone || 'auto';
    const { getParts } = createDatePartsFormatter(timezone);
    for (const snapshot of repoSnapshots) {
      for (const commit of snapshot.commits) {
        commit.dateKey = getParts(commit.timestamp).dateKey;
      }
    }

    log('\nScanning git history for newly used technologies...');
    newTech = await buildNewTechReport({
      repoSnapshots,
      since: opts.since,
      timezone,
      referenceDate: opts.referenceDate || new Date()
    });
    if (!opts.quiet) printNewTechReport(newTech, log);
  }

  return { dataset, outputPath, mode: 'live', newTech };
}
