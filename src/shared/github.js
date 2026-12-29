import {
  buildFavoritesReadme,
  buildIndexJson,
  buildProblemReadme,
  buildRootReadme,
} from './readme.js';
import {
  REPO_LAYOUTS,
  buildProblemTargetPaths,
  mapLanguageToExtension,
  slugify,
} from './utils.js';

const GITHUB_API_BASE = 'https://api.github.com';

/**
 * UTF-8 safe base64 encoding suitable for large source files.
 * @param {string} text
 * @returns {string}
 */
export function encodeBase64Utf8(text) {
  const bytes = new TextEncoder().encode(String(text ?? ''));
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * UTF-8 safe base64 decoding.
 * @param {string} base64
 * @returns {string}
 */
export function decodeBase64Utf8(base64) {
  const cleaned = String(base64 || '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeGitHubPath(filePath) {
  return filePath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function githubRequest(token, endpoint, options = {}) {
  if (!token) {
    throw new Error('GitHub Personal Access Token is not configured.');
  }
  const url = endpoint.startsWith('http') ? endpoint : `${GITHUB_API_BASE}${endpoint}`;
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

  if (response.status === 204) {
    return null;
  }

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text };
    }
  }

  if (!response.ok) {
    let message = payload?.message || `GitHub API error (${response.status})`;
    if (response.status === 403 && /resource not accessible by personal access token/i.test(message)) {
      message =
        'GitHub rejected the write (403). Your fine-grained PAT lacks "Contents: Read and write" access to this repository — update its permissions or switch to a Classic PAT with "repo" scope.';
    }
    const err = new Error(message);
    err.status = response.status;
    err.payload = payload;
    err.oauthScopes = response.headers?.get?.('x-oauth-scopes') || '';
    throw err;
  }

  return payload;
}

export async function verifyGitHubToken(token) {
  const response = await fetch(`${GITHUB_API_BASE}/user`, {
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  const user = await response.json();
  if (!response.ok) {
    throw new Error(user?.message || `GitHub API error (${response.status})`);
  }
  const scopesHeader = response.headers?.get?.('x-oauth-scopes') ?? null;
  const scopes = scopesHeader
    ? scopesHeader.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  return {
    login: user.login,
    name: user.name || user.login,
    avatarUrl: user.avatar_url,
    scopes,
  };
}

export async function listUserRepos(token) {
  const repos = await githubRequest(
    token,
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator',
  );
  return (repos || []).map((r) => ({
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner?.login || '',
    defaultBranch: r.default_branch || 'main',
    private: Boolean(r.private),
    htmlUrl: r.html_url,
  }));
}

export async function createGitHubRepo(token, { name, isPrivate = true, description = '' }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Repository name is required.');
  }
  const repo = await githubRequest(token, '/user/repos', {
    method: 'POST',
    body: JSON.stringify({
      name: cleanName,
      private: Boolean(isPrivate),
      auto_init: true,
      description:
        description || 'Codeforces solutions, statuses, favourites, and category-wise notes synced via CF Vault.',
    }),
  });
  return {
    name: repo.name,
    fullName: repo.full_name,
    owner: repo.owner?.login || '',
    defaultBranch: repo.default_branch || 'main',
    private: Boolean(repo.private),
    htmlUrl: repo.html_url,
  };
}

export async function getRepoFileInfo(config, filePath) {
  const { token, owner, repo, branch = 'main' } = config;
  const encoded = encodeGitHubPath(filePath);
  try {
    const data = await githubRequest(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}?ref=${encodeURIComponent(branch)}`,
    );
    return {
      sha: data.sha,
      content: data.content ? decodeBase64Utf8(data.content) : null,
      htmlUrl: data.html_url,
    };
  } catch (err) {
    if (err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function listRepoDir(config, dirPath) {
  const { token, owner, repo, branch = 'main' } = config;
  const encoded = encodeGitHubPath(dirPath);
  try {
    const data = await githubRequest(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}?ref=${encodeURIComponent(branch)}`,
    );
    return Array.isArray(data) ? data : [];
  } catch (err) {
    if (err.status === 404) {
      return [];
    }
    throw err;
  }
}

export async function deleteRepoFile(config, filePath, commitMessage, sha) {
  const { token, owner, repo, branch = 'main' } = config;
  const encoded = encodeGitHubPath(filePath);
  return githubRequest(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}`,
    {
      method: 'DELETE',
      body: JSON.stringify({
        message: commitMessage,
        sha,
        ...(branch ? { branch } : {}),
      }),
    },
  );
}

export async function upsertRepoFile(config, filePath, content, commitMessage) {
  const { token, owner, repo, branch = 'main' } = config;
  if (!owner || !repo) {
    throw new Error('GitHub repository owner and name must be configured.');
  }
  const encoded = encodeGitHubPath(filePath);
  const endpoint = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await getRepoFileInfo(config, filePath);
    if (existing && existing.content === content) {
      return {
        skipped: true,
        path: filePath,
        htmlUrl: existing.htmlUrl,
        commitUrl: null,
      };
    }

    const body = {
      message: commitMessage,
      content: encodeBase64Utf8(content),
      ...(existing?.sha ? { sha: existing.sha } : {}),
      ...(branch ? { branch } : {}),
    };

    try {
      const result = await githubRequest(token, endpoint, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      return {
        skipped: false,
        path: filePath,
        htmlUrl: result.content?.html_url || '',
        commitUrl: result.commit?.html_url || '',
      };
    } catch (err) {
      if (err.status === 409 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      // If repo is brand new / empty (0 commits), GitHub rejects `branch` with 404;
      // retrying without `branch` initializes the default branch on first commit.
      if (err.status === 404 && !existing && attempt === 0) {
        try {
          const repoMeta = await githubRequest(
            token,
            `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
          );
          if (repoMeta.permissions && repoMeta.permissions.push === false) {
            throw new Error(
              `Read-only token for ${owner}/${repo}. Regenerate your Classic PAT with the "repo" scope checked (or grant Contents: Read & write on a fine-grained PAT).`,
            );
          }
          let isEmptyRepo = repoMeta.size === 0;
          if (!isEmptyRepo) {
            try {
              await githubRequest(
                token,
                `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`,
              );
            } catch (refErr) {
              if (refErr.status === 409) {
                isEmptyRepo = true;
              } else if (refErr.status === 404 && repoMeta.default_branch && repoMeta.default_branch !== branch) {
                throw new Error(
                  `Branch "${branch}" was not found in ${owner}/${repo} (default branch is "${repoMeta.default_branch}"). Update Branch in CF Vault Settings.`,
                );
              }
            }
          }
          if (isEmptyRepo) {
            const initResult = await githubRequest(token, endpoint, {
              method: 'PUT',
              body: JSON.stringify({
                message: commitMessage,
                content: encodeBase64Utf8(content),
              }),
            });
            return {
              skipped: false,
              path: filePath,
              htmlUrl: initResult.content?.html_url || '',
              commitUrl: initResult.commit?.html_url || '',
            };
          }
        } catch (innerErr) {
          if (innerErr !== err) throw innerErr;
        }
      }
      throw err;
    }
  }
  throw new Error(`Failed to update ${filePath} after conflict retry.`);
}

export async function pushProblemToGitHub(config, problem, submission, allProblems, options = {}) {
  const layout =
    options.settings?.repoLayout ||
    config.repoLayout ||
    REPO_LAYOUTS.SOLUTIONS_CATEGORY_FILE;
  const ext = submission?.language ? mapLanguageToExtension(submission.language) : 'txt';
  const { targetPath, isFolderLayout, folderPath } = buildProblemTargetPaths(
    problem,
    ext,
    layout,
  );

  const hasSource = Boolean(submission && submission.sourceCode && submission.sourceCode.trim());
  const githubPath = isFolderLayout ? folderPath : (hasSource ? targetPath : '');
  const githubUrl = githubPath
    ? `https://github.com/${config.owner}/${config.repo}/${isFolderLayout ? 'tree' : 'blob'}/${encodeURIComponent(config.branch || 'main')}/${encodeGitHubPath(githubPath)}`
    : problem.githubUrl || '';

  const enrichedProblem = {
    ...problem,
    githubPath,
    githubUrl,
  };
  const nextAllProblems = {
    ...allProblems,
    [enrichedProblem.key]: enrichedProblem,
  };

  let solutionResult = null;
  if (hasSource) {
    const verdictTag = submission.verdictLabel || submission.verdict || 'Submission';
    const commitMsg = `Add ${enrichedProblem.key} (${enrichedProblem.title}) [${verdictTag}]`;
    solutionResult = await upsertRepoFile(
      config,
      targetPath,
      submission.sourceCode,
      commitMsg,
    );
  }

  let readmeResult = null;
  if (isFolderLayout) {
    const problemReadme = buildProblemReadme(enrichedProblem, submission);
    readmeResult = await upsertRepoFile(
      config,
      `${folderPath}/README.md`,
      problemReadme,
      `Update ${enrichedProblem.key} notes and metadata`,
    );
  }

  let indexResult = null;
  let rootReadmeResult = null;
  if (options.syncIndex !== false) {
    const indexJson = buildIndexJson(nextAllProblems);
    indexResult = await upsertRepoFile(
      config,
      'index.json',
      indexJson,
      `Update library index (${enrichedProblem.key})`,
    );

    const rootReadme = buildRootReadme(nextAllProblems, options.settings || {});
    rootReadmeResult = await upsertRepoFile(
      config,
      'README.md',
      rootReadme,
      `Update Codeforces library README (${enrichedProblem.key})`,
    );

    await syncFavoritesFolder(config, nextAllProblems, {
      justPushedKey: enrichedProblem.key,
      justPushedCode: hasSource ? submission.sourceCode : null,
      justPushedExt: ext,
    });
  } else if (enrichedProblem.favorite && hasSource) {
    const favName = `${enrichedProblem.key}-${slugify(enrichedProblem.title || enrichedProblem.key, 'problem')}.${ext}`;
    await upsertRepoFile(
      config,
      `favorites/${favName}`,
      submission.sourceCode,
      `Add ${enrichedProblem.key} to favorites`,
    );
    await upsertRepoFile(
      config,
      'favorites/README.md',
      buildFavoritesReadme(nextAllProblems),
      `Update favorites/README.md (${enrichedProblem.key})`,
    );
  }

  return {
    folderPath: githubPath || folderPath,
    githubUrl: enrichedProblem.githubUrl,
    solutionPath: solutionResult?.path || null,
    commitUrl:
      solutionResult?.commitUrl ||
      readmeResult?.commitUrl ||
      rootReadmeResult?.commitUrl ||
      indexResult?.commitUrl ||
      '',
  };
}

export async function syncFavoritesFolder(config, allProblems, hint = {}) {
  const favoritesReadme = buildFavoritesReadme(allProblems);
  await upsertRepoFile(
    config,
    'favorites/README.md',
    favoritesReadme,
    'Sync favorites/README.md',
  );

  const favProblems = Object.values(allProblems || {}).filter((p) => p && p.favorite);
  const expectedFiles = new Set(['favorites/README.md']);

  for (const p of favProblems) {
    const baseName = `${p.key}-${slugify(p.title || p.key, 'problem')}`;
    if (hint.justPushedKey === p.key && hint.justPushedCode) {
      const ext = hint.justPushedExt || 'txt';
      const favPath = `favorites/${baseName}.${ext}`;
      expectedFiles.add(favPath);
      await upsertRepoFile(
        config,
        favPath,
        hint.justPushedCode,
        `Sync favourite ${p.key}`,
      );
      continue;
    }

    // If already pushed to GitHub in solutions/ or folder, mirror the solution file into favorites/
    const srcPath =
      p.githubPath && /\.[a-z0-9]+$/i.test(p.githubPath)
        ? p.githubPath
        : p.githubPath && p.lastSubmission?.language
          ? `${p.githubPath}/solution.${mapLanguageToExtension(p.lastSubmission.language)}`
          : '';

    if (srcPath) {
      const extMatch = srcPath.match(/\.([a-z0-9]+)$/i);
      const ext = extMatch ? extMatch[1] : 'txt';
      const favPath = `favorites/${baseName}.${ext}`;
      expectedFiles.add(favPath);
      const existingFav = await getRepoFileInfo(config, favPath);
      if (!existingFav) {
        const srcInfo = await getRepoFileInfo(config, srcPath);
        if (srcInfo?.content != null) {
          await upsertRepoFile(
            config,
            favPath,
            srcInfo.content,
            `Add favourite ${p.key} to favorites/`,
          );
        }
      }
    }
  }

  // Remove stale files from favorites/ if a question was un-starred
  const existingEntries = await listRepoDir(config, 'favorites');
  for (const entry of existingEntries) {
    if (
      entry.type === 'file' &&
      entry.path &&
      entry.path !== 'favorites/README.md' &&
      !expectedFiles.has(entry.path)
    ) {
      await deleteRepoFile(
        config,
        entry.path,
        `Remove un-favourited ${entry.name} from favorites/`,
        entry.sha,
      );
    }
  }
}

export async function syncLibraryIndexToGitHub(config, allProblems, settings = {}) {
  const indexJson = buildIndexJson(allProblems);
  const indexResult = await upsertRepoFile(
    config,
    'index.json',
    indexJson,
    'Sync Codeforces library index.json',
  );

  const rootReadme = buildRootReadme(allProblems, settings);
  const rootReadmeResult = await upsertRepoFile(
    config,
    'README.md',
    rootReadme,
    'Sync Codeforces library README.md',
  );

  await syncFavoritesFolder(config, allProblems);

  return {
    indexCommitUrl: indexResult.commitUrl || '',
    readmeCommitUrl: rootReadmeResult.commitUrl || '',
  };
}

/**
 * Verifies token, checks write permissions on the target repo (public or private),
 * and initializes an empty repo with README.md & index.json if needed.
 */
export async function testAndPrepareRepo(config, allProblems = {}, settings = {}) {
  const { token, owner, repo, branch = 'main' } = config;
  if (!token) {
    throw new Error('Paste your GitHub Personal Access Token first.');
  }
  if (!owner || !repo) {
    throw new Error('Enter a GitHub repository URL or owner/repo name.');
  }

  const user = await verifyGitHubToken(token);
  let repoMeta;
  try {
    repoMeta = await githubRequest(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
  } catch (err) {
    if (err.status === 404) {
      throw new Error(
        `Repository "${owner}/${repo}" was not found or your token lacks access to private repos (Classic PAT needs the "repo" scope).`,
      );
    }
    throw err;
  }

  if (repoMeta.permissions && repoMeta.permissions.push === false) {
    throw new Error(
      `Read-only access to ${owner}/${repo}. Your token must have write permission ("repo" scope on Classic PAT, or "Contents: Read and write" on Fine-grained PAT).`,
    );
  }

  const effectiveBranch = branch || repoMeta.default_branch || 'main';
  const nextConfig = {
    token,
    owner: repoMeta.owner?.login || owner,
    repo: repoMeta.name || repo,
    branch: effectiveBranch,
  };

  // Check if repo is empty (0 commits) and initialize it cleanly
  let initialized = false;
  if (repoMeta.size === 0) {
    await syncLibraryIndexToGitHub(nextConfig, allProblems, settings);
    initialized = true;
  } else {
    try {
      await githubRequest(
        token,
        `/repos/${encodeURIComponent(nextConfig.owner)}/${encodeURIComponent(nextConfig.repo)}/git/ref/heads/${encodeURIComponent(effectiveBranch)}`,
      );
    } catch (refErr) {
      if (refErr.status === 409) {
        await syncLibraryIndexToGitHub(nextConfig, allProblems, settings);
        initialized = true;
      } else if (
        refErr.status === 404 &&
        repoMeta.default_branch &&
        repoMeta.default_branch !== effectiveBranch
      ) {
        nextConfig.branch = repoMeta.default_branch;
      }
    }
  }

  return {
    user,
    owner: nextConfig.owner,
    repo: nextConfig.repo,
    branch: nextConfig.branch,
    isPrivate: Boolean(repoMeta.private),
    htmlUrl: repoMeta.html_url,
    initialized,
  };
}
