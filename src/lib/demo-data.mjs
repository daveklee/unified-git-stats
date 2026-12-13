import { aggregateStats } from './aggregator.mjs';

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Generates a realistic, deterministic multi-account sample dataset so a freshly cloned
 * template repository renders a complete dashboard before any user config is added.
 */
export function generateDemoStats({ referenceDate = new Date() } = {}) {
  const rand = seededRandom(20261213);

  const accounts = [
    {
      id: 'alex-personal',
      username: 'alex-personal',
      label: 'Personal',
      color: '#34d399',
      totalRepos: 14,
      publicRepos: 10,
      privateRepos: 4
    },
    {
      id: 'alex-work',
      username: 'alex-work',
      label: 'Work / Studio',
      color: '#a78bfa',
      totalRepos: 9,
      publicRepos: 2,
      privateRepos: 7
    }
  ];

  const repoCatalog = [
    {
      accountId: 'alex-personal',
      repoName: 'unified-git-stats',
      isPrivate: false,
      langs: ['TypeScript', 'CSS', 'HTML']
    },
    {
      accountId: 'alex-personal',
      repoName: 'edge-cache-kit',
      isPrivate: false,
      langs: ['Go', 'Shell', 'Markdown']
    },
    {
      accountId: 'alex-personal',
      repoName: 'shader-lab',
      isPrivate: false,
      langs: ['Rust', 'TypeScript']
    },
    {
      accountId: 'alex-personal',
      repoName: 'home-automation',
      isPrivate: true,
      langs: ['Python', 'YAML']
    },
    {
      accountId: 'alex-work',
      repoName: 'design-tokens',
      isPrivate: false,
      langs: ['CSS', 'TypeScript', 'JSON']
    },
    {
      accountId: 'alex-work',
      repoName: 'studio-api',
      isPrivate: true,
      langs: ['TypeScript', 'SQL', 'Python']
    },
    {
      accountId: 'alex-work',
      repoName: 'pipeline-worker',
      isPrivate: true,
      langs: ['Go', 'Python', 'Dockerfile']
    },
    {
      accountId: 'alex-work',
      repoName: 'client-portal',
      isPrivate: true,
      langs: ['TypeScript', 'HTML', 'CSS']
    }
  ];

  const rawCommits = [];
  const totalDays = 540; // ~18 months
  const refMs = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
    16,
    0,
    0
  );

  let shaCounter = 1;
  for (let daysAgo = totalDays; daysAgo >= 0; daysAgo -= 1) {
    const dayMs = refMs - daysAgo * 86400000;
    const d = new Date(dayMs);
    const dow = d.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;

    // Simulate realistic active vs rest days with occasional burst weeks
    const wave = Math.sin(daysAgo / 19) * 0.14;
    const activeProb = (isWeekend ? 0.56 : 0.78) + wave;
    if (rand() > activeProb && daysAgo > 2) continue;

    const commitCount = daysAgo <= 1
      ? 2 + Math.floor(rand() * 3)
      : 1 + Math.floor(Math.pow(rand(), 1.55) * (isWeekend ? 6 : 8));

    for (let i = 0; i < commitCount; i += 1) {
      // Work repos more frequent on weekdays; personal repos more frequent evenings/weekends
      const preferPersonal = isWeekend ? rand() < 0.78 : rand() < 0.44;
      const pool = repoCatalog.filter((r) =>
        preferPersonal ? r.accountId === 'alex-personal' : r.accountId === 'alex-work'
      );
      const repo = pool[Math.floor(rand() * pool.length)];

      // Realistic coding hours (peaks 10am-5pm & 8pm-11pm)
      const hourBucket = rand() < 0.64
        ? 9 + Math.floor(rand() * 9)
        : (18 + Math.floor(rand() * 7)) % 24;
      const minute = Math.floor(rand() * 60);
      const commitTs = Math.floor(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hourBucket, minute, 0) / 1000
      );

      const primaryLang = repo.langs[Math.floor(rand() * repo.langs.length)];
      const secondaryLang = repo.langs.length > 1 && rand() < 0.35
        ? repo.langs[(repo.langs.indexOf(primaryLang) + 1) % repo.langs.length]
        : null;

      const scale = rand() < 0.12 ? 3.4 : 1;
      const add1 = Math.round((12 + rand() * 95) * scale);
      const del1 = Math.round((4 + rand() * 48) * scale);
      const files1 = 1 + Math.floor(rand() * 4);

      const languages = {
        [primaryLang]: { additions: add1, deletions: del1, files: files1 }
      };
      let totalAdd = add1;
      let totalDel = del1;
      let totalFiles = files1;

      if (secondaryLang) {
        const add2 = Math.round(5 + rand() * 32);
        const del2 = Math.round(2 + rand() * 18);
        const files2 = 1 + Math.floor(rand() * 2);
        languages[secondaryLang] = { additions: add2, deletions: del2, files: files2 };
        totalAdd += add2;
        totalDel += del2;
        totalFiles += files2;
      }

      const sha = `demo${String(shaCounter++).padStart(36, '0')}`;
      rawCommits.push({
        sha,
        timestamp: commitTs,
        additions: totalAdd,
        deletions: totalDel,
        filesChanged: totalFiles,
        languages,
        accountId: repo.accountId,
        repoName: repo.repoName,
        repoFullName: `${repo.accountId}/${repo.repoName}`,
        repoUrl: `https://github.com/${repo.accountId}/${repo.repoName}`,
        isPrivate: repo.isPrivate
      });
    }
  }

  return aggregateStats({
    accounts,
    rawCommits,
    meta: {
      title: 'Yearly Code Activity',
      subtitle: 'Sample multi-account git activity — run `npx unified-git-stats` to connect your own GitHub accounts',
      timezone: 'UTC',
      isDemo: true,
      profile: {
        name: 'Alex Rivera',
        website: 'https://github.com/daveklee/unified-git-stats',
        accent: '#34d399'
      },
      options: {
        includePrivate: true,
        includeForks: false,
        includeMerges: false,
        ignoreLockfiles: true,
        exposePrivateRepoNames: false
      }
    },
    referenceDate
  });
}

/**
 * Generates a deterministic 3-account, multi-year sample dataset spanning ~2.6 years
 * (at least 3 calendar years) for the promotional showcase & triple-account example.
 */
export function generateTripleAccountDemoStats({ referenceDate = new Date() } = {}) {
  const rand = seededRandom(20260704);

  const accounts = [
    {
      id: 'maya-oss',
      username: 'maya-oss',
      label: 'Open Source',
      color: '#34d399',
      totalRepos: 18,
      publicRepos: 16,
      privateRepos: 2
    },
    {
      id: 'maya-startup',
      username: 'maya-startup',
      label: 'Startup',
      color: '#38bdf8',
      totalRepos: 11,
      publicRepos: 2,
      privateRepos: 9
    },
    {
      id: 'maya-agency',
      username: 'maya-agency',
      label: 'Studio',
      color: '#fb923c',
      totalRepos: 8,
      publicRepos: 1,
      privateRepos: 7
    }
  ];

  const repoCatalog = [
    {
      accountId: 'maya-oss',
      repoName: 'distributed-kv',
      isPrivate: false,
      langs: ['Rust', 'Shell', 'Markdown']
    },
    {
      accountId: 'maya-oss',
      repoName: 'ui-primitives',
      isPrivate: false,
      langs: ['TypeScript', 'CSS', 'HTML']
    },
    {
      accountId: 'maya-oss',
      repoName: 'cli-toolkit',
      isPrivate: false,
      langs: ['Go', 'TypeScript']
    },
    {
      accountId: 'maya-oss',
      repoName: 'realtime-canvas',
      isPrivate: false,
      langs: ['TypeScript', 'Rust', 'CSS']
    },
    {
      accountId: 'maya-startup',
      repoName: 'core-platform',
      isPrivate: true,
      langs: ['TypeScript', 'SQL', 'Python']
    },
    {
      accountId: 'maya-startup',
      repoName: 'billing-engine',
      isPrivate: true,
      langs: ['Go', 'SQL', 'Dockerfile']
    },
    {
      accountId: 'maya-startup',
      repoName: 'infra-terraform',
      isPrivate: true,
      langs: ['Terraform', 'Shell', 'YAML']
    },
    {
      accountId: 'maya-agency',
      repoName: 'client-mobile',
      isPrivate: true,
      langs: ['Swift', 'TypeScript', 'CSS']
    },
    {
      accountId: 'maya-agency',
      repoName: 'studio-showcase',
      isPrivate: false,
      langs: ['TypeScript', 'CSS', 'HTML']
    }
  ];

  const rawCommits = [];
  const totalDays = 950; // ~2.6 years -> spans 3+ calendar years
  const refMs = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
    18,
    0,
    0
  );

  let shaCounter = 1;
  for (let daysAgo = totalDays; daysAgo >= 0; daysAgo -= 1) {
    const dayMs = refMs - daysAgo * 86400000;
    const d = new Date(dayMs);
    const dow = d.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;

    const wave = Math.cos(daysAgo / 27) * 0.12;
    const activeProb = (isWeekend ? 0.48 : 0.8) + wave;
    if (rand() > activeProb && daysAgo > 2) continue;

    const commitCount = daysAgo <= 1
      ? 2 + Math.floor(rand() * 3)
      : 1 + Math.floor(Math.pow(rand(), 1.6) * (isWeekend ? 5 : 9));

    for (let i = 0; i < commitCount; i += 1) {
      const roll = rand();
      let targetAccount;
      if (isWeekend) {
        targetAccount = roll < 0.65 ? 'maya-oss' : roll < 0.85 ? 'maya-startup' : 'maya-agency';
      } else {
        targetAccount = roll < 0.46 ? 'maya-startup' : roll < 0.74 ? 'maya-agency' : 'maya-oss';
      }

      const pool = repoCatalog.filter((r) => r.accountId === targetAccount);
      const repo = pool[Math.floor(rand() * pool.length)];

      const hourBucket = rand() < 0.68
        ? 9 + Math.floor(rand() * 9)
        : (19 + Math.floor(rand() * 6)) % 24;
      const minute = Math.floor(rand() * 60);
      const commitTs = Math.floor(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hourBucket, minute, 0) / 1000
      );

      const primaryLang = repo.langs[Math.floor(rand() * repo.langs.length)];
      const secondaryLang = repo.langs.length > 1 && rand() < 0.32
        ? repo.langs[(repo.langs.indexOf(primaryLang) + 1) % repo.langs.length]
        : null;

      const scale = rand() < 0.1 ? 3.2 : 1;
      const add1 = Math.round((14 + rand() * 88) * scale);
      const del1 = Math.round((5 + rand() * 42) * scale);
      const files1 = 1 + Math.floor(rand() * 4);

      const languages = {
        [primaryLang]: { additions: add1, deletions: del1, files: files1 }
      };
      let totalAdd = add1;
      let totalDel = del1;
      let totalFiles = files1;

      if (secondaryLang) {
        const add2 = Math.round(6 + rand() * 34);
        const del2 = Math.round(2 + rand() * 16);
        const files2 = 1 + Math.floor(rand() * 2);
        languages[secondaryLang] = { additions: add2, deletions: del2, files: files2 };
        totalAdd += add2;
        totalDel += del2;
        totalFiles += files2;
      }

      const sha = `triple${String(shaCounter++).padStart(34, '0')}`;
      rawCommits.push({
        sha,
        timestamp: commitTs,
        additions: totalAdd,
        deletions: totalDel,
        filesChanged: totalFiles,
        languages,
        accountId: repo.accountId,
        repoName: repo.repoName,
        repoFullName: `${repo.accountId}/${repo.repoName}`,
        repoUrl: `https://github.com/${repo.accountId}/${repo.repoName}`,
        isPrivate: repo.isPrivate
      });
    }
  }

  return aggregateStats({
    accounts,
    rawCommits,
    meta: {
      title: 'Multi-Year Code Activity',
      subtitle: 'Unified commits, lines, languages, and rhythms across @maya-oss + @maya-startup + @maya-agency',
      timezone: 'UTC',
      isDemo: true,
      profile: {
        name: 'Maya Lin',
        website: 'https://github.com/daveklee/unified-git-stats',
        accent: '#38bdf8'
      },
      options: {
        includePrivate: true,
        includeForks: false,
        includeMerges: false,
        ignoreLockfiles: true,
        exposePrivateRepoNames: false
      }
    },
    referenceDate
  });
}
