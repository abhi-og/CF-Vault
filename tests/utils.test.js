import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPO_LAYOUTS,
  SOLVE_STATUS,
  buildProblemFolderPath,
  buildProblemTargetPaths,
  computeDailyStats,
  formatVerdictLabel,
  getProblemKey,
  isAcceptedVerdict,
  mapLanguageToExtension,
  normalizeCategory,
  parseCodeforcesUrl,
  parseGitHubRepoInput,
  resolvePrimaryCategory,
  slugify,
} from '../src/shared/utils.js';

test('parseCodeforcesUrl identifies all key Codeforces routes', () => {
  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/contest/1985/problem/A'),
    {
      pageType: 'problem',
      isGym: false,
      contestId: '1985',
      index: 'A',
      problemKey: '1985A',
    },
  );

  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/problemset/problem/2000/B1'),
    {
      pageType: 'problem',
      isGym: false,
      contestId: '2000',
      index: 'B1',
      problemKey: '2000B1',
    },
  );

  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/gym/102951/problem/c'),
    {
      pageType: 'problem',
      isGym: true,
      contestId: '102951',
      index: 'C',
      problemKey: 'gym-102951C',
    },
  );

  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/contest/1985/submission/265999111'),
    {
      pageType: 'submission',
      isGym: false,
      contestId: '1985',
      submissionId: '265999111',
    },
  );

  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/contest/1985/my'),
    {
      pageType: 'status',
      isGym: false,
      contestId: '1985',
      subtype: 'my',
    },
  );

  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/problemset/status?my=on'),
    {
      pageType: 'status',
      isGym: false,
      subtype: 'my',
    },
  );

  assert.deepEqual(
    parseCodeforcesUrl('https://codeforces.com/problemset/page/2'),
    {
      pageType: 'problem_list',
      isGym: false,
    },
  );
});

test('mapLanguageToExtension maps Codeforces compilers accurately', () => {
  assert.equal(mapLanguageToExtension('GNU C++20 (64)'), 'cpp');
  assert.equal(mapLanguageToExtension('Clang++20 Diagnostics'), 'cpp');
  assert.equal(mapLanguageToExtension('Python 3.12.1'), 'py');
  assert.equal(mapLanguageToExtension('PyPy 3-64'), 'py');
  assert.equal(mapLanguageToExtension('Java 21'), 'java');
  assert.equal(mapLanguageToExtension('Rust 2021'), 'rs');
  assert.equal(mapLanguageToExtension('Go'), 'go');
  assert.equal(mapLanguageToExtension('Kotlin 1.9'), 'kt');
  assert.equal(mapLanguageToExtension('Node.js 15.8.0'), 'js');
  assert.equal(mapLanguageToExtension('C# 10, .NET SDK 6.0'), 'cs');
  assert.equal(mapLanguageToExtension('GNU GCC C11'), 'c');
  assert.equal(mapLanguageToExtension('Unknown Lang'), 'txt');
});

test('category resolution and folder path generation', () => {
  assert.equal(slugify('Creating Words!'), 'Creating-Words');
  assert.equal(normalizeCategory('Dynamic Programming'), 'dynamic-programming');
  assert.equal(getProblemKey(1985, 'a'), '1985A');

  const p1 = {
    key: '1985A',
    contestId: '1985',
    index: 'A',
    title: 'Creating Words',
    tags: ['implementation', 'strings'],
    customCategories: ['Daily Practice'],
    primaryCategory: 'Strings',
  };
  assert.equal(resolvePrimaryCategory(p1), 'Strings');
  assert.equal(buildProblemFolderPath(p1), 'strings/1985A-Creating-Words');

  const p2 = {
    key: '1985B',
    contestId: '1985',
    index: 'B',
    title: 'Maximum Multiple Sum',
    tags: ['*special problem', 'math', 'number theory'],
    customCategories: [],
    primaryCategory: '',
  };
  assert.equal(resolvePrimaryCategory(p2), 'math');
  assert.equal(buildProblemFolderPath(p2), 'math/1985B-Maximum-Multiple-Sum');
  assert.equal(
    buildProblemTargetPaths(p2, 'py', REPO_LAYOUTS.SOLUTIONS_CATEGORY_FILE).targetPath,
    'solutions/math/1985B-Maximum-Multiple-Sum.py',
  );
  assert.equal(
    buildProblemTargetPaths(p2, 'py', REPO_LAYOUTS.SOLUTIONS_FLAT_FILE).targetPath,
    'solutions/1985B-Maximum-Multiple-Sum.py',
  );
  assert.equal(
    buildProblemTargetPaths(p2, 'py', REPO_LAYOUTS.CATEGORY_PROBLEM_FOLDER).targetPath,
    'math/1985B-Maximum-Multiple-Sum/solution.py',
  );
});

test('verdict helpers and daily streak calculation', () => {
  assert.equal(isAcceptedVerdict('OK'), true);
  assert.equal(isAcceptedVerdict('Accepted'), true);
  assert.equal(isAcceptedVerdict('WRONG_ANSWER'), false);
  assert.equal(formatVerdictLabel('TIME_LIMIT_EXCEEDED'), 'Time Limit Exceeded');

  const now = new Date('2026-12-30T12:00:00');
  const problems = {
    a: { status: SOLVE_STATUS.SOLVED, solvedDate: '2026-12-30' },
    b: { status: SOLVE_STATUS.SOLVED, solvedDate: '2026-12-29' },
    c: { status: SOLVE_STATUS.SOLVED, solvedDate: '2026-12-28' },
    d: { status: SOLVE_STATUS.ATTEMPTED, solvedDate: '' },
  };
  assert.deepEqual(computeDailyStats(problems, now), {
    currentStreak: 3,
    solvedToday: 1,
  });
});

test('parseGitHubRepoInput parses URLs and owner/repo shorthands', () => {
  assert.deepEqual(
    parseGitHubRepoInput('https://github.com/abhi-og/CF_ques_track'),
    { owner: 'abhi-og', repo: 'CF_ques_track' },
  );
  assert.deepEqual(
    parseGitHubRepoInput('https://github.com/abhi-og/CF_ques_track.git'),
    { owner: 'abhi-og', repo: 'CF_ques_track' },
  );
  assert.deepEqual(
    parseGitHubRepoInput('abhi-og/CF_ques_track'),
    { owner: 'abhi-og', repo: 'CF_ques_track' },
  );
  assert.equal(parseGitHubRepoInput('invalid'), null);
});
