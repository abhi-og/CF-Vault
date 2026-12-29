import {
  SOLVE_STATUS,
  STATUS_LABELS,
  buildProblemFolderPath,
  computeDailyStats,
  formatVerdictLabel,
  resolvePrimaryCategory,
} from './utils.js';

function escapeMd(text) {
  return String(text ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function formatStatusBadge(status) {
  switch (status) {
    case SOLVE_STATUS.SOLVED:
      return '✅ Solved';
    case SOLVE_STATUS.ATTEMPTED:
      return '🟡 Attempted';
    case SOLVE_STATUS.REVIEW:
      return '🔁 Need Review';
    default:
      return '⬜ Unsolved';
  }
}

/**
 * Generates the per-problem README.md stored alongside solution.<ext>.
 * @param {object} problem
 * @param {object|null} submission
 * @returns {string}
 */
export function buildProblemReadme(problem, submission = null) {
  const sub = submission || problem.lastSubmission || null;
  const key = problem.key || `${problem.contestId}${problem.index}`;
  const title = problem.title || key;
  const ratingText = problem.rating ? `${problem.rating}` : 'Unrated';
  const statusText = formatStatusBadge(problem.status);
  const favText = problem.favorite ? '⭐ Favourite' : 'No';
  const primaryCat = resolvePrimaryCategory(problem);
  const customCats = (problem.customCategories || []).length
    ? problem.customCategories.map((c) => `\`${c}\``).join(', ')
    : '—';
  const tags = (problem.tags || []).length
    ? problem.tags.map((t) => `\`${t}\``).join(', ')
    : '—';

  const lines = [
    `# ${key} — ${title}`,
    '',
    `**Problem Link:** [${problem.url || `https://codeforces.com/contest/${problem.contestId}/problem/${problem.index}`}](${problem.url || `https://codeforces.com/contest/${problem.contestId}/problem/${problem.index}`})`,
    '',
    '## Overview',
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Status | ${statusText} |`,
    `| Favourite | ${favText} |`,
    `| Rating | ${ratingText} |`,
    `| Primary Category | \`${escapeMd(primaryCat)}\` |`,
    `| Custom Categories | ${customCats} |`,
    `| Codeforces Tags | ${tags} |`,
    `| Solved Date | ${problem.solvedDate || '—'} |`,
  ];

  if (sub) {
    const verdictLabel = sub.verdictLabel || formatVerdictLabel(sub.verdict);
    const timeStr = sub.timeConsumedMillis != null ? `${sub.timeConsumedMillis} ms` : '—';
    const memStr =
      sub.memoryConsumedBytes != null
        ? `${Math.round(sub.memoryConsumedBytes / 1024)} KB`
        : '—';
    const subUrl = sub.submissionUrl || (
      sub.id && problem.contestId
        ? `https://codeforces.com/${problem.isGym ? 'gym' : 'contest'}/${problem.contestId}/submission/${sub.id}`
        : ''
    );
    lines.push(
      `| Last Verdict | ${escapeMd(verdictLabel)} |`,
      `| Language | ${escapeMd(sub.language || '—')} |`,
      `| Execution | ${timeStr} / ${memStr} |`,
      `| Submission | ${sub.id ? (subUrl ? `[#${sub.id}](${subUrl})` : `#${sub.id}`) : '—'} |`,
    );
  }

  lines.push('', '## Notes & Approach', '');
  if (problem.notes && problem.notes.trim()) {
    lines.push(problem.notes.trim());
  } else {
    lines.push('_No notes added yet._');
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * Computes aggregate summary stats across all problems.
 * @param {Record<string, object>} problemsMap
 * @returns {object}
 */
export function computeLibraryStats(problemsMap) {
  const list = Object.values(problemsMap || {});
  const daily = computeDailyStats(problemsMap);
  const counts = {
    total: list.length,
    solved: 0,
    attempted: 0,
    review: 0,
    unsolved: 0,
    favorites: 0,
    currentStreak: daily.currentStreak,
    solvedToday: daily.solvedToday,
  };

  for (const p of list) {
    if (!p) continue;
    if (p.status === SOLVE_STATUS.SOLVED) counts.solved += 1;
    else if (p.status === SOLVE_STATUS.ATTEMPTED) counts.attempted += 1;
    else if (p.status === SOLVE_STATUS.REVIEW) counts.review += 1;
    else counts.unsolved += 1;
    if (p.favorite) counts.favorites += 1;
  }
  return counts;
}

/**
 * Generates the root index.json string for the repository.
 * @param {Record<string, object>} problemsMap
 * @returns {string}
 */
export function buildIndexJson(problemsMap) {
  const stats = computeLibraryStats(problemsMap);
  const problems = Object.values(problemsMap || {})
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .map((p) => ({
      key: p.key,
      contestId: p.contestId,
      index: p.index,
      isGym: Boolean(p.isGym),
      title: p.title,
      url: p.url,
      rating: p.rating ?? null,
      status: p.status || SOLVE_STATUS.UNSOLVED,
      favorite: Boolean(p.favorite),
      primaryCategory: resolvePrimaryCategory(p),
      customCategories: p.customCategories || [],
      tags: p.tags || [],
      githubPath: p.githubPath || buildProblemFolderPath(p),
      solvedDate: p.solvedDate || '',
      updatedAt: p.updatedAt || '',
      notes: p.notes || '',
      lastSubmission: p.lastSubmission || null,
    }));

  return JSON.stringify(
    {
      generatedBy: 'CF Vault',
      updatedAt: new Date().toISOString(),
      stats,
      problems,
    },
    null,
    2,
  );
}

function renderProblemTableRows(list, { includeFav = false } = {}) {
  return list.map((p) => {
    const folder = p.githubPath || buildProblemFolderPath(p);
    const problemCell = p.url
      ? `[${p.key} — ${escapeMd(p.title)}](${p.url})`
      : `${p.key} — ${escapeMd(p.title)}`;
    const ratingCell = p.rating ? `${p.rating}` : '—';
    const statusCell = formatStatusBadge(p.status);
    const tagsCell =
      (p.tags || [])
        .filter((t) => !String(t).startsWith('*'))
        .slice(0, 3)
        .map((t) => `\`${escapeMd(t)}\``)
        .join(' ') || '—';
    const isFile = /\.[a-z0-9]+$/i.test(folder);
    const codeCell = p.githubPath
      ? `[${isFile ? 'Code' : 'Folder'}](./${encodeURI(folder)})`
      : '—';
    if (includeFav) {
      const favCell = p.favorite ? '⭐' : '—';
      return `| ${problemCell} | ${ratingCell} | ${statusCell} | ${favCell} | ${tagsCell} | ${codeCell} |`;
    }
    return `| ${problemCell} | ${ratingCell} | ${statusCell} | ${tagsCell} | ${codeCell} |`;
  });
}

/**
 * Generates the root README.md with clean summary stats, favorites, and collapsible category sections.
 * @param {Record<string, object>} problemsMap
 * @param {object} [settings={}]
 * @returns {string}
 */
export function buildRootReadme(problemsMap, settings = {}) {
  const list = Object.values(problemsMap || {}).filter(Boolean);
  const stats = computeLibraryStats(problemsMap);
  const handleLine = settings.cfHandle
    ? `[${settings.cfHandle}](https://codeforces.com/profile/${encodeURIComponent(settings.cfHandle)})`
    : 'Not set';

  const lines = [
    '# Codeforces Questions Library',
    '',
    `> Automated competitive programming archive for **Codeforces** — synced with **CF Vault**.`,
    '',
    `- **Codeforces Profile:** ${handleLine}`,
    `- **Repository Contents:** Solution files in \`solutions/\`, structured metadata in [\`index.json\`](./index.json), and live progress tables below.`,
    '',
    '## 📊 Summary',
    '',
    '| Total | Solved | Attempted | Review | ★ Favourites | Today | Streak |',
    '| :---: | :---: | :---: | :---: | :---: | :---: | :---: |',
    `| ${stats.total} | ${stats.solved} | ${stats.attempted} | ${stats.review} | ${stats.favorites} | ${stats.solvedToday} | ${stats.currentStreak}d |`,
    '',
  ];

  // Difficulty / Rating Breakdown
  const buckets = [
    { label: '800 – 1199', min: 800, max: 1199, total: 0, solved: 0 },
    { label: '1200 – 1599', min: 1200, max: 1599, total: 0, solved: 0 },
    { label: '1600 – 1999', min: 1600, max: 1999, total: 0, solved: 0 },
    { label: '2000+', min: 2000, max: 9999, total: 0, solved: 0 },
    { label: 'Unrated', min: null, max: null, total: 0, solved: 0 },
  ];
  for (const p of list) {
    const r = p.rating;
    const b =
      r == null
        ? buckets[4]
        : buckets.find((x) => x.min !== null && r >= x.min && r <= x.max) || buckets[0];
    b.total += 1;
    if (p.status === SOLVE_STATUS.SOLVED) b.solved += 1;
  }

  lines.push(
    '## 🎯 Difficulty Breakdown',
    '',
    '| Rating Range | Solved | Total |',
    '| --- | :---: | :---: |',
    ...buckets.map((b) => `| ${b.label} | ${b.solved} | ${b.total} |`),
    '',
  );

  // Recent Activity (latest 10 updated problems)
  const recent = [...list]
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, 10);

  if (recent.length > 0) {
    lines.push(
      '## 🕒 Recent Activity',
      '',
      '| Problem | Rating | Status | Category | Language | Code |',
      '| --- | :---: | --- | --- | --- | :---: |',
    );
    for (const p of recent) {
      const problemCell = p.url
        ? `[${p.key} — ${escapeMd(p.title)}](${p.url})`
        : `${p.key} — ${escapeMd(p.title)}`;
      const ratingCell = p.rating ? `${p.rating}` : '—';
      const statusCell = formatStatusBadge(p.status);
      const catCell = `\`${escapeMd(resolvePrimaryCategory(p))}\``;
      const langCell = escapeMd(p.lastSubmission?.language || '—');
      const folder = p.githubPath || buildProblemFolderPath(p);
      const isFile = /\.[a-z0-9]+$/i.test(folder);
      const codeCell = p.githubPath
        ? `[${isFile ? 'Code' : 'Folder'}](./${encodeURI(folder)})`
        : '—';
      lines.push(
        `| ${problemCell} | ${ratingCell} | ${statusCell} | ${catCell} | ${langCell} | ${codeCell} |`,
      );
    }
    lines.push('');
  }

  // Favorites section
  const favorites = list
    .filter((p) => p.favorite)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  lines.push('## ⭐ Favourite Questions', '');
  if (favorites.length === 0) {
    lines.push('_Star any question on Codeforces or in CF Vault to pin it here._', '');
  } else {
    lines.push(
      '| Problem | Rating | Status | Tags | Code |',
      '| --- | :---: | --- | --- | :---: |',
      ...renderProblemTableRows(favorites),
      '',
    );
  }

  // Category-wise grouping
  const byCategory = new Map();
  for (const p of list) {
    const cat = resolvePrimaryCategory(p);
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(p);
  }

  const sortedCategories = [...byCategory.keys()].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );

  lines.push('## 📂 Category-wise Questions', '');
  if (sortedCategories.length === 0) {
    lines.push('_No questions tracked yet._', '');
  } else {
    // Clean overview table first
    lines.push(
      '| Category | Solved | Total |',
      '| --- | :---: | :---: |',
    );
    for (const category of sortedCategories) {
      const items = byCategory.get(category);
      const solvedInCat = items.filter((i) => i.status === SOLVE_STATUS.SOLVED).length;
      lines.push(`| \`${escapeMd(category)}\` | ${solvedInCat} | ${items.length} |`);
    }
    lines.push('');

    // Collapsible per-category tables so README stays compact at any scale
    for (const category of sortedCategories) {
      const items = byCategory.get(category).sort((a, b) => {
        const ra = a.rating ?? 9999;
        const rb = b.rating ?? 9999;
        if (ra !== rb) return ra - rb;
        return String(a.key).localeCompare(String(b.key));
      });
      const solvedInCat = items.filter((i) => i.status === SOLVE_STATUS.SOLVED).length;
      lines.push(
        '<details>',
        `<summary><strong>${escapeMd(category)}</strong> — ${solvedInCat}/${items.length} solved</summary>`,
        '',
        '| Problem | Rating | Status | Fav | Tags | Code |',
        '| --- | :---: | --- | :---: | --- | :---: |',
        ...renderProblemTableRows(items, { includeFav: true }),
        '',
        '</details>',
        '',
      );
    }
  }

  const withNotes = list
    .filter((p) => p.notes && p.notes.trim())
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  if (withNotes.length > 0) {
    lines.push(
      '## 📝 Notes',
      '',
      '<details>',
      `<summary><strong>${withNotes.length} question(s) with notes</strong></summary>`,
      '',
    );
    for (const p of withNotes) {
      lines.push(`- **${p.key} — ${escapeMd(p.title)}**: ${escapeMd(p.notes)}`);
    }
    lines.push('', '</details>', '');
  }

  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
  lines.push(
    '---',
    `<sub>Last synced: ${stamp} UTC · ${Object.values(STATUS_LABELS).join(' · ')}</sub>`,
    '',
  );

  return lines.join('\n');
}

/**
 * Generates favorites/README.md listing all starred favourite questions.
 * @param {Record<string, object>} problemsMap
 * @returns {string}
 */
export function buildFavoritesReadme(problemsMap) {
  const favorites = Object.values(problemsMap || {})
    .filter((p) => p && p.favorite)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  const lines = [
    '# ⭐ Favourite Questions',
    '',
    '> Starred Codeforces problems synced automatically by **CF Vault**.',
    '',
  ];

  if (favorites.length === 0) {
    lines.push(
      '_No favourite questions starred yet. Click ☆ Favourite on any Codeforces problem or in the CF Vault dashboard, then click **Sync GitHub Index**._',
      '',
    );
    return lines.join('\n');
  }

  lines.push(
    '| Problem | Rating | Status | Category | Code |',
    '| --- | :---: | --- | --- | :---: |',
  );

  for (const p of favorites) {
    const problemCell = p.url
      ? `[${p.key} — ${escapeMd(p.title)}](${p.url})`
      : `${p.key} — ${escapeMd(p.title)}`;
    const ratingCell = p.rating ? `${p.rating}` : '—';
    const statusCell = formatStatusBadge(p.status);
    const catCell = `\`${escapeMd(resolvePrimaryCategory(p))}\``;
    const relCode = p.githubPath ? `[Solution](../${encodeURI(p.githubPath)})` : '—';
    lines.push(`| ${problemCell} | ${ratingCell} | ${statusCell} | ${catCell} | ${relCode} |`);
  }

  const withNotes = favorites.filter((p) => p.notes && p.notes.trim());
  if (withNotes.length > 0) {
    lines.push('', '## 📝 Notes', '');
    for (const p of withNotes) {
      lines.push(`- **${p.key} — ${escapeMd(p.title)}**: ${escapeMd(p.notes)}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}
