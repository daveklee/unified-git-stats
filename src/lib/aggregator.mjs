import { getLanguageColor } from './languages.mjs';

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a Unix timestamp (seconds) into date/time parts in the target IANA timezone.
 */
export function createDatePartsFormatter(timezone) {
  const tz = timezone && timezone !== 'auto'
    ? timezone
    : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short'
  });

  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  return {
    timezone: tz,
    getParts(unixSeconds) {
      const date = new Date(unixSeconds * 1000);
      const parts = formatter.formatToParts(date);
      let year = 0;
      let month = 0;
      let day = 0;
      let hour = 0;
      let weekday = 0;

      for (const p of parts) {
        if (p.type === 'year') year = Number.parseInt(p.value, 10);
        else if (p.type === 'month') month = Number.parseInt(p.value, 10);
        else if (p.type === 'day') day = Number.parseInt(p.value, 10);
        else if (p.type === 'hour') hour = Number.parseInt(p.value, 10) % 24;
        else if (p.type === 'weekday') weekday = weekdayMap[p.value] ?? 0;
      }

      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return {
        year,
        month,
        day,
        hour,
        weekday,
        dateKey: `${year}-${mm}-${dd}`,
        monthKey: `${year}-${mm}`
      };
    }
  };
}

export function dateKeyToUtcMs(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysToDateKey(dateKey, deltaDays) {
  const ms = dateKeyToUtcMs(dateKey) + deltaDays * 86400000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeStreaks(sortedDateKeys, referenceDateKey) {
  if (!sortedDateKeys.length) {
    return {
      longest: { days: 0, start: null, end: null },
      current: { days: 0, start: null, end: null }
    };
  }

  let longest = { days: 1, start: sortedDateKeys[0], end: sortedDateKeys[0] };
  let runStart = sortedDateKeys[0];
  let runPrev = sortedDateKeys[0];
  let runLen = 1;

  for (let i = 1; i < sortedDateKeys.length; i += 1) {
    const curr = sortedDateKeys[i];
    const diffDays = Math.round((dateKeyToUtcMs(curr) - dateKeyToUtcMs(runPrev)) / 86400000);
    if (diffDays === 1) {
      runLen += 1;
      runPrev = curr;
    } else if (diffDays > 1) {
      if (runLen > longest.days || (runLen === longest.days && runPrev > longest.end)) {
        longest = { days: runLen, start: runStart, end: runPrev };
      }
      runStart = curr;
      runPrev = curr;
      runLen = 1;
    }
  }
  if (runLen > longest.days || (runLen === longest.days && runPrev > longest.end)) {
    longest = { days: runLen, start: runStart, end: runPrev };
  }

  // Current streak: must touch referenceDateKey or referenceDateKey - 1 day
  const dateSet = new Set(sortedDateKeys);
  const yesterday = addDaysToDateKey(referenceDateKey, -1);
  let anchor = null;
  if (dateSet.has(referenceDateKey)) anchor = referenceDateKey;
  else if (dateSet.has(yesterday)) anchor = yesterday;

  let current = { days: 0, start: null, end: null };
  if (anchor) {
    let cursor = anchor;
    let count = 0;
    while (dateSet.has(cursor)) {
      count += 1;
      cursor = addDaysToDateKey(cursor, -1);
    }
    const start = addDaysToDateKey(anchor, -(count - 1));
    current = { days: count, start, end: anchor };
  }

  return { longest, current };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function buildMonthSlots(periodKey, referenceDateKey, commits) {
  const slots = [];
  if (periodKey === 'last-12-months') {
    const [refY, refM] = referenceDateKey.split('-').map(Number);
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(refY, refM - 1 - i, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      slots.push({
        key: `${y}-${String(m + 1).padStart(2, '0')}`,
        label: `${MONTH_NAMES[m]} ${String(y).slice(-2)}`,
        shortLabel: MONTH_NAMES[m]
      });
    }
  } else if (/^\d{4}$/.test(periodKey)) {
    const year = Number.parseInt(periodKey, 10);
    for (let m = 0; m < 12; m += 1) {
      slots.push({
        key: `${year}-${String(m + 1).padStart(2, '0')}`,
        label: MONTH_NAMES[m],
        shortLabel: MONTH_NAMES[m]
      });
    }
  } else {
    // all-time: group by year or months if <= 24 months
    const monthKeys = [...new Set(commits.map((c) => c.monthKey))].sort();
    if (!monthKeys.length) return [];
    const [firstY, firstM] = monthKeys[0].split('-').map(Number);
    const [lastY, lastM] = monthKeys[monthKeys.length - 1].split('-').map(Number);
    const totalMonths = (lastY - firstY) * 12 + (lastM - firstM) + 1;

    if (totalMonths <= 24) {
      for (let i = 0; i < totalMonths; i += 1) {
        const d = new Date(Date.UTC(firstY, firstM - 1 + i, 1));
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth();
        slots.push({
          key: `${y}-${String(m + 1).padStart(2, '0')}`,
          label: `${MONTH_NAMES[m]} ${String(y).slice(-2)}`,
          shortLabel: MONTH_NAMES[m]
        });
      }
    } else {
      for (let y = firstY; y <= lastY; y += 1) {
        slots.push({
          key: String(y),
          label: String(y),
          shortLabel: String(y),
          isYearBucket: true
        });
      }
    }
  }
  return slots;
}

function summarizeCommitsForPeriod({
  commits,
  periodKey,
  rangeStart,
  rangeEnd,
  referenceDateKey,
  accounts,
  exposePrivateRepoNames,
  includeAccountSplit,
  perAccountCommitsInPeriod
}) {
  let additions = 0;
  let deletions = 0;
  let filesChanged = 0;
  let publicCommits = 0;
  let privateCommits = 0;
  let largestCommitLines = 0;
  const commitSizes = [];

  const activeDaysMap = new Map();
  const reposMap = new Map();
  const langTotals = new Map();
  const weekdays = WEEKDAY_NAMES.map((name, index) => ({
    index,
    name,
    commits: 0,
    lines: 0
  }));
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, commits: 0 }));

  const monthSlots = buildMonthSlots(periodKey, referenceDateKey, commits);
  const useYearBuckets = monthSlots.length > 0 && monthSlots[0].isYearBucket;
  const monthlyMap = new Map(
    monthSlots.map((slot) => [
      slot.key,
      {
        key: slot.key,
        label: slot.label,
        commits: 0,
        additions: 0,
        deletions: 0,
        byAccount: Object.fromEntries(accounts.map((a) => [a.id, 0]))
      }
    ])
  );

  for (const c of commits) {
    const lineDelta = c.additions + c.deletions;
    additions += c.additions;
    deletions += c.deletions;
    filesChanged += c.filesChanged;
    commitSizes.push(lineDelta);
    if (lineDelta > largestCommitLines) largestCommitLines = lineDelta;

    if (c.isPrivate) privateCommits += 1;
    else publicCommits += 1;

    // Daily bucket
    let dayEntry = activeDaysMap.get(c.dateKey);
    if (!dayEntry) {
      dayEntry = { date: c.dateKey, commits: 0, additions: 0, deletions: 0 };
      activeDaysMap.set(c.dateKey, dayEntry);
    }
    dayEntry.commits += 1;
    dayEntry.additions += c.additions;
    dayEntry.deletions += c.deletions;

    // Weekday & hour
    weekdays[c.weekday].commits += 1;
    weekdays[c.weekday].lines += lineDelta;
    hours[c.hour].commits += 1;

    // Monthly / yearly bucket
    const bucketKey = useYearBuckets ? String(c.year) : c.monthKey;
    const mEntry = monthlyMap.get(bucketKey);
    if (mEntry) {
      mEntry.commits += 1;
      mEntry.additions += c.additions;
      mEntry.deletions += c.deletions;
      if (mEntry.byAccount[c.accountId] !== undefined) {
        mEntry.byAccount[c.accountId] += 1;
      }
    }

    // Repo totals
    const repoKey = `${c.accountId}/${c.repoFullName}`;
    let repoEntry = reposMap.get(repoKey);
    if (!repoEntry) {
      repoEntry = {
        name: c.repoName,
        fullName: c.repoFullName,
        url: c.repoUrl,
        accountId: c.accountId,
        isPrivate: c.isPrivate,
        commits: 0,
        additions: 0,
        deletions: 0,
        languages: new Map()
      };
      reposMap.set(repoKey, repoEntry);
    }
    repoEntry.commits += 1;
    repoEntry.additions += c.additions;
    repoEntry.deletions += c.deletions;

    // Language totals
    for (const [lang, stats] of Object.entries(c.languages)) {
      const langLines = stats.additions + stats.deletions;
      let lEntry = langTotals.get(lang);
      if (!lEntry) {
        lEntry = { name: lang, color: getLanguageColor(lang), lines: 0, additions: 0, deletions: 0, files: 0 };
        langTotals.set(lang, lEntry);
      }
      lEntry.lines += langLines;
      lEntry.additions += stats.additions;
      lEntry.deletions += stats.deletions;
      lEntry.files += stats.files;

      repoEntry.languages.set(lang, (repoEntry.languages.get(lang) || 0) + langLines);
    }
  }

  const sortedDateKeys = [...activeDaysMap.keys()].sort();
  const streakRefDate = rangeEnd && rangeEnd < referenceDateKey ? rangeEnd : referenceDateKey;
  const streaks = computeStreaks(sortedDateKeys, streakRefDate);

  // Busiest day
  let busiestDay = null;
  for (const d of activeDaysMap.values()) {
    if (!busiestDay || d.commits > busiestDay.commits || (d.commits === busiestDay.commits && d.additions > busiestDay.additions)) {
      busiestDay = d;
    }
  }

  // Busiest month/bucket
  const monthly = [...monthlyMap.values()];
  let busiestMonth = null;
  for (const m of monthly) {
    if (m.commits > 0 && (!busiestMonth || m.commits > busiestMonth.commits)) {
      busiestMonth = { key: m.key, label: m.label, commits: m.commits, additions: m.additions, deletions: m.deletions };
    }
  }

  // Peak weekday & hour
  const peakWeekday = weekdays.reduce((best, w) => (w.commits > best.commits ? w : best), weekdays[0]);
  const peakHour = hours.reduce((best, h) => (h.commits > best.commits ? h : best), hours[0]);

  // Languages ranked
  const rankedLangs = [...langTotals.values()]
    .filter((l) => l.lines > 0 || l.files > 0)
    .sort((a, b) => b.lines - a.lines || b.files - a.files);

  const totalLangLines = rankedLangs.reduce((sum, l) => sum + l.lines, 0) || 1;
  const topLanguages = [];
  let otherLang = null;

  for (const l of rankedLangs) {
    if (l.name === 'Other' || topLanguages.length >= 9) {
      if (!otherLang) {
        otherLang = { name: 'Other', color: getLanguageColor('Other'), lines: 0, additions: 0, deletions: 0, files: 0 };
      }
      otherLang.lines += l.lines;
      otherLang.additions += l.additions;
      otherLang.deletions += l.deletions;
      otherLang.files += l.files;
    } else {
      topLanguages.push({
        ...l,
        share: Number(((l.lines / totalLangLines) * 100).toFixed(1))
      });
    }
  }
  if (otherLang && otherLang.lines > 0) {
    topLanguages.push({
      ...otherLang,
      share: Number(((otherLang.lines / totalLangLines) * 100).toFixed(1))
    });
  }

  // Repositories summary + privacy handling
  let publicReposTouched = 0;
  let privateReposTouched = 0;
  const publicRepoList = [];
  const privateAggByAccount = new Map();

  for (const r of reposMap.values()) {
    if (r.isPrivate) privateReposTouched += 1;
    else publicReposTouched += 1;

    let primaryLanguage = 'Other';
    let maxLangLines = -1;
    for (const [lang, lines] of r.languages.entries()) {
      if (lang !== 'Other' && lines > maxLangLines) {
        maxLangLines = lines;
        primaryLanguage = lang;
      }
    }

    if (!r.isPrivate || exposePrivateRepoNames) {
      publicRepoList.push({
        name: r.name,
        fullName: r.fullName,
        url: r.isPrivate ? null : r.url,
        accountId: r.accountId,
        isPrivate: r.isPrivate,
        commits: r.commits,
        additions: r.additions,
        deletions: r.deletions,
        primaryLanguage,
        primaryLanguageColor: getLanguageColor(primaryLanguage)
      });
    } else {
      let pAgg = privateAggByAccount.get(r.accountId);
      if (!pAgg) {
        pAgg = {
          accountId: r.accountId,
          repoCount: 0,
          commits: 0,
          additions: 0,
          deletions: 0,
          languages: new Map()
        };
        privateAggByAccount.set(r.accountId, pAgg);
      }
      pAgg.repoCount += 1;
      pAgg.commits += r.commits;
      pAgg.additions += r.additions;
      pAgg.deletions += r.deletions;
      for (const [lang, lines] of r.languages.entries()) {
        pAgg.languages.set(lang, (pAgg.languages.get(lang) || 0) + lines);
      }
    }
  }

  const topRepos = [...publicRepoList];
  if (!exposePrivateRepoNames) {
    for (const pAgg of privateAggByAccount.values()) {
      let primaryLanguage = 'Other';
      let maxLangLines = -1;
      for (const [lang, lines] of pAgg.languages.entries()) {
        if (lang !== 'Other' && lines > maxLangLines) {
          maxLangLines = lines;
          primaryLanguage = lang;
        }
      }
      topRepos.push({
        name: `Private Repos (${pAgg.repoCount})`,
        fullName: null,
        url: null,
        accountId: pAgg.accountId,
        isPrivate: true,
        isAggregatedPrivate: true,
        repoCount: pAgg.repoCount,
        commits: pAgg.commits,
        additions: pAgg.additions,
        deletions: pAgg.deletions,
        primaryLanguage,
        primaryLanguageColor: getLanguageColor(primaryLanguage)
      });
    }
  }

  topRepos.sort((a, b) => b.commits - a.commits || (b.additions + b.deletions) - (a.additions + a.deletions));
  const topReposLimited = topRepos.slice(0, 12);

  const totalCommits = commits.length;
  const activeDays = activeDaysMap.size;
  const linesChanged = additions + deletions;

  // Per-account comparison split (for combined scope)
  let accountSplit = null;
  if (includeAccountSplit && perAccountCommitsInPeriod) {
    const sumAccCommits = accounts.reduce(
      (sum, acc) => sum + (perAccountCommitsInPeriod.get(acc.id)?.length || 0),
      0
    ) || 1;
    const sumAccLines = accounts.reduce((sum, acc) => {
      const list = perAccountCommitsInPeriod.get(acc.id) || [];
      return sum + list.reduce((s, c) => s + c.additions + c.deletions, 0);
    }, 0) || 1;

    accountSplit = accounts.map((acc) => {
      const accCommits = perAccountCommitsInPeriod.get(acc.id) || [];
      let accAdd = 0;
      let accDel = 0;
      let accFiles = 0;
      const accDays = new Set();
      const accRepos = new Set();
      const accLangs = new Map();

      for (const c of accCommits) {
        accAdd += c.additions;
        accDel += c.deletions;
        accFiles += c.filesChanged;
        accDays.add(c.dateKey);
        accRepos.add(c.repoFullName);
        for (const [lang, st] of Object.entries(c.languages)) {
          if (lang === 'Other') continue;
          accLangs.set(lang, (accLangs.get(lang) || 0) + st.additions + st.deletions);
        }
      }

      const accStreaks = computeStreaks([...accDays].sort(), streakRefDate);
      let topLang = 'Other';
      let topLangVal = -1;
      for (const [lang, val] of accLangs.entries()) {
        if (val > topLangVal) {
          topLangVal = val;
          topLang = lang;
        }
      }

      return {
        id: acc.id,
        label: acc.label,
        username: acc.username,
        color: acc.color,
        commits: accCommits.length,
        additions: accAdd,
        deletions: accDel,
        netLines: accAdd - accDel,
        filesChanged: accFiles,
        activeDays: accDays.size,
        reposTouched: accRepos.size,
        longestStreak: accStreaks.longest.days,
        topLanguage: topLang,
        topLanguageColor: getLanguageColor(topLang),
        commitShare: Number(((accCommits.length / sumAccCommits) * 100).toFixed(1)),
        linesShare: Number((((accAdd + accDel) / sumAccLines) * 100).toFixed(1))
      };
    });
  }

  return {
    rangeStart,
    rangeEnd,
    summary: {
      commits: totalCommits,
      additions,
      deletions,
      netLines: additions - deletions,
      linesChanged,
      filesChanged,
      activeDays,
      reposTouched: publicReposTouched + privateReposTouched,
      publicReposTouched,
      privateReposTouched,
      publicCommits,
      privateCommits,
      avgCommitLines: totalCommits ? Math.round(linesChanged / totalCommits) : 0,
      medianCommitLines: median(commitSizes),
      avgCommitsPerActiveDay: activeDays ? Number((totalCommits / activeDays).toFixed(1)) : 0,
      largestCommitLines
    },
    streaks,
    records: {
      busiestDay,
      busiestMonth,
      peakWeekday: peakWeekday.commits > 0 ? peakWeekday : null,
      peakHour: peakHour.commits > 0 ? peakHour : null
    },
    weekdays,
    hours,
    monthly,
    languages: topLanguages,
    topRepos: topReposLimited,
    accountSplit
  };
}

/**
 * Aggregates raw commit records from multiple accounts into the final JSON dataset.
 *
 * @param {object} params
 * @param {Array} params.accounts - Account metadata list
 * @param {Array} params.rawCommits - Flat list of commits
 * @param {object} params.meta - Title, subtitle, timezone, isDemo, options, profile
 * @param {Date} [params.referenceDate] - "Today" reference date (defaults to now)
 */
export function aggregateStats({ accounts, rawCommits, meta = {}, referenceDate = new Date() }) {
  const { timezone, getParts } = createDatePartsFormatter(meta.timezone);
  const refParts = getParts(Math.floor(referenceDate.getTime() / 1000));
  const referenceDateKey = refParts.dateKey;
  const rollingStartKey = addDaysToDateKey(referenceDateKey, -364);
  const exposePrivateRepoNames = Boolean(meta.options?.exposePrivateRepoNames);

  const enriched = rawCommits.map((c) => {
    const parts = getParts(c.timestamp);
    return {
      ...c,
      ...parts
    };
  });

  // Deduplicate commits PER account by SHA
  const commitsByAccount = new Map(accounts.map((a) => [a.id, []]));
  const seenPerAccount = new Map(accounts.map((a) => [a.id, new Set()]));

  // Deduplicate commits GLOBALLY across all accounts by SHA
  const combinedCommits = [];
  const seenGlobal = new Set();

  enriched.sort((a, b) => a.timestamp - b.timestamp || a.sha.localeCompare(b.sha));

  for (const commit of enriched) {
    const accSet = seenPerAccount.get(commit.accountId);
    if (accSet && !accSet.has(commit.sha)) {
      accSet.add(commit.sha);
      commitsByAccount.get(commit.accountId).push(commit);
    }
    if (!seenGlobal.has(commit.sha)) {
      seenGlobal.add(commit.sha);
      combinedCommits.push(commit);
    }
  }

  const daily = {};

  for (const c of combinedCommits) {
    if (!daily[c.dateKey]) {
      daily[c.dateKey] = { c: 0, a: 0, d: 0, f: 0, by: {} };
    }
    daily[c.dateKey].c += 1;
    daily[c.dateKey].a += c.additions;
    daily[c.dateKey].d += c.deletions;
    daily[c.dateKey].f += c.filesChanged;
  }

  for (const acc of accounts) {
    for (const c of commitsByAccount.get(acc.id)) {
      if (!daily[c.dateKey]) {
        daily[c.dateKey] = { c: 0, a: 0, d: 0, f: 0, by: {} };
      }
      if (!daily[c.dateKey].by[acc.id]) {
        daily[c.dateKey].by[acc.id] = [0, 0, 0, 0];
      }
      const tuple = daily[c.dateKey].by[acc.id];
      tuple[0] += 1;
      tuple[1] += c.additions;
      tuple[2] += c.deletions;
      tuple[3] += c.filesChanged;
    }
  }

  const yearSet = new Set(combinedCommits.map((c) => c.year));
  yearSet.add(refParts.year);
  const years = [...yearSet].sort((a, b) => b - a);

  const periodDefs = [
    {
      key: 'last-12-months',
      label: 'Last 12 Months',
      rangeStart: rollingStartKey,
      rangeEnd: referenceDateKey,
      match: (c) => c.dateKey >= rollingStartKey && c.dateKey <= referenceDateKey
    },
    ...years.map((y) => ({
      key: String(y),
      label: String(y),
      rangeStart: `${y}-01-01`,
      rangeEnd: `${y}-12-31`,
      match: (c) => c.year === y
    })),
    {
      key: 'all-time',
      label: 'All Time',
      rangeStart: combinedCommits.length ? combinedCommits[0].dateKey : referenceDateKey,
      rangeEnd: referenceDateKey,
      match: () => true
    }
  ];

  const scopes = { all: {} };
  for (const acc of accounts) {
    scopes[acc.id] = {};
  }

  for (const pDef of periodDefs) {
    const perAccFiltered = new Map();
    for (const acc of accounts) {
      const accFiltered = commitsByAccount.get(acc.id).filter(pDef.match);
      perAccFiltered.set(acc.id, accFiltered);
      scopes[acc.id][pDef.key] = summarizeCommitsForPeriod({
        commits: accFiltered,
        periodKey: pDef.key,
        rangeStart: pDef.rangeStart,
        rangeEnd: pDef.rangeEnd,
        referenceDateKey,
        accounts,
        exposePrivateRepoNames,
        includeAccountSplit: false
      });
    }

    const combinedFiltered = combinedCommits.filter(pDef.match);
    scopes.all[pDef.key] = summarizeCommitsForPeriod({
      commits: combinedFiltered,
      periodKey: pDef.key,
      rangeStart: pDef.rangeStart,
      rangeEnd: pDef.rangeEnd,
      referenceDateKey,
      accounts,
      exposePrivateRepoNames,
      includeAccountSplit: true,
      perAccountCommitsInPeriod: perAccFiltered
    });
  }

  const profileMeta = meta.profile
    ? {
        name: meta.profile.name || '',
        website: meta.profile.website || '',
        accent: meta.profile.accent || ''
      }
    : undefined;

  return {
    schemaVersion: 1,
    meta: {
      title: meta.title || 'Yearly Code Activity',
      subtitle: meta.subtitle || 'Unified git statistics across multiple GitHub accounts',
      generatedAt: referenceDate.toISOString(),
      referenceDate: referenceDateKey,
      timezone,
      isDemo: Boolean(meta.isDemo),
      ...(profileMeta ? { profile: profileMeta } : {}),
      options: {
        includePrivate: meta.options?.includePrivate ?? true,
        includeForks: meta.options?.includeForks ?? false,
        includeMerges: meta.options?.includeMerges ?? false,
        ignoreLockfiles: meta.options?.ignoreLockfiles ?? true,
        exposePrivateRepoNames
      }
    },
    accounts: accounts.map((acc) => ({
      id: acc.id,
      username: acc.username,
      label: acc.label || acc.username,
      color: acc.color || '#10b981',
      url: `https://github.com/${acc.username}`,
      totalRepos: acc.totalRepos ?? 0,
      publicRepos: acc.publicRepos ?? 0,
      privateRepos: acc.privateRepos ?? 0
    })),
    years,
    periods: periodDefs.map((p) => ({
      key: p.key,
      label: p.label,
      rangeStart: p.rangeStart,
      rangeEnd: p.rangeEnd
    })),
    daily,
    scopes
  };
}
