import { computeLibraryStats } from '../shared/readme.js';
import {
  SOLVE_STATUS,
  STATUS_LABELS,
  resolvePrimaryCategory,
} from '../shared/utils.js';

function sendMessage(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: 'No response' });
    });
  });
}

let state = { settings: {}, problems: {} };

const repoStatusEl = document.getElementById('repo-status');
const statSolvedEl = document.getElementById('stat-solved');
const statAttemptedEl = document.getElementById('stat-attempted');
const statReviewEl = document.getElementById('stat-review');
const statFavsEl = document.getElementById('stat-favs');
const statStreakEl = document.getElementById('stat-streak');
const searchInput = document.getElementById('search-input');
const statusFilter = document.getElementById('status-filter');
const categoryFilter = document.getElementById('category-filter');
const listEl = document.getElementById('question-list');
const bannerEl = document.getElementById('popup-banner');

function showBanner(text, type = 'info') {
  bannerEl.textContent = text;
  bannerEl.className = `banner ${type}`;
  if (type !== 'error') {
    setTimeout(() => {
      bannerEl.classList.add('hidden');
    }, 3500);
  }
}

function renderHeaderAndStats() {
  const { settings, problems } = state;
  if (settings.githubToken && settings.githubOwner && settings.githubRepo) {
    repoStatusEl.textContent = `GitHub: ${settings.githubOwner}/${settings.githubRepo}`;
  } else {
    repoStatusEl.textContent = 'GitHub not connected — click Settings';
  }

  const stats = computeLibraryStats(problems);
  statSolvedEl.textContent = String(stats.solved);
  statAttemptedEl.textContent = String(stats.attempted);
  statReviewEl.textContent = String(stats.review);
  statFavsEl.textContent = String(stats.favorites);
  statStreakEl.textContent = `${stats.currentStreak}d`;
}

function populateCategories() {
  const current = categoryFilter.value || 'all';
  const cats = new Set();
  for (const p of Object.values(state.problems || {})) {
    cats.add(resolvePrimaryCategory(p));
    for (const c of p.customCategories || []) cats.add(c);
    for (const t of p.tags || []) cats.add(t);
  }
  const sorted = [...cats].sort((a, b) => a.localeCompare(b));
  categoryFilter.innerHTML = '<option value="all">All Categories</option>';
  for (const cat of sorted) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    if (cat === current) opt.selected = true;
    categoryFilter.appendChild(opt);
  }
}

function nextStatus(status) {
  const order = [
    SOLVE_STATUS.UNSOLVED,
    SOLVE_STATUS.ATTEMPTED,
    SOLVE_STATUS.SOLVED,
    SOLVE_STATUS.REVIEW,
  ];
  const idx = order.indexOf(status);
  return order[(idx + 1) % order.length];
}

function renderList() {
  const q = searchInput.value.trim().toLowerCase();
  const statusVal = statusFilter.value;
  const catVal = categoryFilter.value;

  const items = Object.values(state.problems || {})
    .filter((p) => {
      if (statusVal === 'favs' && !p.favorite) return false;
      if (
        statusVal !== 'all' &&
        statusVal !== 'favs' &&
        p.status !== statusVal
      ) {
        return false;
      }
      if (catVal !== 'all') {
        const primary = resolvePrimaryCategory(p);
        const allCats = [
          primary,
          ...(p.customCategories || []),
          ...(p.tags || []),
        ];
        if (!allCats.includes(catVal)) return false;
      }
      if (q) {
        const hay = `${p.key} ${p.title} ${(p.tags || []).join(' ')} ${(p.customCategories || []).join(' ')} ${p.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  listEl.innerHTML = '';

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      Object.keys(state.problems || {}).length === 0
        ? 'No questions tracked yet. Visit a Codeforces problem, submit a solution, or click "Sync CF History" below.'
        : 'No questions match your current filters.';
    listEl.appendChild(empty);
    return;
  }

  for (const p of items.slice(0, 60)) {
    const card = document.createElement('div');
    card.className = 'q-item';

    const top = document.createElement('div');
    top.className = 'q-top';

    const link = document.createElement('a');
    link.className = 'q-title';
    link.href = p.url || `https://codeforces.com/contest/${p.contestId}/problem/${p.index}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `${p.key} · ${p.title}`;
    top.appendChild(link);

    const actions = document.createElement('div');
    actions.className = 'q-actions';

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `icon-btn ${p.favorite ? 'fav-active' : ''}`;
    favBtn.textContent = p.favorite ? '★' : '☆';
    favBtn.title = 'Toggle favourite';
    favBtn.addEventListener('click', async () => {
      const nextFav = !p.favorite;
      const res = await sendMessage('SAVE_PROBLEM_META', {
        key: p.key,
        patch: { favorite: nextFav },
      });
      if (res.ok && res.problem) {
        state.problems[p.key] = res.problem;
        renderHeaderAndStats();
        renderList();
      }
    });
    actions.appendChild(favBtn);
    top.appendChild(actions);

    const meta = document.createElement('div');
    meta.className = 'q-meta';

    const tags = document.createElement('div');
    tags.className = 'q-tags';

    const statusBtn = document.createElement('button');
    statusBtn.type = 'button';
    statusBtn.className = `pill pill-${p.status || 'unsolved'}`;
    statusBtn.style.border = 'none';
    statusBtn.style.cursor = 'pointer';
    statusBtn.title = 'Click to cycle solve status';
    statusBtn.textContent = STATUS_LABELS[p.status] || 'Unsolved';
    statusBtn.addEventListener('click', async () => {
      const next = nextStatus(p.status);
      const res = await sendMessage('SAVE_PROBLEM_META', {
        key: p.key,
        patch: { status: next },
      });
      if (res.ok && res.problem) {
        state.problems[p.key] = res.problem;
        renderHeaderAndStats();
        renderList();
      }
    });
    tags.appendChild(statusBtn);

    const catPill = document.createElement('span');
    catPill.className = 'pill pill-cat';
    catPill.textContent = resolvePrimaryCategory(p);
    tags.appendChild(catPill);

    if (p.rating) {
      const ratingPill = document.createElement('span');
      ratingPill.className = 'pill pill-rating';
      ratingPill.textContent = `${p.rating}`;
      tags.appendChild(ratingPill);
    }

    meta.appendChild(tags);

    if (p.githubUrl) {
      const gh = document.createElement('a');
      gh.className = 'gh-link';
      gh.href = p.githubUrl;
      gh.target = '_blank';
      gh.rel = 'noopener noreferrer';
      gh.textContent = 'GitHub ↗';
      meta.appendChild(gh);
    }

    card.appendChild(top);
    card.appendChild(meta);
    listEl.appendChild(card);
  }
}

async function loadState() {
  const res = await sendMessage('GET_STATE');
  if (!res.ok) {
    showBanner(res.error || 'Failed to load state', 'error');
    return;
  }
  state = res;
  renderHeaderAndStats();
  populateCategories();
  renderList();
}

searchInput.addEventListener('input', renderList);
statusFilter.addEventListener('change', renderList);
categoryFilter.addEventListener('change', renderList);

document.getElementById('open-dashboard-btn').addEventListener('click', () => {
  sendMessage('OPEN_DASHBOARD');
});

document.getElementById('open-settings-btn').addEventListener('click', () => {
  sendMessage('OPEN_DASHBOARD', { query: 'tab=settings' });
});

document.getElementById('sync-cf-btn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Syncing...';
  try {
    const res = await sendMessage('SYNC_CF_HISTORY', { count: 200 });
    if (!res.ok) throw new Error(res.error);
    await loadState();
    showBanner(
      `Synced ${res.totalProcessed} problems (${res.imported} new, ${res.updated} updated).`,
      'success',
    );
  } catch (err) {
    showBanner(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sync CF History';
  }
});

document.getElementById('sync-gh-btn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Pushing...';
  try {
    const res = await sendMessage('SYNC_INDEX_TO_GITHUB');
    if (!res.ok) throw new Error(res.error);
    showBanner('Synced README.md & index.json to GitHub!', 'success');
  } catch (err) {
    showBanner(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sync GitHub Index';
  }
});

loadState();
