import {
  DEFAULT_CUSTOM_CATEGORIES,
  REPO_LAYOUTS,
  SOLVE_STATUS,
  getTodayDateString,
} from './utils.js';

export const DEFAULT_SETTINGS = {
  githubToken: '',
  githubOwner: '',
  githubRepo: '',
  githubBranch: 'main',
  repoLayout: REPO_LAYOUTS.SOLUTIONS_CATEGORY_FILE,
  savedRepos: [],
  cfHandle: '',
  autoPushEnabled: true,
  autoPushOnlyAC: true,
  autoSyncIndexOnPush: true,
  customCategories: [...DEFAULT_CUSTOM_CATEGORIES],
};

const STORAGE_KEYS = {
  SETTINGS: 'cfv_settings',
  PROBLEMS: 'cfv_problems',
  PUSHED_SUBMISSIONS: 'cfv_pushed_submissions',
  PUSH_HISTORY: 'cfv_push_history',
  SUBMISSION_CACHE: 'cfv_submission_cache',
};

function getArea() {
  return chrome.storage.local;
}

export async function getSettings() {
  const data = await getArea().get(STORAGE_KEYS.SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...(data[STORAGE_KEYS.SETTINGS] || {}),
    customCategories: Array.isArray(data[STORAGE_KEYS.SETTINGS]?.customCategories)
      ? data[STORAGE_KEYS.SETTINGS].customCategories
      : [...DEFAULT_CUSTOM_CATEGORIES],
  };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await getArea().set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export async function addCustomCategory(categoryName) {
  const clean = String(categoryName || '').trim();
  if (!clean) return (await getSettings()).customCategories;
  const settings = await getSettings();
  const exists = settings.customCategories.some(
    (c) => c.toLowerCase() === clean.toLowerCase(),
  );
  if (!exists) {
    settings.customCategories = [...settings.customCategories, clean];
    await saveSettings({ customCategories: settings.customCategories });
  }
  return settings.customCategories;
}

export async function getProblems() {
  const data = await getArea().get(STORAGE_KEYS.PROBLEMS);
  return data[STORAGE_KEYS.PROBLEMS] || {};
}

export async function getProblem(key) {
  if (!key) return null;
  const problems = await getProblems();
  return problems[key] || null;
}

export async function upsertProblem(key, patch) {
  if (!key) throw new Error('Problem key is required');
  const problems = await getProblems();
  const existing = problems[key] || {
    key,
    contestId: patch.contestId || '',
    index: patch.index || '',
    isGym: Boolean(patch.isGym),
    title: patch.title || key,
    url: patch.url || '',
    rating: patch.rating ?? null,
    tags: [],
    customCategories: [],
    primaryCategory: '',
    status: SOLVE_STATUS.UNSOLVED,
    favorite: false,
    notes: '',
    lastSubmission: null,
    githubPath: '',
    githubUrl: '',
    pushedAt: '',
    solvedDate: '',
    createdAt: new Date().toISOString(),
  };

  const mergedStatus = patch.status ?? existing.status ?? SOLVE_STATUS.UNSOLVED;
  let solvedDate = patch.solvedDate ?? existing.solvedDate ?? '';
  if (mergedStatus === SOLVE_STATUS.SOLVED && !solvedDate) {
    solvedDate = getTodayDateString();
  }

  const merged = {
    ...existing,
    ...patch,
    key,
    tags: Array.isArray(patch.tags) ? patch.tags : existing.tags,
    customCategories: Array.isArray(patch.customCategories)
      ? patch.customCategories
      : existing.customCategories,
    status: mergedStatus,
    solvedDate,
    updatedAt: new Date().toISOString(),
  };

  problems[key] = merged;
  await getArea().set({ [STORAGE_KEYS.PROBLEMS]: problems });
  return merged;
}

export async function deleteProblem(key) {
  const problems = await getProblems();
  if (problems[key]) {
    delete problems[key];
    await getArea().set({ [STORAGE_KEYS.PROBLEMS]: problems });
  }
  return problems;
}

export async function getPushedSubmissions() {
  const data = await getArea().get(STORAGE_KEYS.PUSHED_SUBMISSIONS);
  return data[STORAGE_KEYS.PUSHED_SUBMISSIONS] || {};
}

export async function markSubmissionPushed(submissionId, info) {
  if (!submissionId) return;
  const pushed = await getPushedSubmissions();
  pushed[String(submissionId)] = {
    ...info,
    pushedAt: new Date().toISOString(),
  };
  await getArea().set({ [STORAGE_KEYS.PUSHED_SUBMISSIONS]: pushed });
}

export async function getPushHistory() {
  const data = await getArea().get(STORAGE_KEYS.PUSH_HISTORY);
  return Array.isArray(data[STORAGE_KEYS.PUSH_HISTORY])
    ? data[STORAGE_KEYS.PUSH_HISTORY]
    : [];
}

export async function appendPushHistory(entry) {
  const history = await getPushHistory();
  const next = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    },
    ...history,
  ].slice(0, 60);
  await getArea().set({ [STORAGE_KEYS.PUSH_HISTORY]: next });
  return next;
}

export async function cacheSubmittedSource(problemKey, payload) {
  if (!problemKey || !payload?.sourceCode) return;
  const data = await getArea().get(STORAGE_KEYS.SUBMISSION_CACHE);
  const cache = data[STORAGE_KEYS.SUBMISSION_CACHE] || {};
  cache[problemKey] = {
    sourceCode: payload.sourceCode,
    language: payload.language || '',
    cachedAt: Date.now(),
  };
  // Keep cache bounded to recent 30 entries
  const entries = Object.entries(cache)
    .sort((a, b) => (b[1]?.cachedAt || 0) - (a[1]?.cachedAt || 0))
    .slice(0, 30);
  await getArea().set({
    [STORAGE_KEYS.SUBMISSION_CACHE]: Object.fromEntries(entries),
  });
}

export async function getCachedSubmittedSource(problemKey, maxAgeMs = 15 * 60 * 1000) {
  if (!problemKey) return null;
  const data = await getArea().get(STORAGE_KEYS.SUBMISSION_CACHE);
  const entry = (data[STORAGE_KEYS.SUBMISSION_CACHE] || {})[problemKey];
  if (!entry) return null;
  if (Date.now() - (entry.cachedAt || 0) > maxAgeMs) return null;
  return entry;
}

export async function exportLibrarySnapshot() {
  const [settings, problems, pushHistory] = await Promise.all([
    getSettings(),
    getProblems(),
    getPushHistory(),
  ]);
  const safeSettings = { ...settings, githubToken: '' };
  return {
    exportedAt: new Date().toISOString(),
    version: 1,
    settings: safeSettings,
    problems,
    pushHistory,
  };
}

export async function importLibrarySnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('Invalid backup JSON');
  }
  const currentProblems = await getProblems();
  const incomingProblems =
    snapshot.problems && typeof snapshot.problems === 'object' ? snapshot.problems : {};
  const mergedProblems = { ...currentProblems, ...incomingProblems };
  await getArea().set({ [STORAGE_KEYS.PROBLEMS]: mergedProblems });

  if (Array.isArray(snapshot.settings?.customCategories)) {
    const settings = await getSettings();
    const set = new Set([
      ...settings.customCategories,
      ...snapshot.settings.customCategories,
    ]);
    await saveSettings({ customCategories: [...set] });
  }
  return mergedProblems;
}
