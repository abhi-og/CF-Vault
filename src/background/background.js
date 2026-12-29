import {
  createGitHubRepo,
  listUserRepos,
  pushProblemToGitHub,
  syncLibraryIndexToGitHub,
  testAndPrepareRepo,
  verifyGitHubToken,
} from '../shared/github.js';
import {
  addCustomCategory,
  appendPushHistory,
  cacheSubmittedSource,
  deleteProblem,
  exportLibrarySnapshot,
  getCachedSubmittedSource,
  getProblem,
  getProblems,
  getPushHistory,
  getPushedSubmissions,
  getSettings,
  importLibrarySnapshot,
  markSubmissionPushed,
  saveSettings,
  upsertProblem,
} from '../shared/storage.js';
import {
  SOLVE_STATUS,
  buildProblemFolderPath,
  buildProblemUrl,
  formatVerdictLabel,
  getProblemKey,
  getTodayDateString,
  isAcceptedVerdict,
  resolvePrimaryCategory,
} from '../shared/utils.js';

let pushQueue = Promise.resolve();

function enqueuePush(task) {
  const run = pushQueue.then(task, task);
  pushQueue = run.catch(() => {});
  return run;
}

function getGitHubConfig(settings) {
  if (!settings.githubToken || !settings.githubOwner || !settings.githubRepo) {
    throw new Error(
      'GitHub is not configured yet. Open CF Vault Settings to add your PAT and repository.',
    );
  }
  return {
    token: settings.githubToken,
    owner: settings.githubOwner,
    repo: settings.githubRepo,
    branch: settings.githubBranch || 'main',
  };
}

async function handlePushSubmission({ problemMeta, submission, forcePush = false }) {
  return enqueuePush(async () => {
    const settings = await getSettings();
    const config = getGitHubConfig(settings);
    const key =
      problemMeta?.key ||
      getProblemKey(problemMeta?.contestId, problemMeta?.index, problemMeta?.isGym);

    if (!key) {
      throw new Error('Could not determine problem ID for push.');
    }

    const pushedMap = await getPushedSubmissions();
    if (!forcePush && submission?.id && pushedMap[String(submission.id)]) {
      return {
        ok: true,
        alreadyPushed: true,
        ...pushedMap[String(submission.id)],
      };
    }

    const existing = await getProblem(key);
    const verdict = submission?.verdict || '';
    const accepted = isAcceptedVerdict(verdict);

    let nextStatus = existing?.status || SOLVE_STATUS.UNSOLVED;
    let solvedDate = existing?.solvedDate || '';
    if (accepted) {
      nextStatus = SOLVE_STATUS.SOLVED;
      solvedDate = solvedDate || getTodayDateString();
    } else if (nextStatus === SOLVE_STATUS.UNSOLVED && submission) {
      nextStatus = SOLVE_STATUS.ATTEMPTED;
    }

    const mergedTags =
      Array.isArray(problemMeta?.tags) && problemMeta.tags.length > 0
        ? problemMeta.tags
        : existing?.tags || [];

    const submissionSummary = submission
      ? {
          id: submission.id ? String(submission.id) : '',
          verdict: submission.verdict || '',
          verdictLabel: submission.verdictLabel || formatVerdictLabel(submission.verdict),
          language: submission.language || '',
          timeConsumedMillis: submission.timeConsumedMillis ?? null,
          memoryConsumedBytes: submission.memoryConsumedBytes ?? null,
          submissionUrl: submission.submissionUrl || '',
          submittedAt: submission.submittedAt || new Date().toISOString(),
        }
      : existing?.lastSubmission || null;

    const updatedProblem = await upsertProblem(key, {
      contestId: String(problemMeta?.contestId || existing?.contestId || ''),
      index: String(problemMeta?.index || existing?.index || '').toUpperCase(),
      isGym: Boolean(problemMeta?.isGym ?? existing?.isGym),
      title: problemMeta?.title || existing?.title || key,
      url:
        problemMeta?.url ||
        existing?.url ||
        buildProblemUrl(
          problemMeta?.contestId || existing?.contestId,
          problemMeta?.index || existing?.index,
          Boolean(problemMeta?.isGym ?? existing?.isGym),
        ),
      rating: problemMeta?.rating ?? existing?.rating ?? null,
      tags: mergedTags,
      customCategories: existing?.customCategories || problemMeta?.customCategories || [],
      primaryCategory:
        existing?.primaryCategory ||
        problemMeta?.primaryCategory ||
        resolvePrimaryCategory({
          customCategories: existing?.customCategories || [],
          tags: mergedTags,
        }),
      status: nextStatus,
      solvedDate,
      lastSubmission: submissionSummary,
    });

    const allProblems = await getProblems();
    const result = await pushProblemToGitHub(
      config,
      updatedProblem,
      submission,
      allProblems,
      {
        syncIndex: settings.autoSyncIndexOnPush !== false,
        settings,
      },
    );

    const saved = await upsertProblem(key, {
      githubPath: result.folderPath,
      githubUrl: result.githubUrl,
      pushedAt: new Date().toISOString(),
    });

    if (submission?.id) {
      await markSubmissionPushed(submission.id, {
        problemKey: key,
        verdict: submissionSummary?.verdictLabel || '',
        githubUrl: result.githubUrl,
        commitUrl: result.commitUrl,
      });
    }

    await appendPushHistory({
      ok: true,
      problemKey: key,
      title: saved.title,
      submissionId: submission?.id ? String(submission.id) : '',
      verdict: submissionSummary?.verdictLabel || 'Metadata',
      githubUrl: result.githubUrl,
      commitUrl: result.commitUrl,
    });

    return {
      ok: true,
      alreadyPushed: false,
      problem: saved,
      ...result,
    };
  });
}

async function handleSyncIndexToGitHub() {
  return enqueuePush(async () => {
    const settings = await getSettings();
    const config = getGitHubConfig(settings);
    const problems = await getProblems();
    const result = await syncLibraryIndexToGitHub(config, problems, settings);
    await appendPushHistory({
      ok: true,
      problemKey: 'INDEX',
      title: 'Library README & index.json',
      verdict: 'Index Sync',
      commitUrl: result.readmeCommitUrl || result.indexCommitUrl,
    });
    return { ok: true, ...result };
  });
}

async function handleSyncCfHistory({ handle, count = 200 }) {
  const settings = await getSettings();
  const targetHandle = String(handle || settings.cfHandle || '').trim();
  if (!targetHandle) {
    throw new Error('Codeforces handle is required to sync submissions.');
  }

  const res = await fetch(
    `https://codeforces.com/api/user.status?handle=${encodeURIComponent(targetHandle)}&from=1&count=${Math.min(500, Math.max(10, Number(count) || 200))}`,
  );
  if (!res.ok) {
    throw new Error(`Codeforces API error (${res.status})`);
  }
  const data = await res.json();
  if (data.status !== 'OK' || !Array.isArray(data.result)) {
    throw new Error(data.comment || 'Failed to fetch Codeforces user status.');
  }

  // Group submissions by problem key, newest first
  const grouped = new Map();
  for (const sub of data.result) {
    const p = sub.problem;
    if (!p || !p.contestId || !p.index) continue;
    const isGym = Number(p.contestId) >= 100000;
    const key = getProblemKey(p.contestId, p.index, isGym);
    if (!grouped.has(key)) {
      grouped.set(key, {
        problem: p,
        isGym,
        latest: sub,
        accepted: null,
      });
    }
    const entry = grouped.get(key);
    if (sub.verdict === 'OK' && !entry.accepted) {
      entry.accepted = sub;
    }
  }

  let imported = 0;
  let updated = 0;
  for (const [key, entry] of grouped.entries()) {
    const existing = await getProblem(key);
    const chosen = entry.accepted || entry.latest;
    const hasAC = Boolean(entry.accepted);
    const subDate = chosen?.creationTimeSeconds
      ? getTodayDateString(new Date(chosen.creationTimeSeconds * 1000))
      : '';

    let nextStatus = existing?.status || SOLVE_STATUS.UNSOLVED;
    if (hasAC && nextStatus !== SOLVE_STATUS.REVIEW) {
      nextStatus = SOLVE_STATUS.SOLVED;
    } else if (!hasAC && nextStatus === SOLVE_STATUS.UNSOLVED) {
      nextStatus = SOLVE_STATUS.ATTEMPTED;
    }

    const tags = Array.isArray(entry.problem.tags) ? entry.problem.tags : [];
    const customCategories = existing?.customCategories || [];
    const primaryCategory =
      existing?.primaryCategory ||
      resolvePrimaryCategory({ customCategories, tags });

    await upsertProblem(key, {
      contestId: String(entry.problem.contestId),
      index: String(entry.problem.index).toUpperCase(),
      isGym: entry.isGym,
      title: existing?.title && existing.title !== key ? existing.title : entry.problem.name || key,
      url: existing?.url || buildProblemUrl(entry.problem.contestId, entry.problem.index, entry.isGym),
      rating: entry.problem.rating ?? existing?.rating ?? null,
      tags: tags.length ? tags : existing?.tags || [],
      customCategories,
      primaryCategory,
      status: nextStatus,
      solvedDate:
        nextStatus === SOLVE_STATUS.SOLVED
          ? existing?.solvedDate || subDate || getTodayDateString()
          : existing?.solvedDate || '',
      lastSubmission: existing?.lastSubmission || {
        id: String(chosen.id),
        verdict: chosen.verdict || '',
        verdictLabel: formatVerdictLabel(chosen.verdict),
        language: chosen.programmingLanguage || '',
        timeConsumedMillis: chosen.timeConsumedMillis ?? null,
        memoryConsumedBytes: chosen.memoryConsumedBytes ?? null,
        submissionUrl: `https://codeforces.com/${entry.isGym ? 'gym' : 'contest'}/${entry.problem.contestId}/submission/${chosen.id}`,
        submittedAt: chosen.creationTimeSeconds
          ? new Date(chosen.creationTimeSeconds * 1000).toISOString()
          : new Date().toISOString(),
      },
      githubPath: existing?.githubPath || buildProblemFolderPath({
        key,
        contestId: entry.problem.contestId,
        index: entry.problem.index,
        isGym: entry.isGym,
        title: entry.problem.name || key,
        customCategories,
        primaryCategory,
        tags,
      }),
    });
    if (existing) updated += 1;
    else imported += 1;
  }

  return { ok: true, imported, updated, totalProcessed: grouped.size };
}

async function handleSaveProblemMeta({ key, patch }) {
  if (Array.isArray(patch?.customCategories)) {
    for (const cat of patch.customCategories) {
      await addCustomCategory(cat);
    }
  }
  if (patch?.primaryCategory) {
    // Only add to customCategories if user explicitly created it via ADD_CUSTOM_CATEGORY
  }
  const saved = await upsertProblem(key, patch);
  return { ok: true, problem: saved };
}

async function openDashboardTab(query = '') {
  const baseUrl = chrome.runtime.getURL('src/dashboard/dashboard.html');
  const targetUrl = query ? `${baseUrl}?${query}` : baseUrl;
  const tabs = await chrome.tabs.query({ url: `${baseUrl}*` });
  if (tabs.length > 0 && tabs[0].id) {
    await chrome.tabs.update(tabs[0].id, { active: true, url: targetUrl });
    if (tabs[0].windowId) {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: targetUrl });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case 'GET_STATE': {
        const [settings, problems, pushedSubmissions, pushHistory] = await Promise.all([
          getSettings(),
          getProblems(),
          getPushedSubmissions(),
          getPushHistory(),
        ]);
        return { ok: true, settings, problems, pushedSubmissions, pushHistory };
      }

      case 'SAVE_SETTINGS': {
        const settings = await saveSettings(message.payload || {});
        return { ok: true, settings };
      }

      case 'VERIFY_GITHUB_TOKEN': {
        const token = message.payload?.token;
        const user = await verifyGitHubToken(token);
        const repos = await listUserRepos(token);
        return { ok: true, user, repos };
      }

      case 'CREATE_GITHUB_REPO': {
        const repo = await createGitHubRepo(
          message.payload?.token,
          message.payload || {},
        );
        return { ok: true, repo };
      }

      case 'TEST_AND_CONNECT_REPO': {
        const currentSettings = await getSettings();
        const problems = await getProblems();
        const payload = message.payload || {};
        const result = await testAndPrepareRepo(
          {
            token: payload.token || currentSettings.githubToken,
            owner: payload.owner || currentSettings.githubOwner,
            repo: payload.repo || currentSettings.githubRepo,
            branch: payload.branch || currentSettings.githubBranch || 'main',
          },
          problems,
          currentSettings,
        );
        const fullName = `${result.owner}/${result.repo}`;
        const existingSaved = Array.isArray(currentSettings.savedRepos)
          ? currentSettings.savedRepos
          : [];
        const updatedSaved = [
          {
            fullName,
            owner: result.owner,
            repo: result.repo,
            branch: result.branch,
            isPrivate: result.isPrivate,
            htmlUrl: result.htmlUrl,
          },
          ...existingSaved.filter((r) => r.fullName !== fullName),
        ].slice(0, 10);

        const nextSettings = await saveSettings({
          githubToken: payload.token || currentSettings.githubToken,
          githubOwner: result.owner,
          githubRepo: result.repo,
          githubBranch: result.branch,
          savedRepos: updatedSaved,
        });

        return { ok: true, result, settings: nextSettings };
      }

      case 'GET_PROBLEM': {
        const problem = await getProblem(message.payload?.key);
        const settings = await getSettings();
        return { ok: true, problem, settings };
      }

      case 'SAVE_PROBLEM_META': {
        return handleSaveProblemMeta(message.payload || {});
      }

      case 'DELETE_PROBLEM': {
        const problems = await deleteProblem(message.payload?.key);
        return { ok: true, problems };
      }

      case 'ADD_CUSTOM_CATEGORY': {
        const categories = await addCustomCategory(message.payload?.category);
        return { ok: true, categories };
      }

      case 'CACHE_SUBMITTED_SOURCE': {
        await cacheSubmittedSource(message.payload?.problemKey, message.payload);
        return { ok: true };
      }

      case 'GET_CACHED_SUBMITTED_SOURCE': {
        const cached = await getCachedSubmittedSource(message.payload?.problemKey);
        return { ok: true, cached };
      }

      case 'PUSH_SUBMISSION': {
        try {
          return await handlePushSubmission(message.payload || {});
        } catch (err) {
          await appendPushHistory({
            ok: false,
            problemKey: message.payload?.problemMeta?.key || 'UNKNOWN',
            title: message.payload?.problemMeta?.title || '',
            submissionId: message.payload?.submission?.id || '',
            verdict: 'Failed',
            error: err.message || 'Push failed',
          });
          throw err;
        }
      }

      case 'SYNC_INDEX_TO_GITHUB': {
        return handleSyncIndexToGitHub();
      }

      case 'SYNC_CF_HISTORY': {
        return handleSyncCfHistory(message.payload || {});
      }

      case 'FETCH_LATEST_CF_SUBMISSION': {
        const { handle, contestId, index } = message.payload || {};
        const targetHandle = String(handle || (await getSettings()).cfHandle || '').trim();
        if (!targetHandle) {
          throw new Error('Codeforces handle is not set.');
        }
        const res = await fetch(
          `https://codeforces.com/api/user.status?handle=${encodeURIComponent(targetHandle)}&from=1&count=50`,
        );
        const data = await res.json();
        if (data.status !== 'OK') {
          throw new Error(data.comment || 'Codeforces API request failed.');
        }
        const matches = (data.result || []).filter(
          (s) =>
            String(s.problem?.contestId) === String(contestId) &&
            String(s.problem?.index).toUpperCase() === String(index).toUpperCase(),
        );
        const best = matches.find((s) => s.verdict === 'OK') || matches[0] || null;
        return { ok: true, submission: best };
      }

      case 'EXPORT_LIBRARY': {
        const snapshot = await exportLibrarySnapshot();
        return { ok: true, snapshot };
      }

      case 'IMPORT_LIBRARY': {
        const problems = await importLibrarySnapshot(message.payload?.snapshot);
        return { ok: true, problems };
      }

      case 'OPEN_DASHBOARD': {
        await openDashboardTab(message.payload?.query || '');
        return { ok: true };
      }

      default:
        return { ok: false, error: `Unknown message type: ${message?.type}` };
    }
  })()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true;
});
