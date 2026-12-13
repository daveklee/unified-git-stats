import path from 'node:path';

export const LANGUAGE_COLORS = {
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Python: '#3572A5',
  Rust: '#dea584',
  Go: '#00ADD8',
  HTML: '#e34c26',
  CSS: '#663399',
  SCSS: '#c6538c',
  Shell: '#89e051',
  SQL: '#e38c00',
  JSON: '#7c8594',
  YAML: '#cb171e',
  Markdown: '#083fa1',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Java: '#b07219',
  C: '#555555',
  'C++': '#f34b7d',
  'C#': '#178600',
  Ruby: '#701516',
  PHP: '#4F5D95',
  Dart: '#00B4AB',
  Svelte: '#ff3e00',
  Vue: '#41b883',
  Astro: '#ff5a03',
  Dockerfile: '#384d54',
  Makefile: '#427819',
  TOML: '#9c4221',
  GraphQL: '#e10098',
  Zig: '#ec915c',
  Elixir: '#6e4a7e',
  Lua: '#000080',
  R: '#198CE7',
  Terraform: '#5c4ee5',
  Other: '#94a3b8'
};

const EXT_TO_LANGUAGE = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.pyi': 'Python',
  '.ipynb': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.html': 'HTML',
  '.htm': 'HTML',
  '.css': 'CSS',
  '.scss': 'SCSS',
  '.sass': 'SCSS',
  '.less': 'CSS',
  '.sh': 'Shell',
  '.bash': 'Shell',
  '.zsh': 'Shell',
  '.fish': 'Shell',
  '.sql': 'SQL',
  '.json': 'JSON',
  '.jsonc': 'JSON',
  '.yml': 'YAML',
  '.yaml': 'YAML',
  '.md': 'Markdown',
  '.mdx': 'Markdown',
  '.swift': 'Swift',
  '.kt': 'Kotlin',
  '.kts': 'Kotlin',
  '.java': 'Java',
  '.c': 'C',
  '.h': 'C',
  '.cpp': 'C++',
  '.cc': 'C++',
  '.cxx': 'C++',
  '.hpp': 'C++',
  '.cs': 'C#',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.dart': 'Dart',
  '.svelte': 'Svelte',
  '.vue': 'Vue',
  '.astro': 'Astro',
  '.toml': 'TOML',
  '.graphql': 'GraphQL',
  '.gql': 'GraphQL',
  '.zig': 'Zig',
  '.ex': 'Elixir',
  '.exs': 'Elixir',
  '.lua': 'Lua',
  '.r': 'R',
  '.tf': 'Terraform',
  '.tfvars': 'Terraform'
};

const BASENAME_TO_LANGUAGE = {
  dockerfile: 'Dockerfile',
  makefile: 'Makefile',
  gnumakefile: 'Makefile',
  cmakelists: 'C++'
};

const IGNORED_BASENAMES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'cargo.lock',
  'poetry.lock',
  'pipfile.lock',
  'uv.lock',
  'gemfile.lock',
  'composer.lock',
  'go.sum',
  'flake.lock',
  'podfile.lock',
  'package.resolved'
]);

const IGNORED_PATH_PATTERNS = [
  /(^|\/)node_modules\//i,
  /(^|\/)vendor\//i,
  /(^|\/)\.pnp\./i,
  /\.min\.(js|css)$/i,
  /\.bundle\.(js|css)$/i,
  /\.map$/i,
  /\.snap$/i,
  /\.pb\.(go|ts|js|py)$/i,
  /\.generated\./i
];

/**
 * Normalize git numstat rename syntax like "src/{old.ts => new.ts}" or "old.ts => new.ts"
 */
export function normalizeGitPath(rawPath) {
  let clean = rawPath.trim();
  if (clean.includes('=>')) {
    clean = clean.replace(/\{[^{}]*=>\s*([^{}]*)\}/g, '$1');
    if (clean.includes('=>')) {
      const parts = clean.split('=>');
      clean = parts[parts.length - 1].trim();
    }
  }
  return clean.replace(/^"|"$/g, '');
}

export function isIgnoredLockOrGenerated(filePath) {
  const normalized = normalizeGitPath(filePath);
  const base = path.posix.basename(normalized).toLowerCase();
  if (IGNORED_BASENAMES.has(base)) {
    return true;
  }
  return IGNORED_PATH_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function detectLanguage(filePath) {
  const normalized = normalizeGitPath(filePath);
  const base = path.posix.basename(normalized).toLowerCase();

  if (BASENAME_TO_LANGUAGE[base]) {
    return BASENAME_TO_LANGUAGE[base];
  }
  if (base.startsWith('dockerfile.')) {
    return 'Dockerfile';
  }

  const ext = path.posix.extname(base);
  if (ext && EXT_TO_LANGUAGE[ext]) {
    return EXT_TO_LANGUAGE[ext];
  }
  return 'Other';
}

export function getLanguageColor(language) {
  return LANGUAGE_COLORS[language] || LANGUAGE_COLORS.Other;
}
