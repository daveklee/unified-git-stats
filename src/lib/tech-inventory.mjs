import path from 'node:path';

import {
  addDaysToDateKey,
  createDatePartsFormatter
} from './aggregator.mjs';
import {
  detectLanguage,
  isIgnoredLockOrGenerated,
  normalizeGitPath
} from './languages.mjs';

const FRAMEWORK_NAMES = {
  react: 'React',
  'react-dom': 'React',
  next: 'Next.js',
  vue: 'Vue',
  nuxt: 'Nuxt',
  svelte: 'Svelte',
  '@sveltejs/kit': 'SvelteKit',
  astro: 'Astro',
  angular: 'Angular',
  '@angular/core': 'Angular',
  express: 'Express',
  fastify: 'Fastify',
  nestjs: 'NestJS',
  '@nestjs/core': 'NestJS',
  remix: 'Remix',
  '@remix-run/react': 'Remix',
  django: 'Django',
  flask: 'Flask',
  fastapi: 'FastAPI',
  rails: 'Ruby on Rails',
  laravel: 'Laravel',
  'spring-boot': 'Spring Boot',
  'github.com/gin-gonic/gin': 'Gin',
  'github.com/gofiber/fiber': 'Fiber'
};

const TOOL_DISPLAY_NAMES = {
  vite: 'Vite',
  webpack: 'webpack',
  rollup: 'Rollup',
  esbuild: 'esbuild',
  parcel: 'Parcel',
  turbo: 'Turborepo',
  nx: 'Nx',
  eslint: 'ESLint',
  prettier: 'Prettier',
  vitest: 'Vitest',
  jest: 'Jest',
  mocha: 'Mocha',
  playwright: 'Playwright',
  '@playwright/test': 'Playwright',
  cypress: 'Cypress',
  tailwindcss: 'Tailwind CSS',
  tsx: 'tsx',
  'ts-node': 'ts-node',
  nodemon: 'nodemon',
  concurrently: 'concurrently',
  husky: 'Husky',
  'lint-staged': 'lint-staged',
  wrangler: 'Cloudflare Wrangler',
  'netlify-cli': 'Netlify',
  vercel: 'Vercel',
  prisma: 'Prisma',
  'drizzle-kit': 'Drizzle Kit',
  pytest: 'pytest',
  ruff: 'Ruff',
  black: 'Black',
  mypy: 'mypy',
  poetry: 'Poetry',
  uv: 'uv',
  cargo: 'Cargo',
  'golangci-lint': 'golangci-lint'
};

const TOOL_PACKAGE_NAMES = new Set(Object.keys(TOOL_DISPLAY_NAMES));

const SKIP_PACKAGES = new Set([
  'python',
  'php',
  'node',
  'npm'
]);

const MANIFEST_BASENAMES = new Set([
  'package.json',
  'requirements.txt',
  'requirements-dev.txt',
  'requirements_dev.txt',
  'pyproject.toml',
  'pipfile',
  'setup.py',
  'setup.cfg',
  'cargo.toml',
  'go.mod',
  'gemfile',
  'composer.json',
  'mix.exs',
  'pubspec.yaml',
  'package.swift',
  'podfile',
  'build.gradle',
  'build.gradle.kts',
  'pom.xml',
  'environment.yml'
]);

const PATH_TOOLS = [
  { test: (p, base) => base === 'dockerfile' || base.startsWith('dockerfile.'), name: 'Docker' },
  { test: (p, base) => /^docker-compose.*\.ya?ml$/.test(base), name: 'Docker Compose' },
  { test: (p) => /(^|\/)\.github\/workflows\/.+\.ya?ml$/.test(p), name: 'GitHub Actions' },
  { test: (p, base) => base.endsWith('.tf') || base.endsWith('.tfvars'), name: 'Terraform' },
  { test: (p, base) => base === 'wrangler.toml' || base === 'wrangler.json' || base === 'wrangler.jsonc', name: 'Cloudflare Wrangler' },
  { test: (p, base) => base === 'netlify.toml', name: 'Netlify' },
  { test: (p, base) => base === 'vercel.json', name: 'Vercel' },
  { test: (p, base) => base === 'jenkinsfile', name: 'Jenkins' },
  { test: (p, base) => base === '.gitlab-ci.yml', name: 'GitLab CI' },
  { test: (p, base) => base === 'flake.nix', name: 'Nix' },
  { test: (p, base) => base === 'makefile' || base === 'gnumakefile', name: 'Make' },
  { test: (p, base) => base === 'chart.yaml', name: 'Helm' },
  { test: (p, base) => base === 'kustomization.yaml' || base === 'kustomization.yml', name: 'Kustomize' },
  { test: (p, base) => base === 'serverless.yml' || base === 'serverless.yaml', name: 'Serverless Framework' },
  { test: (p, base) => base === 'pulumi.yaml' || base === 'pulumi.yml', name: 'Pulumi' },
  { test: (p, base) => /^vite\.config\./.test(base), name: 'Vite' },
  { test: (p, base) => /^vitest\.config\./.test(base), name: 'Vitest' },
  { test: (p, base) => /^webpack\.config\./.test(base), name: 'webpack' },
  { test: (p, base) => /^rollup\.config\./.test(base), name: 'Rollup' },
  { test: (p, base) => base === 'tsconfig.json' || /^tsconfig\..+\.json$/.test(base), name: 'TypeScript' },
  { test: (p, base) => base.startsWith('.eslintrc') || /^eslint\.config\./.test(base), name: 'ESLint' },
  { test: (p, base) => base.startsWith('.prettierrc') || /^prettier\.config\./.test(base), name: 'Prettier' },
  { test: (p, base) => /^tailwind\.config\./.test(base), name: 'Tailwind CSS' }
];

const SKIP_TECH_LANGUAGES = new Set(['Other', 'Dockerfile', 'Makefile', 'JSON', 'YAML', 'Markdown', 'TOML']);
const GROUP_ORDER = ['technologies', 'tools', 'plugins', 'libraries'];
const GROUP_LABELS = {
  technologies: 'Technologies',
  tools: 'Tools',
  plugins: 'Plugins',
  libraries: 'Libraries'
};

export function isManifestPath(filePath) {
  const normalized = normalizeGitPath(filePath).toLowerCase();
  const base = path.posix.basename(normalized);
  if (MANIFEST_BASENAMES.has(base)) return true;
  if (base.endsWith('.csproj')) return true;
  if (/^requirements.+\.txt$/.test(base)) return true;
  return false;
}

function ecosystemForManifest(filePath) {
  const base = path.posix.basename(normalizeGitPath(filePath)).toLowerCase();
  if (base === 'package.json') return 'npm';
  if (base === 'cargo.toml') return 'cargo';
  if (base === 'go.mod') return 'go';
  if (base === 'gemfile') return 'rubygems';
  if (base === 'composer.json') return 'composer';
  if (base === 'mix.exs') return 'hex';
  if (base === 'pubspec.yaml') return 'pub';
  if (base === 'package.swift' || base === 'podfile') return 'swift';
  if (base.endsWith('.csproj')) return 'nuget';
  if (base === 'pom.xml' || base.startsWith('build.gradle')) return 'maven';
  return 'pypi';
}

function stripVersionSpec(raw) {
  return String(raw || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .split(/[<>=!~\s\[]/)[0]
    .replace(/,.*$/, '')
    .trim();
}

function pushDep(out, name, ecosystem) {
  const cleaned = String(name || '').trim();
  if (!cleaned) return;
  if (SKIP_PACKAGES.has(cleaned.toLowerCase())) return;
  if (cleaned.startsWith('@types/')) return;
  if (cleaned.startsWith('ext-')) return;
  out.push({ name: cleaned, ecosystem });
}

export function extractDependencies(filePath, content) {
  if (!content || !String(content).trim()) return [];
  const ecosystem = ecosystemForManifest(filePath);
  const base = path.posix.basename(normalizeGitPath(filePath)).toLowerCase();
  const deps = [];

  if (base === 'package.json' || base === 'composer.json') {
    try {
      const json = JSON.parse(content);
      const buckets = base === 'package.json'
        ? ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
        : ['require', 'require-dev'];
      for (const bucket of buckets) {
        const block = json?.[bucket];
        if (!block || typeof block !== 'object') continue;
        for (const name of Object.keys(block)) {
          pushDep(deps, name, ecosystem);
        }
      }
    } catch {
      // Ignore unreadable manifests from partial history.
    }
    return deps;
  }

  if (base === 'go.mod') {
    const lines = content.split('\n');
    let inRequire = false;
    for (const raw of lines) {
      const line = raw.replace(/\/\/.*$/, '').trim();
      if (!line) continue;
      if (line.startsWith('require (')) {
        inRequire = true;
        continue;
      }
      if (inRequire && line === ')') {
        inRequire = false;
        continue;
      }
      if (line.startsWith('require ')) {
        pushDep(deps, line.slice('require '.length).trim().split(/\s+/)[0], ecosystem);
        continue;
      }
      if (inRequire) {
        pushDep(deps, line.split(/\s+/)[0], ecosystem);
      }
    }
    return deps;
  }

  if (base === 'cargo.toml' || base === 'pyproject.toml' || base === 'pipfile') {
    const lines = content.split('\n');
    let section = '';
    for (const raw of lines) {
      const line = raw.replace(/#.*$/, '').trim();
      if (!line) continue;
      const sectionMatch = line.match(/^\[(.+)\]$/);
      if (sectionMatch) {
        section = sectionMatch[1].trim().toLowerCase();
        continue;
      }
      const isDepSection =
        section === 'dependencies' ||
        section === 'dev-dependencies' ||
        section === 'build-dependencies' ||
        section === 'project' ||
        section === 'tool.poetry.dependencies' ||
        section === 'tool.poetry.dev-dependencies' ||
        section === 'packages' ||
        section === 'dev-packages';
      if (!isDepSection) continue;

      if (section === 'project') {
        continue;
      }

      const assign = line.match(/^([A-Za-z0-9_.-]+)\s*=/);
      if (assign) {
        pushDep(deps, assign[1], ecosystem);
      }
    }

    if (base === 'pyproject.toml') {
      const arrayMatch = content.match(/dependencies\s*=\s*\[([\s\S]*?)\]/);
      if (arrayMatch) {
        for (const part of arrayMatch[1].split(',')) {
          const name = stripVersionSpec(part);
          if (name) pushDep(deps, name, ecosystem);
        }
      }
    }
    return deps;
  }

  if (base === 'gemfile' || base === 'podfile') {
    for (const raw of content.split('\n')) {
      const match = raw.match(/^\s*(?:gem|pod)\s+['"]([^'"]+)['"]/);
      if (match) pushDep(deps, match[1], ecosystem);
    }
    return deps;
  }

  if (base.endsWith('.csproj')) {
    const re = /Include\s*=\s*"([^"]+)"/g;
    let match;
    while ((match = re.exec(content))) {
      pushDep(deps, match[1], ecosystem);
    }
    return deps;
  }

  if (base === 'pubspec.yaml') {
    const lines = content.split('\n');
    let section = '';
    for (const raw of lines) {
      if (/^\S/.test(raw) && raw.trim().endsWith(':')) {
        section = raw.trim().slice(0, -1);
        continue;
      }
      if (section !== 'dependencies' && section !== 'dev_dependencies') continue;
      const match = raw.match(/^\s{2}([A-Za-z0-9_]+)\s*:/);
      if (match) pushDep(deps, match[1], ecosystem);
    }
    return deps;
  }

  // requirements*.txt, setup.cfg, and other line-oriented lists
  for (const raw of content.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line || line.startsWith('-')) continue;
    const name = stripVersionSpec(line.split(';')[0]);
    if (name && /^[A-Za-z0-9_.-]+$/.test(name)) {
      pushDep(deps, name, ecosystem);
    }
  }
  return deps;
}

export function classifyDependency(name, ecosystem = 'npm') {
  const lower = String(name || '').toLowerCase();
  if (FRAMEWORK_NAMES[lower] || FRAMEWORK_NAMES[name]) {
    return {
      id: `tech:${FRAMEWORK_NAMES[lower] || FRAMEWORK_NAMES[name]}`,
      group: 'technologies',
      kind: 'framework',
      name: FRAMEWORK_NAMES[lower] || FRAMEWORK_NAMES[name],
      ecosystem
    };
  }
  if (lower === 'typescript') {
    return {
      id: 'tech:TypeScript',
      group: 'technologies',
      kind: 'language',
      name: 'TypeScript',
      ecosystem
    };
  }
  if (/plugin/i.test(name) || /preset/i.test(name)) {
    return {
      id: `plugin:${ecosystem}:${lower}`,
      group: 'plugins',
      kind: 'plugin',
      name,
      ecosystem
    };
  }
  if (TOOL_PACKAGE_NAMES.has(lower) || lower.endsWith('-cli')) {
    const display = TOOL_DISPLAY_NAMES[lower] || name;
    const idName = display.toLowerCase();
    return {
      id: `tool:${idName}`,
      group: 'tools',
      kind: 'tool',
      name: display,
      ecosystem
    };
  }
  return {
    id: `lib:${ecosystem}:${lower}`,
    group: 'libraries',
    kind: 'library',
    name,
    ecosystem
  };
}

export function detectPathSignals(filePath) {
  const normalized = normalizeGitPath(filePath);
  if (!normalized || isIgnoredLockOrGenerated(normalized)) return [];

  const lower = normalized.toLowerCase();
  const base = path.posix.basename(lower);
  const signals = [];

  const lang = detectLanguage(normalized);
  if (lang && !SKIP_TECH_LANGUAGES.has(lang)) {
    signals.push({
      id: `tech:${lang}`,
      group: 'technologies',
      kind: 'language',
      name: lang
    });
  }

  for (const rule of PATH_TOOLS) {
    if (rule.test(lower, base)) {
      const group = rule.name === 'TypeScript' ? 'technologies' : 'tools';
      signals.push({
        id: group === 'technologies' ? `tech:${rule.name}` : `tool:${rule.name.toLowerCase()}`,
        group,
        kind: group === 'technologies' ? 'language' : 'tool',
        name: rule.name
      });
    }
  }

  return signals;
}

export function resolveTechPeriod(since, { referenceDate = new Date(), timezone = 'auto' } = {}) {
  const { getParts, timezone: resolvedTz } = createDatePartsFormatter(timezone);
  const referenceDateKey = getParts(Math.floor(referenceDate.getTime() / 1000)).dateKey;
  const raw = String(since || 'last-12-months').trim();

  if (!raw || raw === 'last-12-months' || raw === '1y' || raw === '12m' || raw === 'past-year') {
    return {
      key: 'last-12-months',
      label: 'the last 12 months',
      rangeStart: addDaysToDateKey(referenceDateKey, -364),
      rangeEnd: referenceDateKey,
      timezone: resolvedTz
    };
  }

  if (raw === 'all-time' || raw === 'all') {
    return {
      key: 'all-time',
      label: 'all time',
      rangeStart: '0000-01-01',
      rangeEnd: referenceDateKey,
      timezone: resolvedTz
    };
  }

  if (/^\d{4}$/.test(raw)) {
    return {
      key: raw,
      label: raw,
      rangeStart: `${raw}-01-01`,
      rangeEnd: `${raw}-12-31` < referenceDateKey ? `${raw}-12-31` : referenceDateKey,
      timezone: resolvedTz
    };
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return {
      key: `since-${raw}`,
      label: `since ${raw}`,
      rangeStart: raw,
      rangeEnd: referenceDateKey,
      timezone: resolvedTz
    };
  }

  const relative = raw.match(/^(\d+)([dmy])$/i);
  if (relative) {
    const amount = Number.parseInt(relative[1], 10);
    const unit = relative[2].toLowerCase();
    let days = amount;
    if (unit === 'm') days = amount * 30;
    if (unit === 'y') days = amount * 365;
    return {
      key: raw.toLowerCase(),
      label: `the last ${amount}${unit}`,
      rangeStart: addDaysToDateKey(referenceDateKey, -(Math.max(days, 1) - 1)),
      rangeEnd: referenceDateKey,
      timezone: resolvedTz
    };
  }

  throw new Error(
    `Invalid --since value "${since}". Use last-12-months, a year (2026), YYYY-MM-DD, 90d, 12m, 1y, or all-time.`
  );
}

function remember(map, item, dateKey, repoLabel) {
  const existing = map.get(item.id);
  if (!existing || dateKey < existing.firstDate) {
    map.set(item.id, {
      ...item,
      firstDate: dateKey,
      repo: repoLabel
    });
  }
}

function commitInPeriod(dateKey, period) {
  return dateKey >= period.rangeStart && dateKey <= period.rangeEnd;
}

export function collectCommitSignals(commits, period, getParts) {
  const before = new Map();
  const during = new Map();

  for (const commit of commits) {
    const dateKey = commit.dateKey || getParts(commit.timestamp).dateKey;
    const repoLabel = commit.isPrivate && !commit.exposePrivateRepoNames
      ? `${commit.accountId}/private`
      : (commit.repoFullName || commit.repoName || 'unknown');
    const inPeriod = commitInPeriod(dateKey, period);
    const paths = Array.isArray(commit.paths) ? commit.paths : [];

    const langs = commit.languages && typeof commit.languages === 'object'
      ? Object.keys(commit.languages)
      : [];
    for (const lang of langs) {
      if (!lang || SKIP_TECH_LANGUAGES.has(lang)) continue;
      const item = {
        id: `tech:${lang}`,
        group: 'technologies',
        kind: 'language',
        name: lang
      };
      remember(inPeriod ? during : before, item, dateKey, repoLabel);
    }

    for (const filePath of paths) {
      for (const signal of detectPathSignals(filePath)) {
        remember(inPeriod ? during : before, signal, dateKey, repoLabel);
      }
    }
  }

  return { before, during };
}

export function commitsNeedingManifestScan(commits) {
  if (!commits.length) return [];
  const sorted = [...commits].sort((a, b) => a.timestamp - b.timestamp || a.sha.localeCompare(b.sha));
  const selected = [];
  const seen = new Set();

  const consider = (commit) => {
    if (!commit || seen.has(commit.sha)) return;
    seen.add(commit.sha);
    selected.push(commit);
  };

  consider(sorted[0]);
  for (const commit of sorted) {
    const paths = Array.isArray(commit.paths) ? commit.paths : [];
    if (paths.some((filePath) => isManifestPath(filePath))) {
      consider(commit);
    }
  }
  consider(sorted[sorted.length - 1]);
  return selected;
}

export async function collectManifestSignals({
  commits,
  period,
  getParts,
  listFilesAtCommit,
  readFileAtCommit
}) {
  const before = new Map();
  const during = new Map();
  const scanCommits = commitsNeedingManifestScan(commits);

  for (const commit of scanCommits) {
    const dateKey = commit.dateKey || getParts(commit.timestamp).dateKey;
    const repoLabel = commit.isPrivate && !commit.exposePrivateRepoNames
      ? `${commit.accountId}/private`
      : (commit.repoFullName || commit.repoName || 'unknown');
    const inPeriod = commitInPeriod(dateKey, period);
    let files = [];
    try {
      files = await listFilesAtCommit(commit.sha);
    } catch {
      files = [];
    }

    for (const filePath of files) {
      if (!isManifestPath(filePath) || isIgnoredLockOrGenerated(filePath)) continue;
      let content = null;
      try {
        content = await readFileAtCommit(commit.sha, filePath);
      } catch {
        content = null;
      }
      if (!content) continue;
      for (const dep of extractDependencies(filePath, content)) {
        const item = classifyDependency(dep.name, dep.ecosystem);
        remember(inPeriod ? during : before, item, dateKey, repoLabel);
      }
    }
  }

  return { before, during };
}

function mergeMaps(target, source) {
  for (const [id, item] of source.entries()) {
    const existing = target.get(id);
    if (!existing || item.firstDate < existing.firstDate) {
      target.set(id, item);
    }
  }
}

export function diffNewTech(beforeMaps, duringMaps) {
  const before = new Map();
  const during = new Map();
  for (const map of beforeMaps) mergeMaps(before, map);
  for (const map of duringMaps) mergeMaps(during, map);

  const groups = {
    technologies: [],
    tools: [],
    plugins: [],
    libraries: []
  };

  for (const item of during.values()) {
    if (before.has(item.id)) continue;
    groups[item.group]?.push(item);
  }

  for (const key of GROUP_ORDER) {
    groups[key].sort((a, b) => a.name.localeCompare(b.name) || a.firstDate.localeCompare(b.firstDate));
  }

  return {
    groups,
    total: GROUP_ORDER.reduce((sum, key) => sum + groups[key].length, 0)
  };
}

export function buildDemoNewTechReport(period) {
  return {
    period,
    groups: {
      technologies: [
        { name: 'Rust', firstDate: period.rangeStart, repo: 'alex-personal/shader-lab', group: 'technologies' },
        { name: 'Go', firstDate: period.rangeStart, repo: 'alex-personal/edge-cache-kit', group: 'technologies' }
      ],
      tools: [
        { name: 'Docker', firstDate: period.rangeStart, repo: 'alex-work/pipeline-worker', group: 'tools' }
      ],
      plugins: [
        { name: 'vite-plugin-inspect', firstDate: period.rangeStart, repo: 'alex-personal/unified-git-stats', group: 'plugins' }
      ],
      libraries: [
        { name: 'zod', firstDate: period.rangeStart, repo: 'alex-work/studio-api', group: 'libraries' }
      ]
    },
    total: 5,
    isDemo: true
  };
}

export function formatNewTechReport(report) {
  const period = report.period;
  const lines = [
    '',
    `New technologies, plugins, tools, and libraries (${period.label}: ${period.rangeStart} → ${period.rangeEnd})`
  ];

  if (!report.total) {
    lines.push('  none detected');
    return lines.join('\n');
  }

  for (const key of GROUP_ORDER) {
    const items = report.groups[key] || [];
    if (!items.length) continue;
    lines.push(`  ${GROUP_LABELS[key]} (${items.length})`);
    const width = Math.min(
      28,
      Math.max(...items.map((item) => item.name.length), 8)
    );
    for (const item of items) {
      const repo = item.repo ? `  ${item.repo}` : '';
      lines.push(`    ${item.name.padEnd(width)}  first used ${item.firstDate}${repo}`);
    }
  }

  return lines.join('\n');
}

export function printNewTechReport(report, log = console.log) {
  log(formatNewTechReport(report));
}

export async function buildNewTechReport({
  repoSnapshots,
  since,
  timezone = 'auto',
  referenceDate = new Date()
}) {
  const period = resolveTechPeriod(since, { referenceDate, timezone });
  const { getParts } = createDatePartsFormatter(timezone);
  const beforeMaps = [];
  const duringMaps = [];

  for (const snapshot of repoSnapshots) {
    const commits = snapshot.commits || [];
    const pathSignals = collectCommitSignals(commits, period, getParts);
    beforeMaps.push(pathSignals.before);
    duringMaps.push(pathSignals.during);

    if (snapshot.listFilesAtCommit && snapshot.readFileAtCommit) {
      const manifestSignals = await collectManifestSignals({
        commits,
        period,
        getParts,
        listFilesAtCommit: snapshot.listFilesAtCommit,
        readFileAtCommit: snapshot.readFileAtCommit
      });
      beforeMaps.push(manifestSignals.before);
      duringMaps.push(manifestSignals.during);
    }
  }

  const diff = diffNewTech(beforeMaps, duringMaps);
  return {
    period,
    ...diff,
    isDemo: false
  };
}
