import { detectLanguage, isIgnoredLockOrGenerated, normalizeGitPath } from './languages.mjs';

export const COMMIT_MARKER = '<<<GHS_COMMIT>>>';

function matchesAuthorFilter(commit, normalizedFilters) {
  if (!normalizedFilters.length) return true;
  const email = (commit.authorEmail || '').toLowerCase();
  const name = (commit.authorName || '').toLowerCase();
  return normalizedFilters.some(
    (needle) => (email && email.includes(needle)) || (name && name.includes(needle))
  );
}

/**
 * Parses output of:
 *   git log --all [--no-merges] --numstat --format='<<<GHS_COMMIT>>>%H%x1f%at%x1f%ae%x1f%an'
 *
 * Also supports legacy 2-field format (%H%x1f%at).
 *
 * Returns an array of commit objects:
 *   { sha, timestamp, authorEmail, authorName, additions, deletions, filesChanged, languages, paths }
 */
export function parseGitLogNumstat(output, { ignoreLockfiles = true, authorFilter = [] } = {}) {
  if (!output || !output.trim()) return [];

  const normalizedFilters = Array.isArray(authorFilter)
    ? authorFilter.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean)
    : [];

  const commits = [];
  const lines = output.split('\n');
  let current = null;

  const pushCurrent = () => {
    if (current && matchesAuthorFilter(current, normalizedFilters)) {
      commits.push(current);
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line) continue;

    if (line.startsWith(COMMIT_MARKER)) {
      pushCurrent();
      const payload = line.slice(COMMIT_MARKER.length);
      const [sha, tsRaw, authorEmail = '', authorName = ''] = payload.split('\x1f');
      const timestamp = Number.parseInt(tsRaw, 10);
      if (!sha || Number.isNaN(timestamp)) {
        current = null;
        continue;
      }
      current = {
        sha,
        timestamp,
        authorEmail,
        authorName,
        additions: 0,
        deletions: 0,
        filesChanged: 0,
        languages: {},
        paths: []
      };
      continue;
    }

    if (!current) continue;

    // Numstat lines have the format: <added>\t<deleted>\t<path>
    const firstTab = line.indexOf('\t');
    if (firstTab === -1) continue;
    const secondTab = line.indexOf('\t', firstTab + 1);
    if (secondTab === -1) continue;

    const addStr = line.slice(0, firstTab);
    const delStr = line.slice(firstTab + 1, secondTab);
    const filePath = line.slice(secondTab + 1);

    if (ignoreLockfiles && isIgnoredLockOrGenerated(filePath)) {
      continue;
    }

    current.filesChanged += 1;
    current.paths.push(normalizeGitPath(filePath));

    // Binary files report "-" for additions and deletions
    const additions = addStr === '-' ? 0 : Number.parseInt(addStr, 10) || 0;
    const deletions = delStr === '-' ? 0 : Number.parseInt(delStr, 10) || 0;

    current.additions += additions;
    current.deletions += deletions;

    const lang = detectLanguage(filePath);
    if (!current.languages[lang]) {
      current.languages[lang] = { additions: 0, deletions: 0, files: 0 };
    }
    current.languages[lang].additions += additions;
    current.languages[lang].deletions += deletions;
    current.languages[lang].files += 1;
  }

  pushCurrent();

  return commits;
}
