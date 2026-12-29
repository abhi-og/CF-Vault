import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndexJson,
  buildProblemReadme,
  buildRootReadme,
} from '../src/shared/readme.js';
import {
  decodeBase64Utf8,
  encodeBase64Utf8,
  pushProblemToGitHub,
  testAndPrepareRepo,
} from '../src/shared/github.js';
import {
  REPO_LAYOUTS,
  SOLVE_STATUS,
} from '../src/shared/utils.js';

test('encodeBase64Utf8 and decodeBase64Utf8 round-trip Unicode content', () => {
  const original = '// Solution with Unicode: λ → ∑ 🚀\n#include <bits/stdc++.h>\nint main() {}';
  const encoded = encodeBase64Utf8(original);
  const decoded = decodeBase64Utf8(encoded);
  assert.equal(decoded, original);
});

test('buildProblemReadme, buildRootReadme, and buildIndexJson include status, favorites, and categories', () => {
  const problem = {
    key: '1985A',
    contestId: '1985',
    index: 'A',
    title: 'Creating Words',
    url: 'https://codeforces.com/contest/1985/problem/A',
    rating: 800,
    status: SOLVE_STATUS.SOLVED,
    favorite: true,
    primaryCategory: 'dp',
    customCategories: ['Daily Practice'],
    tags: ['implementation', 'strings'],
    notes: 'Swap first characters of both strings.',
    solvedDate: '2026-12-30',
    githubPath: 'dp/1985A-Creating-Words',
    updatedAt: '2026-12-30T00:10:00.000Z',
  };

  const problemMd = buildProblemReadme(problem, {
    id: '265123456',
    verdict: 'OK',
    verdictLabel: 'Accepted',
    language: 'GNU C++20 (64)',
    timeConsumedMillis: 46,
    memoryConsumedBytes: 102400,
  });

  assert.match(problemMd, /# 1985A — Creating Words/);
  assert.match(problemMd, /✅ Solved/);
  assert.match(problemMd, /⭐ Favourite/);
  assert.match(problemMd, /Swap first characters of both strings\./);

  const problemsMap = { '1985A': problem };
  const rootMd = buildRootReadme(problemsMap, { cfHandle: 'abhi_cf' });
  assert.match(rootMd, /## ⭐ Favourite Questions/);
  assert.match(rootMd, /## 📂 Category-wise Questions/);
  assert.match(rootMd, /<summary><strong>dp<\/strong> — 1\/1 solved<\/summary>/);
  assert.match(rootMd, /\[1985A — Creating Words\]/);

  const parsedIndex = JSON.parse(buildIndexJson(problemsMap));
  assert.equal(parsedIndex.stats.solved, 1);
  assert.equal(parsedIndex.stats.favorites, 1);
  assert.equal(parsedIndex.problems[0].key, '1985A');
});

test('pushProblemToGitHub writes solution, problem README, index.json, and root README', async () => {
  const remoteFiles = new Map();
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const match = String(url).match(/\/repos\/[^/]+\/[^/]+\/contents\/([^?]+)/);
    const path = match ? decodeURIComponent(match[1]) : '';

    if (method === 'GET') {
      if (!remoteFiles.has(path)) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const existing = remoteFiles.get(path);
      return new Response(
        JSON.stringify({
          sha: existing.sha,
          content: encodeBase64Utf8(existing.content),
          html_url: `https://github.com/u/r/blob/main/${path}`,
        }),
        { status: 200 },
      );
    }

    if (method === 'PUT') {
      const body = JSON.parse(options.body);
      const decoded = decodeBase64Utf8(body.content);
      const nextSha = `sha-${remoteFiles.size + 1}`;
      remoteFiles.set(path, { sha: nextSha, content: decoded });
      return new Response(
        JSON.stringify({
          content: { html_url: `https://github.com/u/r/blob/main/${path}` },
          commit: { html_url: 'https://github.com/u/r/commit/abc123' },
        }),
        { status: 201 },
      );
    }

    return new Response('Method Not Allowed', { status: 405 });
  };

  try {
    const problem = {
      key: '1985A',
      contestId: '1985',
      index: 'A',
      title: 'Creating Words',
      url: 'https://codeforces.com/contest/1985/problem/A',
      rating: 800,
      status: SOLVE_STATUS.SOLVED,
      favorite: true,
      primaryCategory: 'strings',
      tags: ['strings'],
      notes: 'Simple swap',
      solvedDate: '2026-12-30',
    };
    const submission = {
      id: '999',
      verdict: 'OK',
      verdictLabel: 'Accepted',
      language: 'GNU C++20 (64)',
      sourceCode: '#include <iostream>\nint main(){return 0;}',
    };

    const res = await pushProblemToGitHub(
      { token: 'tok', owner: 'u', repo: 'r', branch: 'main' },
      problem,
      submission,
      {},
      {
        syncIndex: true,
        settings: { cfHandle: 'abhi', repoLayout: REPO_LAYOUTS.CATEGORY_PROBLEM_FOLDER },
      },
    );

    assert.equal(res.folderPath, 'strings/1985A-Creating-Words');
    assert.equal(res.solutionPath, 'strings/1985A-Creating-Words/solution.cpp');
    assert.ok(remoteFiles.has('strings/1985A-Creating-Words/solution.cpp'));
    assert.ok(remoteFiles.has('strings/1985A-Creating-Words/README.md'));
    assert.ok(remoteFiles.has('index.json'));
    assert.ok(remoteFiles.has('README.md'));
    assert.match(remoteFiles.get('README.md').content, /1985A — Creating Words/);

    const cleanRes = await pushProblemToGitHub(
      { token: 'tok', owner: 'u', repo: 'r', branch: 'main' },
      problem,
      submission,
      {},
      {
        syncIndex: true,
        settings: { cfHandle: 'abhi', repoLayout: REPO_LAYOUTS.SOLUTIONS_CATEGORY_FILE },
      },
    );
    assert.equal(cleanRes.solutionPath, 'solutions/strings/1985A-Creating-Words.cpp');
    assert.ok(remoteFiles.has('solutions/strings/1985A-Creating-Words.cpp'));
    assert.ok(remoteFiles.has('favorites/README.md'));
    assert.ok(remoteFiles.has('favorites/1985A-Creating-Words.cpp'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pushProblemToGitHub initializes empty repository when branch does not exist yet', async () => {
  const remoteFiles = new Map();
  let repoInitialized = false;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const urlStr = String(url);

    if (method === 'GET' && /\/repos\/u\/empty-repo$/.test(urlStr)) {
      return new Response(
        JSON.stringify({ size: repoInitialized ? 1 : 0, default_branch: 'main' }),
        { status: 200 },
      );
    }

    const match = urlStr.match(/\/repos\/u\/empty-repo\/contents\/([^?]+)/);
    const path = match ? decodeURIComponent(match[1]) : '';

    if (method === 'GET') {
      if (!remoteFiles.has(path)) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const existing = remoteFiles.get(path);
      return new Response(
        JSON.stringify({
          sha: existing.sha,
          content: encodeBase64Utf8(existing.content),
          html_url: `https://github.com/u/empty-repo/blob/main/${path}`,
        }),
        { status: 200 },
      );
    }

    if (method === 'PUT') {
      const body = JSON.parse(options.body);
      if (!repoInitialized && body.branch) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      repoInitialized = true;
      remoteFiles.set(path, {
        sha: `sha-${remoteFiles.size + 1}`,
        content: decodeBase64Utf8(body.content),
      });
      return new Response(
        JSON.stringify({
          content: { html_url: `https://github.com/u/empty-repo/blob/main/${path}` },
          commit: { html_url: 'https://github.com/u/empty-repo/commit/init' },
        }),
        { status: 201 },
      );
    }

    return new Response('Method Not Allowed', { status: 405 });
  };

  try {
    const res = await pushProblemToGitHub(
      { token: 'tok', owner: 'u', repo: 'empty-repo', branch: 'main' },
      {
        key: '231A',
        contestId: '231',
        index: 'A',
        title: 'Team',
        url: 'https://codeforces.com/contest/231/problem/A',
        status: SOLVE_STATUS.SOLVED,
        tags: ['greedy'],
      },
      {
        id: '404078183',
        verdict: 'OK',
        verdictLabel: 'Accepted',
        language: 'Python 3',
        sourceCode: 'print(1)\n',
      },
      {},
    );
    assert.equal(res.solutionPath, 'solutions/greedy/231A-Team.py');
    assert.ok(remoteFiles.has('solutions/greedy/231A-Team.py'));
    assert.ok(remoteFiles.has('README.md'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('testAndPrepareRepo initializes empty repo and rejects read-only tokens', async () => {
  const remoteFiles = new Map();
  let repoInitialized = false;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const urlStr = String(url);

    if (urlStr.endsWith('/user')) {
      return new Response(JSON.stringify({ login: 'abhi-og', name: 'Abhi' }), {
        status: 200,
        headers: { 'x-oauth-scopes': 'repo' },
      });
    }

    if (method === 'GET' && urlStr.endsWith('/repos/abhi-og/readonly-repo')) {
      return new Response(
        JSON.stringify({
          name: 'readonly-repo',
          owner: { login: 'abhi-og' },
          private: false,
          size: 10,
          default_branch: 'main',
          permissions: { push: false },
          html_url: 'https://github.com/abhi-og/readonly-repo',
        }),
        { status: 200 },
      );
    }

    if (method === 'GET' && urlStr.endsWith('/repos/abhi-og/CF_ques_track')) {
      return new Response(
        JSON.stringify({
          name: 'CF_ques_track',
          owner: { login: 'abhi-og' },
          private: false,
          size: repoInitialized ? 1 : 0,
          default_branch: 'main',
          permissions: { push: true },
          html_url: 'https://github.com/abhi-og/CF_ques_track',
        }),
        { status: 200 },
      );
    }

    const match = urlStr.match(/\/repos\/abhi-og\/CF_ques_track\/contents\/([^?]+)/);
    const path = match ? decodeURIComponent(match[1]) : '';
    if (method === 'GET') {
      if (!remoteFiles.has(path)) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const existing = remoteFiles.get(path);
      return new Response(
        JSON.stringify({
          sha: existing.sha,
          content: encodeBase64Utf8(existing.content),
          html_url: `https://github.com/abhi-og/CF_ques_track/blob/main/${path}`,
        }),
        { status: 200 },
      );
    }
    if (method === 'PUT') {
      const body = JSON.parse(options.body);
      if (!repoInitialized && body.branch) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      repoInitialized = true;
      remoteFiles.set(path, {
        sha: `sha-${remoteFiles.size + 1}`,
        content: decodeBase64Utf8(body.content),
      });
      return new Response(
        JSON.stringify({
          content: { html_url: `https://github.com/abhi-og/CF_ques_track/blob/main/${path}` },
          commit: { html_url: 'https://github.com/abhi-og/CF_ques_track/commit/1' },
        }),
        { status: 201 },
      );
    }
    return new Response('Not found', { status: 404 });
  };

  try {
    await assert.rejects(
      () =>
        testAndPrepareRepo({
          token: 'tok',
          owner: 'abhi-og',
          repo: 'readonly-repo',
          branch: 'main',
        }),
      /Read-only access/,
    );

    const prepared = await testAndPrepareRepo({
      token: 'tok',
      owner: 'abhi-og',
      repo: 'CF_ques_track',
      branch: 'main',
    });
    assert.equal(prepared.initialized, true);
    assert.equal(prepared.owner, 'abhi-og');
    assert.equal(prepared.repo, 'CF_ques_track');
    assert.ok(remoteFiles.has('index.json'));
    assert.ok(remoteFiles.has('README.md'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
