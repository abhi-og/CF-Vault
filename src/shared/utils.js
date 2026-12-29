export const SOLVE_STATUS = {
  UNSOLVED: 'unsolved',
  ATTEMPTED: 'attempted',
  SOLVED: 'solved',
  REVIEW: 'review',
};

export const STATUS_LABELS = {
  [SOLVE_STATUS.UNSOLVED]: 'Unsolved',
  [SOLVE_STATUS.ATTEMPTED]: 'Attempted',
  [SOLVE_STATUS.SOLVED]: 'Solved',
  [SOLVE_STATUS.REVIEW]: 'Need Review',
};

export const REPO_LAYOUTS = {
  SOLUTIONS_CATEGORY_FILE: 'solutions_category_file',
  SOLUTIONS_FLAT_FILE: 'solutions_flat_file',
  CATEGORY_PROBLEM_FOLDER: 'category_problem_folder',
};

export const DEFAULT_CUSTOM_CATEGORIES = [
  'Daily Practice',
  'Dynamic Programming',
  'Graphs',
  'Trees',
  'Greedy',
  'Binary Search',
  'Math & Number Theory',
  'Data Structures',
  'Strings',
  'Two Pointers',
];

const LANGUAGE_EXTENSIONS = [
  [/c\+\+|gnu c\+\+|clang\+\+|ms c\+\+/i, 'cpp'],
  [/python|pypy/i, 'py'],
  [/java\b/i, 'java'],
  [/javascript|node\.?js/i, 'js'],
  [/typescript/i, 'ts'],
  [/rust/i, 'rs'],
  [/\bgo\b|golang/i, 'go'],
  [/kotlin/i, 'kt'],
  [/c#|mono|dotnet/i, 'cs'],
  [/\bc\d*\b|gnu c\b|gcc\b/i, 'c'],
  [/ruby/i, 'rb'],
  [/haskell/i, 'hs'],
  [/scala/i, 'scala'],
  [/php/i, 'php'],
  [/swift/i, 'swift'],
  [/dart/i, 'dart'],
  [/pascal|delphi/i, 'pas'],
  [/perl/i, 'pl'],
  [/ocaml/i, 'ml'],
  [/\bd\b|dmd/i, 'd'],
];

/**
 * Maps a Codeforces compiler/language name to a file extension.
 * @param {string} language
 * @returns {string}
 */
export function mapLanguageToExtension(language) {
  if (!language || typeof language !== 'string') {
    return 'txt';
  }
  const trimmed = language.trim();
  for (const [pattern, ext] of LANGUAGE_EXTENSIONS) {
    if (pattern.test(trimmed)) {
      return ext;
    }
  }
  return 'txt';
}

/**
 * Converts text into a safe path segment slug.
 * @param {string} input
 * @param {string} [fallback='item']
 * @returns {string}
 */
export function slugify(input, fallback = 'item') {
  if (!input || typeof input !== 'string') {
    return fallback;
  }
  const cleaned = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

/**
 * Normalizes a category or tag into a lowercase folder slug.
 * @param {string} category
 * @returns {string}
 */
export function normalizeCategory(category) {
  if (!category || typeof category !== 'string') {
    return 'uncategorized';
  }
  const slug = slugify(category.toLowerCase(), 'uncategorized').toLowerCase();
  return slug || 'uncategorized';
}

/**
 * Builds canonical problem key (e.g., "1985A", "gym-102951A").
 * @param {string|number} contestId
 * @param {string} index
 * @param {boolean} [isGym=false]
 * @returns {string}
 */
export function getProblemKey(contestId, index, isGym = false) {
  const cleanContest = String(contestId ?? '').trim();
  const cleanIndex = String(index ?? '').trim().toUpperCase();
  if (!cleanContest || !cleanIndex) {
    return '';
  }
  return isGym ? `gym-${cleanContest}${cleanIndex}` : `${cleanContest}${cleanIndex}`;
}

/**
 * Parses a Codeforces URL into structured page metadata.
 * @param {string} urlString
 * @returns {object}
 */
export function parseCodeforcesUrl(urlString) {
  try {
    const url = new URL(urlString);
    const path = url.pathname;

    // /contest/1985/problem/A or /gym/102951/problem/A
    let match = path.match(/^\/(contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/i);
    if (match) {
      const isGym = match[1].toLowerCase() === 'gym';
      const contestId = match[2];
      const index = match[3].toUpperCase();
      return {
        pageType: 'problem',
        isGym,
        contestId,
        index,
        problemKey: getProblemKey(contestId, index, isGym),
      };
    }

    // /problemset/problem/1985/A
    match = path.match(/^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/i);
    if (match) {
      const contestId = match[1];
      const index = match[2].toUpperCase();
      return {
        pageType: 'problem',
        isGym: false,
        contestId,
        index,
        problemKey: getProblemKey(contestId, index, false),
      };
    }

    // /contest/1985/submission/265123456 or /gym/102951/submission/265123456
    match = path.match(/^\/(contest|gym)\/(\d+)\/submission\/(\d+)\/?$/i);
    if (match) {
      return {
        pageType: 'submission',
        isGym: match[1].toLowerCase() === 'gym',
        contestId: match[2],
        submissionId: match[3],
      };
    }

    // /problemset/submission/1985/265123456
    match = path.match(/^\/problemset\/submission\/(\d+)\/(\d+)\/?$/i);
    if (match) {
      return {
        pageType: 'submission',
        isGym: false,
        contestId: match[1],
        submissionId: match[2],
      };
    }

    // /contest/1985/submit or /problemset/submit(/1985/A)
    match = path.match(/^\/(contest|gym)\/(\d+)\/submit\/?$/i);
    if (match) {
      return {
        pageType: 'submit',
        isGym: match[1].toLowerCase() === 'gym',
        contestId: match[2],
      };
    }

    match = path.match(/^\/problemset\/submit(?:\/(\d+)\/([A-Za-z0-9]+))?\/?$/i);
    if (match) {
      const contestId = match[1] || null;
      const index = match[2] ? match[2].toUpperCase() : null;
      return {
        pageType: 'submit',
        isGym: false,
        contestId,
        index,
        problemKey: contestId && index ? getProblemKey(contestId, index, false) : null,
      };
    }

    // /contest/1985/my or /contest/1985/status or /gym/102951/my or /problemset/status or /submissions/<handle>
    match = path.match(/^\/(contest|gym)\/(\d+)\/(my|status)\/?$/i);
    if (match) {
      return {
        pageType: 'status',
        isGym: match[1].toLowerCase() === 'gym',
        contestId: match[2],
        subtype: match[3].toLowerCase(),
      };
    }

    if (/^\/problemset\/status\/?$/i.test(path) || /^\/submissions\/[^/]+\/?$/i.test(path)) {
      const isMy = url.searchParams.get('my') === 'on' || /^\/submissions\//i.test(path);
      return { pageType: 'status', isGym: false, ...(isMy ? { subtype: 'my' } : {}) };
    }

    // /contest/1985 or /problemset(/page/2)
    match = path.match(/^\/(contest|gym)\/(\d+)\/?$/i);
    if (match) {
      return {
        pageType: 'problem_list',
        isGym: match[1].toLowerCase() === 'gym',
        contestId: match[2],
      };
    }

    if (/^\/problemset(?:\/page\/\d+)?\/?$/i.test(path)) {
      return { pageType: 'problem_list', isGym: false };
    }

    return { pageType: 'other' };
  } catch {
    return { pageType: 'other' };
  }
}

/**
 * Determines whether a Codeforces verdict represents Accepted.
 * @param {string} verdict
 * @returns {boolean}
 */
export function isAcceptedVerdict(verdict) {
  if (!verdict || typeof verdict !== 'string') {
    return false;
  }
  const normalized = verdict.trim().toUpperCase();
  return normalized === 'OK' || normalized === 'ACCEPTED';
}

/**
 * Converts a Codeforces API verdict enum into a readable label.
 * @param {string} verdict
 * @returns {string}
 */
export function formatVerdictLabel(verdict) {
  if (!verdict) {
    return 'Unknown';
  }
  const map = {
    OK: 'Accepted',
    WRONG_ANSWER: 'Wrong Answer',
    TIME_LIMIT_EXCEEDED: 'Time Limit Exceeded',
    MEMORY_LIMIT_EXCEEDED: 'Memory Limit Exceeded',
    RUNTIME_ERROR: 'Runtime Error',
    COMPILATION_ERROR: 'Compilation Error',
    CHALLENGED: 'Hacked',
    SKIPPED: 'Skipped',
    TESTING: 'Testing',
    PARTIAL: 'Partial',
    IDLENESS_LIMIT_EXCEEDED: 'Idleness Limit Exceeded',
    PRESENTATION_ERROR: 'Presentation Error',
  };
  const upper = String(verdict).trim().toUpperCase();
  if (map[upper]) {
    return map[upper];
  }
  return verdict;
}

/**
 * Picks the primary category folder for a problem.
 * Priority: explicit primaryCategory -> first customCategory -> first non-meta CF tag -> first CF tag -> "uncategorized".
 * @param {object} problem
 * @returns {string}
 */
export function resolvePrimaryCategory(problem) {
  if (!problem) {
    return 'uncategorized';
  }
  if (problem.primaryCategory && problem.primaryCategory.trim()) {
    return problem.primaryCategory.trim();
  }
  if (Array.isArray(problem.customCategories) && problem.customCategories.length > 0) {
    return problem.customCategories[0];
  }
  if (Array.isArray(problem.tags) && problem.tags.length > 0) {
    const algoTag = problem.tags.find((t) => !String(t).trim().startsWith('*'));
    return algoTag || problem.tags[0];
  }
  return 'uncategorized';
}

/**
 * Builds the repository relative directory path for a problem:
 * <category-slug>/<contestId><index>-<Title-Slug>
 * @param {object} problem
 * @returns {string}
 */
export function buildProblemFolderPath(problem) {
  const categorySlug = normalizeCategory(resolvePrimaryCategory(problem));
  const key = problem.key || getProblemKey(problem.contestId, problem.index, problem.isGym);
  const titleSlug = slugify(problem.title || key, 'problem');
  return `${categorySlug}/${key}-${titleSlug}`;
}

/**
 * Builds the repository relative file path for a problem's solution based on repoLayout.
 * @param {object} problem
 * @param {string} ext
 * @param {string} [layout='solutions_category_file']
 * @returns {{ targetPath: string, isFolderLayout: boolean, folderPath: string }}
 */
export function buildProblemTargetPaths(problem, ext = 'txt', layout = REPO_LAYOUTS.SOLUTIONS_CATEGORY_FILE) {
  const categorySlug = normalizeCategory(resolvePrimaryCategory(problem));
  const key = problem.key || getProblemKey(problem.contestId, problem.index, problem.isGym);
  const titleSlug = slugify(problem.title || key, 'problem');
  const baseName = `${key}-${titleSlug}`;
  const cleanExt = ext || 'txt';

  if (layout === REPO_LAYOUTS.SOLUTIONS_FLAT_FILE) {
    const filePath = `solutions/${baseName}.${cleanExt}`;
    return { targetPath: filePath, isFolderLayout: false, folderPath: 'solutions' };
  }

  if (layout === REPO_LAYOUTS.CATEGORY_PROBLEM_FOLDER) {
    const folderPath = `${categorySlug}/${baseName}`;
    return {
      targetPath: `${folderPath}/solution.${cleanExt}`,
      isFolderLayout: true,
      folderPath,
    };
  }

  // Default clean layout: solutions/<category>/<key>-<Title>.<ext>
  const filePath = `solutions/${categorySlug}/${baseName}.${cleanExt}`;
  return {
    targetPath: filePath,
    isFolderLayout: false,
    folderPath: `solutions/${categorySlug}`,
  };
}

/**
 * Builds canonical Codeforces problem URL.
 * @param {string|number} contestId
 * @param {string} index
 * @param {boolean} [isGym=false]
 * @returns {string}
 */
export function buildProblemUrl(contestId, index, isGym = false) {
  const base = isGym ? 'gym' : 'contest';
  return `https://codeforces.com/${base}/${contestId}/problem/${String(index).toUpperCase()}`;
}

/**
 * Parses a GitHub repository URL or "owner/repo" string.
 * @param {string} input
 * @returns {{ owner: string, repo: string } | null}
 */
export function parseGitHubRepoInput(input) {
  if (!input || typeof input !== 'string') {
    return null;
  }
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match full GitHub URL: https://github.com/owner/repo(.git)/...
  const urlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/.*)?$/i,
  );
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2] };
  }

  // Match shorthand: owner/repo
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2] };
  }

  return null;
}

/**
 * Returns local calendar date as YYYY-MM-DD.
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export function getTodayDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes consecutive daily solve streak ending today or yesterday.
 * @param {Record<string, object>} problems
 * @param {Date} [now=new Date()]
 * @returns {{ currentStreak: number, solvedToday: number }}
 */
export function computeDailyStats(problems, now = new Date()) {
  const today = getTodayDateString(now);
  const solvedDates = new Set();
  let solvedToday = 0;

  for (const item of Object.values(problems || {})) {
    if (item && item.status === SOLVE_STATUS.SOLVED && item.solvedDate) {
      solvedDates.add(item.solvedDate);
      if (item.solvedDate === today) {
        solvedToday += 1;
      }
    }
  }

  let currentStreak = 0;
  const cursor = new Date(now);
  if (!solvedDates.has(today)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (solvedDates.has(getTodayDateString(cursor))) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { currentStreak, solvedToday };
}
