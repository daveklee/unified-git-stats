#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { refreshStats } from '../src/lib/refresh.mjs';

export function parseRefreshArgs(argv) {
  const args = {
    config: undefined,
    output: undefined,
    cacheDir: undefined,
    noFetch: false,
    demo: false,
    allowPublicFallback: false,
    includeForks: undefined,
    includeMerges: undefined,
    ignoreLockfiles: undefined,
    exposePrivateRepoNames: undefined,
    timezone: undefined,
    newTech: false,
    since: undefined,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--no-fetch') args.noFetch = true;
    else if (flag === '--demo') args.demo = true;
    else if (flag === '--allow-public-fallback') args.allowPublicFallback = true;
    else if (flag === '--include-forks') args.includeForks = true;
    else if (flag === '--include-merges') args.includeMerges = true;
    else if (flag === '--include-lockfiles') args.ignoreLockfiles = false;
    else if (flag === '--expose-private-names') args.exposePrivateRepoNames = true;
    else if (flag === '--config' && argv[i + 1]) args.config = argv[++i];
    else if (flag === '--output' && argv[i + 1]) args.output = argv[++i];
    else if (flag === '--cache-dir' && argv[i + 1]) args.cacheDir = argv[++i];
    else if (flag === '--timezone' && argv[i + 1]) args.timezone = argv[++i];
    else if (flag === '--new-tech') args.newTech = true;
    else if (flag === '--since' && argv[i + 1]) {
      args.since = argv[++i];
      args.newTech = true;
    } else if (flag === '-h' || flag === '--help') args.help = true;
  }
  return args;
}

async function main() {
  const args = parseRefreshArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`
unified-git-stats refresh — Generate or update site/data/github-stats.json

Usage:
  node scripts/refresh.mjs [options]

Options:
  --demo                   Generate realistic multi-account sample data
  --allow-public-fallback  Fall back to public repos if a configured token env var is missing
  --no-fetch               Re-aggregate from cached bare clones in .cache/ without hitting GitHub
  --config <path>          Path to accounts.config.json
  --output <path>          Output JSON path (default: site/data/github-stats.json)
  --cache-dir <path>       Bare git clone cache directory (default: .cache/github-stats-repos)
  --include-forks          Include forked repositories
  --include-merges         Include merge commits
  --include-lockfiles      Include lockfiles/minified files in line counts
  --expose-private-names   Show private repository names instead of aggregating them
  --timezone <IANA>        Override timezone (e.g. America/New_York)
  --new-tech               Print newly used technologies, plugins, tools, and libraries
  --since <period>         Window for --new-tech: last-12-months (default), 2026, YYYY-MM-DD, 90d, 12m, 1y, all-time
  -h, --help               Show this help text

If GitHub returns 401 Bad credentials, rotate tokens with:
  npx unified-git-stats auth
`);
    return;
  }

  await refreshStats(args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`\nError: ${err.message}`);
    process.exit(1);
  });
}
