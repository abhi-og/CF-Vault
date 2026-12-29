import { computeLibraryStats } from '../shared/readme.js';
import {
  SOLVE_STATUS,
  STATUS_LABELS,
  buildProblemUrl,
  formatVerdictLabel,
  getProblemKey,
  parseCodeforcesUrl,
  parseGitHubRepoInput,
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

let state = {
  settings: {},
  problems: {},
  pushHistory: [],
};
let activeCategoryNav = '__all__';
let editingKey = null;
let editingCustomCats = [];

const globalAlert = document.getElementById('global-alert');
function showAlert(msg, type = 'info') {
  globalAlert.textContent = msg;
  globalAlert.className = `global-alert ${type}`;
  if (type !== 'error') {
    setTimeout(() => {
      globalAlert.classList.add('hidden');
    }, 4500);
  }
}

// Tab switching
function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function renderStatsAndSubtitle() {
  const { settings, problems } = state;
  const subEl = document.getElementById('topbar-subtitle');
  if (settings.githubToken && settings.githubOwner && settings.githubRepo) {
    subEl.textContent = `Connected: ${settings.githubOwner}/${settings.githubRepo} (${settings.githubBranch || 'main'})`;
  } else {
    subEl.textContent = 'GitHub not connected — configure PAT & repo in Settings';
  }

  const stats = computeLibraryStats(problems);
  document.getElementById('kpi-total').textContent = String(stats.total);
  document.getElementById('kpi-solved').textContent = String(stats.solved);
  document.getElementById('kpi-attempted').textContent = String(stats.attempted);
  document.getElementById('kpi-review').textContent = String(stats.review);
  document.getElementById('kpi-favs').textContent = String(stats.favorites);
  document.getElementById('kpi-today').textContent = String(stats.solvedToday);
  document.getElementById('kpi-streak').textContent = `${stats.currentStreak}d`;
}

function renderCategorySidebar() {
  const list = Object.values(state.problems || {});
  const nav = document.getElementById('category-nav');
  nav.innerHTML = '';

  const catCounts = new Map();
  let favCount = 0;
  let reviewCount = 0;

  for (const p of list) {
    if (p.favorite) favCount += 1;
    if (p.status === SOLVE_STATUS.REVIEW) reviewCount += 1;
    const primary = resolvePrimaryCategory(p);
    catCounts.set(primary, (catCounts.get(primary) || 0) + 1);
    for (const c of p.customCategories || []) {
      if (c !== primary) {
        catCounts.set(c, (catCounts.get(c) || 0) + 1);
      }
    }
    for (const t of p.tags || []) {
      if (t !== primary && !(p.customCategories || []).includes(t)) {
        catCounts.set(t, (catCounts.get(t) || 0) + 1);
      }
    }
  }

  const addItem = (id, label, count) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-nav-item ${activeCategoryNav === id ? 'active' : ''}`;
    const spanLabel = document.createElement('span');
    spanLabel.textContent = label;
    const spanCount = document.createElement('span');
    spanCount.className = 'cat-count';
    spanCount.textContent = String(count);
    btn.appendChild(spanLabel);
    btn.appendChild(spanCount);
    btn.addEventListener('click', () => {
      activeCategoryNav = id;
      renderCategorySidebar();
      renderLibraryTable();
    });
    nav.appendChild(btn);
  };

  addItem('__all__', 'All Questions', list.length);
  addItem('__favs__', '★ Favourites', favCount);
  addItem('__review__', '🔁 Need Review', reviewCount);

  const div = document.createElement('div');
  div.className = 'cat-divider';
  nav.appendChild(div);

  const sortedCats = [...catCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [cat, count] of sortedCats) {
    addItem(cat, cat, count);
  }
}

function renderLibraryTable() {
  const search = document.getElementById('lib-search').value.trim().toLowerCase();
  const statusVal = document.getElementById('lib-status-filter').value;
  const ratingVal = document.getElementById('lib-rating-filter').value;
  const sortVal = document.getElementById('lib-sort').value;

  let items = Object.values(state.problems || {}).filter((p) => {
    if (activeCategoryNav === '__favs__' && !p.favorite) return false;
    if (activeCategoryNav === '__review__' && p.status !== SOLVE_STATUS.REVIEW) return false;
    if (
      activeCategoryNav !== '__all__' &&
      activeCategoryNav !== '__favs__' &&
      activeCategoryNav !== '__review__'
    ) {
      const cats = [
        resolvePrimaryCategory(p),
        ...(p.customCategories || []),
        ...(p.tags || []),
      ];
      if (!cats.includes(activeCategoryNav)) return false;
    }

    if (statusVal !== 'all' && p.status !== statusVal) return false;

    if (ratingVal !== 'all') {
      if (ratingVal === 'unrated') {
        if (p.rating) return false;
      } else {
        const [minR, maxR] = ratingVal.split('-').map(Number);
        if (!p.rating || p.rating < minR || p.rating > maxR) return false;
      }
    }

    if (search) {
      const hay = `${p.key} ${p.title} ${(p.tags || []).join(' ')} ${(p.customCategories || []).join(' ')} ${p.notes || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }

    return true;
  });

  items.sort((a, b) => {
    if (sortVal === 'rating-asc') return (a.rating ?? 9999) - (b.rating ?? 9999);
    if (sortVal === 'rating-desc') return (b.rating ?? -1) - (a.rating ?? -1);
    if (sortVal === 'key') return String(a.key).localeCompare(String(b.key));
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  const tbody = document.getElementById('lib-tbody');
  const emptyBox = document.getElementById('lib-empty');
  tbody.innerHTML = '';

  if (items.length === 0) {
    emptyBox.classList.remove('hidden');
    return;
  }
  emptyBox.classList.add('hidden');

  for (const p of items) {
    const tr = document.createElement('tr');

    // Fav
    const tdFav = document.createElement('td');
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `fav-toggle ${p.favorite ? 'active' : ''}`;
    favBtn.textContent = p.favorite ? '★' : '☆';
    favBtn.addEventListener('click', async () => {
      const res = await sendMessage('SAVE_PROBLEM_META', {
        key: p.key,
        patch: { favorite: !p.favorite },
      });
      if (res.ok && res.problem) {
        state.problems[p.key] = res.problem;
        renderStatsAndSubtitle();
        renderCategorySidebar();
        renderLibraryTable();
      }
    });
    tdFav.appendChild(favBtn);
    tr.appendChild(tdFav);

    // Problem
    const tdProb = document.createElement('td');
    const link = document.createElement('a');
    link.className = 'prob-link';
    link.href = p.url || buildProblemUrl(p.contestId, p.index, p.isGym);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `${p.key} — ${p.title}`;
    tdProb.appendChild(link);
    if (p.notes) {
      const noteEl = document.createElement('div');
      noteEl.className = 'sub-note';
      noteEl.textContent = p.notes;
      tdProb.appendChild(noteEl);
    }
    tr.appendChild(tdProb);

    // Status
    const tdStatus = document.createElement('td');
    const sel = document.createElement('select');
    sel.className = `inline-select ${p.status || 'unsolved'}`;
    for (const [val, label] of Object.entries(STATUS_LABELS)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (val === p.status) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', async () => {
      const res = await sendMessage('SAVE_PROBLEM_META', {
        key: p.key,
        patch: { status: sel.value },
      });
      if (res.ok && res.problem) {
        state.problems[p.key] = res.problem;
        renderStatsAndSubtitle();
        renderCategorySidebar();
        renderLibraryTable();
      }
    });
    tdStatus.appendChild(sel);
    tr.appendChild(tdStatus);

    // Primary Category
    const tdPrimary = document.createElement('td');
    const primChip = document.createElement('span');
    primChip.className = 'tag-chip primary';
    primChip.textContent = resolvePrimaryCategory(p);
    tdPrimary.appendChild(primChip);
    tr.appendChild(tdPrimary);

    // Tags
    const tdTags = document.createElement('td');
    const allTags = [...new Set([...(p.customCategories || []), ...(p.tags || [])])].slice(0, 4);
    for (const t of allTags) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.textContent = t;
      tdTags.appendChild(chip);
    }
    tr.appendChild(tdTags);

    // Rating
    const tdRating = document.createElement('td');
    tdRating.textContent = p.rating ? String(p.rating) : '—';
    tr.appendChild(tdRating);

    // GitHub
    const tdGh = document.createElement('td');
    if (p.githubUrl) {
      const a = document.createElement('a');
      a.href = p.githubUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'btn btn-sm btn-secondary';
      a.textContent = 'View ↗';
      tdGh.appendChild(a);
    } else {
      const span = document.createElement('span');
      span.className = 'muted';
      span.textContent = 'Not pushed';
      tdGh.appendChild(span);
    }
    tr.appendChild(tdGh);

    // Actions
    const tdAct = document.createElement('td');
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-sm btn-secondary';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => openEditModal(p.key));
    tdAct.appendChild(editBtn);
    tr.appendChild(tdAct);

    tbody.appendChild(tr);
  }
}

function renderHistory() {
  const container = document.getElementById('history-list');
  const history = state.pushHistory || [];
  container.innerHTML = '';

  if (history.length === 0) {
    container.innerHTML = '<div class="empty-box">No GitHub pushes recorded yet.</div>';
    return;
  }

  for (const item of history) {
    const row = document.createElement('div');
    row.className = `history-item ${item.ok ? 'ok' : 'fail'}`;

    const left = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = `${item.problemKey} ${item.title ? `— ${item.title}` : ''}`;
    const meta = document.createElement('div');
    meta.className = 'muted';
    meta.style.fontSize = '12px';
    meta.textContent = `${item.verdict || ''} · ${new Date(item.timestamp).toLocaleString()}${item.error ? ` · ${item.error}` : ''}`;
    left.appendChild(strong);
    left.appendChild(meta);
    row.appendChild(left);

    if (item.commitUrl || item.githubUrl) {
      const a = document.createElement('a');
      a.href = item.commitUrl || item.githubUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'btn btn-sm btn-secondary';
      a.textContent = 'GitHub ↗';
      row.appendChild(a);
    }

    container.appendChild(row);
  }
}

function renderSettings() {
  const s = state.settings || {};
  document.getElementById('set-gh-token').value = s.githubToken || '';
  document.getElementById('set-gh-owner').value = s.githubOwner || '';
  document.getElementById('set-gh-repo').value = s.githubRepo || '';
  document.getElementById('set-gh-branch').value = s.githubBranch || 'main';
  document.getElementById('set-repo-url').value =
    s.githubOwner && s.githubRepo ? `${s.githubOwner}/${s.githubRepo}` : '';
  document.getElementById('set-cf-handle').value = s.cfHandle || '';
  document.getElementById('set-repo-layout').value =
    s.repoLayout || 'solutions_category_file';
  document.getElementById('set-auto-push').checked = s.autoPushEnabled !== false;
  document.getElementById('set-only-ac').checked = s.autoPushOnlyAC !== false;
  document.getElementById('set-auto-sync-index').checked = s.autoSyncIndexOnPush !== false;

  const savedWrap = document.getElementById('saved-repos-wrap');
  const savedList = document.getElementById('saved-repos-list');
  const savedRepos = Array.isArray(s.savedRepos) ? s.savedRepos : [];
  savedList.innerHTML = '';
  if (savedRepos.length > 0) {
    savedWrap.classList.remove('hidden');
    for (const r of savedRepos) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isCurrent = r.owner === s.githubOwner && r.repo === s.githubRepo;
      btn.className = `cat-pill-edit selectable ${isCurrent ? 'selected' : ''}`;
      btn.textContent = `${r.fullName} (${r.isPrivate ? 'Private' : 'Public'})`;
      btn.addEventListener('click', async () => {
        const res = await sendMessage('SAVE_SETTINGS', {
          githubOwner: r.owner,
          githubRepo: r.repo,
          githubBranch: r.branch || 'main',
        });
        if (res.ok) {
          state.settings = res.settings;
          renderStatsAndSubtitle();
          renderSettings();
          showAlert(`Switched active repository to ${r.fullName}.`, 'success');
        }
      });
      savedList.appendChild(btn);
    }
  } else {
    savedWrap.classList.add('hidden');
  }

  const chips = document.getElementById('settings-cat-chips');
  chips.innerHTML = '';
  for (const cat of s.customCategories || []) {
    const pill = document.createElement('span');
    pill.className = 'cat-pill-edit';
    const label = document.createElement('span');
    label.textContent = cat;
    const rem = document.createElement('button');
    rem.type = 'button';
    rem.className = 'cat-pill-remove';
    rem.textContent = '×';
    rem.title = 'Remove category';
    rem.addEventListener('click', async () => {
      const next = (state.settings.customCategories || []).filter((c) => c !== cat);
      const res = await sendMessage('SAVE_SETTINGS', { customCategories: next });
      if (res.ok) {
        state.settings = res.settings;
        renderSettings();
      }
    });
    pill.appendChild(label);
    pill.appendChild(rem);
    chips.appendChild(pill);
  }
}

// Edit Modal
function openEditModal(key) {
  const p = state.problems[key];
  if (!p) return;
  editingKey = key;
  editingCustomCats = [...(p.customCategories || [])];

  document.getElementById('edit-modal-title').textContent = `Edit ${p.key} — ${p.title}`;
  document.getElementById('edit-status').value = p.status || SOLVE_STATUS.UNSOLVED;
  document.getElementById('edit-favorite').checked = Boolean(p.favorite);
  document.getElementById('edit-notes').value = p.notes || '';

  const rebuildPrimary = () => {
    const sel = document.getElementById('edit-primary-cat');
    const currentPrim = resolvePrimaryCategory({ ...p, customCategories: editingCustomCats });
    const candidates = [
      ...new Set([
        ...editingCustomCats,
        ...(p.tags || []),
        ...(state.settings.customCategories || []),
        'uncategorized',
      ]),
    ];
    sel.innerHTML = '';
    for (const c of candidates) {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      if (c === (p.primaryCategory || currentPrim)) opt.selected = true;
      sel.appendChild(opt);
    }
  };

  const renderEditCats = () => {
    const wrap = document.getElementById('edit-cat-chips');
    wrap.innerHTML = '';
    const all = [
      ...new Set([
        ...(state.settings.customCategories || []),
        ...editingCustomCats,
      ]),
    ];
    for (const cat of all) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-pill-edit selectable ${editingCustomCats.includes(cat) ? 'selected' : ''}`;
      btn.textContent = cat;
      btn.addEventListener('click', () => {
        if (editingCustomCats.includes(cat)) {
          editingCustomCats = editingCustomCats.filter((c) => c !== cat);
        } else {
          editingCustomCats = [...editingCustomCats, cat];
        }
        renderEditCats();
        rebuildPrimary();
      });
      wrap.appendChild(btn);
    }
  };

  renderEditCats();
  rebuildPrimary();
  document.getElementById('edit-modal').classList.remove('hidden');
}

function closeEditModal() {
  document.getElementById('edit-modal').classList.add('hidden');
  editingKey = null;
}

document.getElementById('edit-modal-close').addEventListener('click', closeEditModal);
document.querySelector('#edit-modal .modal-backdrop').addEventListener('click', closeEditModal);

document.getElementById('edit-save-btn').addEventListener('click', async () => {
  if (!editingKey) return;
  const res = await sendMessage('SAVE_PROBLEM_META', {
    key: editingKey,
    patch: {
      status: document.getElementById('edit-status').value,
      favorite: document.getElementById('edit-favorite').checked,
      primaryCategory: document.getElementById('edit-primary-cat').value,
      customCategories: editingCustomCats,
      notes: document.getElementById('edit-notes').value,
    },
  });
  if (res.ok && res.problem) {
    state.problems[editingKey] = res.problem;
    closeEditModal();
    renderStatsAndSubtitle();
    renderCategorySidebar();
    renderLibraryTable();
    showAlert(`Updated ${res.problem.key}.`, 'success');
  }
});

document.getElementById('edit-push-btn').addEventListener('click', async (e) => {
  if (!editingKey) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Pushing...';
  try {
    const saveRes = await sendMessage('SAVE_PROBLEM_META', {
      key: editingKey,
      patch: {
        status: document.getElementById('edit-status').value,
        favorite: document.getElementById('edit-favorite').checked,
        primaryCategory: document.getElementById('edit-primary-cat').value,
        customCategories: editingCustomCats,
        notes: document.getElementById('edit-notes').value,
      },
    });
    const problem = saveRes.problem || state.problems[editingKey];
    const pushRes = await sendMessage('PUSH_SUBMISSION', {
      problemMeta: problem,
      submission: problem.lastSubmission
        ? {
            ...problem.lastSubmission,
            verdictLabel:
              problem.lastSubmission.verdictLabel ||
              formatVerdictLabel(problem.lastSubmission.verdict),
          }
        : null,
      forcePush: true,
    });
    if (!pushRes.ok) throw new Error(pushRes.error);
    await loadAll();
    closeEditModal();
    showAlert(`Pushed ${problem.key} metadata & README to GitHub.`, 'success');
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Push to GitHub';
  }
});

document.getElementById('edit-delete-btn').addEventListener('click', async () => {
  if (!editingKey) return;
  const res = await sendMessage('DELETE_PROBLEM', { key: editingKey });
  if (res.ok) {
    state.problems = res.problems || {};
    closeEditModal();
    renderStatsAndSubtitle();
    renderCategorySidebar();
    renderLibraryTable();
    showAlert('Removed question from local library.', 'info');
  }
});

// Add Question Modal
function openAddModal() {
  const catSel = document.getElementById('add-q-cat');
  catSel.innerHTML = '';
  for (const cat of [...(state.settings.customCategories || []), 'uncategorized']) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    catSel.appendChild(opt);
  }
  document.getElementById('add-q-input').value = '';
  document.getElementById('add-q-title').value = '';
  document.getElementById('add-q-fav').checked = false;
  document.getElementById('add-modal').classList.remove('hidden');
}

function closeAddModal() {
  document.getElementById('add-modal').classList.add('hidden');
}

document.getElementById('add-question-open-btn').addEventListener('click', openAddModal);
document.getElementById('add-modal-close').addEventListener('click', closeAddModal);
document.querySelector('#add-modal .modal-backdrop').addEventListener('click', closeAddModal);

document.getElementById('add-q-save-btn').addEventListener('click', async () => {
  const raw = document.getElementById('add-q-input').value.trim();
  if (!raw) return;

  let contestId = '';
  let index = '';
  let isGym = false;

  if (raw.startsWith('http')) {
    const parsed = parseCodeforcesUrl(raw);
    contestId = parsed.contestId || '';
    index = parsed.index || '';
    isGym = Boolean(parsed.isGym);
  } else {
    const m = raw.match(/^(?:gym-)?(\d+)([A-Za-z0-9]+)$/i);
    if (m) {
      contestId = m[1];
      index = m[2].toUpperCase();
      isGym = raw.toLowerCase().startsWith('gym-');
    }
  }

  const key = getProblemKey(contestId, index, isGym);
  if (!key) {
    showAlert('Enter a valid Codeforces URL or ID like 1985A.', 'error');
    return;
  }

  const title = document.getElementById('add-q-title').value.trim() || key;
  const cat = document.getElementById('add-q-cat').value;
  const res = await sendMessage('SAVE_PROBLEM_META', {
    key,
    patch: {
      contestId,
      index,
      isGym,
      title,
      url: buildProblemUrl(contestId, index, isGym),
      status: document.getElementById('add-q-status').value,
      favorite: document.getElementById('add-q-fav').checked,
      primaryCategory: cat,
      customCategories: cat && cat !== 'uncategorized' ? [cat] : [],
    },
  });

  if (res.ok && res.problem) {
    state.problems[key] = res.problem;
    closeAddModal();
    renderStatsAndSubtitle();
    renderCategorySidebar();
    renderLibraryTable();
    showAlert(`Added ${key} to library.`, 'success');
  }
});

// Settings Handlers
document.getElementById('verify-token-btn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const token = document.getElementById('set-gh-token').value.trim();
  const statusEl = document.getElementById('token-verify-status');
  btn.disabled = true;
  statusEl.textContent = 'Verifying token...';
  try {
    const res = await sendMessage('VERIFY_GITHUB_TOKEN', { token });
    if (!res.ok) throw new Error(res.error);
    const hasRepoScope =
      !Array.isArray(res.user.scopes) ||
      res.user.scopes.includes('repo') ||
      res.user.scopes.includes('public_repo');
    statusEl.textContent = hasRepoScope
      ? `Verified as @${res.user.login} (${res.repos.length} repos loaded)`
      : `Verified as @${res.user.login}, but token is missing "repo" scope! Generate a new Classic PAT with "repo" checked.`;

    const repoSel = document.getElementById('set-repo-select');
    repoSel.innerHTML = '<option value="">-- Choose a repository --</option>';
    for (const r of res.repos) {
      const opt = document.createElement('option');
      opt.value = JSON.stringify({
        owner: r.owner,
        repo: r.name,
        branch: r.defaultBranch,
      });
      opt.textContent = `${r.fullName}${r.private ? ' (private)' : ''}`;
      if (
        r.owner === state.settings.githubOwner &&
        r.name === state.settings.githubRepo
      ) {
        opt.selected = true;
      }
      repoSel.appendChild(opt);
    }
    if (!document.getElementById('set-gh-owner').value) {
      document.getElementById('set-gh-owner').value = res.user.login;
    }
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('set-repo-select').addEventListener('change', (e) => {
  if (!e.target.value) return;
  try {
    const picked = JSON.parse(e.target.value);
    document.getElementById('set-gh-owner').value = picked.owner;
    document.getElementById('set-gh-repo').value = picked.repo;
    document.getElementById('set-gh-branch').value = picked.branch || 'main';
    document.getElementById('set-repo-url').value = `${picked.owner}/${picked.repo}`;
  } catch {
    // ignore
  }
});

document.getElementById('set-repo-url').addEventListener('input', (e) => {
  const parsed = parseGitHubRepoInput(e.target.value);
  if (parsed) {
    document.getElementById('set-gh-owner').value = parsed.owner;
    document.getElementById('set-gh-repo').value = parsed.repo;
  }
});

document.getElementById('connect-repo-btn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const statusEl = document.getElementById('repo-connect-status');
  const rawInput = document.getElementById('set-repo-url').value.trim();
  const parsed = parseGitHubRepoInput(rawInput);

  const owner = parsed?.owner || document.getElementById('set-gh-owner').value.trim();
  const repo = parsed?.repo || document.getElementById('set-gh-repo').value.trim();
  const branch = document.getElementById('set-gh-branch').value.trim() || 'main';
  const token = document.getElementById('set-gh-token').value.trim();

  btn.disabled = true;
  btn.textContent = 'Connecting...';
  statusEl.textContent = 'Testing permissions & checking repository...';

  try {
    const res = await sendMessage('TEST_AND_CONNECT_REPO', {
      token,
      owner,
      repo,
      branch,
    });
    if (!res.ok) throw new Error(res.error);
    state.settings = res.settings;
    renderStatsAndSubtitle();
    renderSettings();
    const visibility = res.result.isPrivate ? 'Private' : 'Public';
    const initNote = res.result.initialized
      ? ' Empty repository initialized with README.md & index.json!'
      : '';
    statusEl.textContent = `Connected to ${res.result.owner}/${res.result.repo} (${visibility}, branch: ${res.result.branch}).${initNote}`;
    showAlert(statusEl.textContent, 'success');
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Connect & Initialize';
  }
});

document.getElementById('create-repo-btn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const token = document.getElementById('set-gh-token').value.trim();
  const name = document.getElementById('new-repo-name').value.trim();
  const isPrivate = document.getElementById('new-repo-visibility').value === 'private';
  btn.disabled = true;
  try {
    const res = await sendMessage('CREATE_GITHUB_REPO', { token, name, isPrivate });
    if (!res.ok) throw new Error(res.error);
    document.getElementById('set-gh-owner').value = res.repo.owner;
    document.getElementById('set-gh-repo').value = res.repo.name;
    document.getElementById('set-gh-branch').value = res.repo.defaultBranch || 'main';
    await saveSettingsFromForm();
    showAlert(`Created repository ${res.repo.fullName} and connected!`, 'success');
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

async function saveSettingsFromForm() {
  const payload = {
    githubToken: document.getElementById('set-gh-token').value.trim(),
    githubOwner: document.getElementById('set-gh-owner').value.trim(),
    githubRepo: document.getElementById('set-gh-repo').value.trim(),
    githubBranch: document.getElementById('set-gh-branch').value.trim() || 'main',
    cfHandle: document.getElementById('set-cf-handle').value.trim(),
    repoLayout: document.getElementById('set-repo-layout').value,
    autoPushEnabled: document.getElementById('set-auto-push').checked,
    autoPushOnlyAC: document.getElementById('set-only-ac').checked,
    autoSyncIndexOnPush: document.getElementById('set-auto-sync-index').checked,
  };
  const res = await sendMessage('SAVE_SETTINGS', payload);
  if (res.ok) {
    state.settings = res.settings;
    renderStatsAndSubtitle();
    showAlert('Settings saved.', 'success');
  }
}

document.getElementById('save-settings-btn').addEventListener('click', saveSettingsFromForm);

document.getElementById('add-cat-btn').addEventListener('click', async () => {
  const input = document.getElementById('new-cat-input');
  const val = input.value.trim();
  if (!val) return;
  const res = await sendMessage('ADD_CUSTOM_CATEGORY', { category: val });
  if (res.ok) {
    state.settings.customCategories = res.categories;
    input.value = '';
    renderSettings();
  }
});

async function runSyncCfHistory(btn) {
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Syncing...';
  try {
    const handleInput = document.getElementById('set-cf-handle')?.value?.trim();
    if (handleInput && handleInput !== state.settings.cfHandle) {
      await sendMessage('SAVE_SETTINGS', { cfHandle: handleInput });
    }
    const res = await sendMessage('SYNC_CF_HISTORY', {
      handle: handleInput || state.settings.cfHandle,
      count: 300,
    });
    if (!res.ok) throw new Error(res.error);
    await loadAll();
    showAlert(
      `Imported ${res.imported} new and updated ${res.updated} existing problems from Codeforces.`,
      'success',
    );
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

document.getElementById('dash-sync-cf-btn').addEventListener('click', (e) => {
  runSyncCfHistory(e.currentTarget);
});
document.getElementById('settings-sync-cf-btn').addEventListener('click', (e) => {
  runSyncCfHistory(e.currentTarget);
});

document.getElementById('dash-sync-gh-btn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Syncing...';
  try {
    const res = await sendMessage('SYNC_INDEX_TO_GITHUB');
    if (!res.ok) throw new Error(res.error);
    await loadAll();
    showAlert('Synced README.md & index.json to GitHub!', 'success');
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sync Index to GitHub';
  }
});

// Backup export / import
document.getElementById('export-btn').addEventListener('click', async () => {
  const res = await sendMessage('EXPORT_LIBRARY');
  if (!res.ok) return;
  const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cf-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const snapshot = JSON.parse(text);
    const res = await sendMessage('IMPORT_LIBRARY', { snapshot });
    if (!res.ok) throw new Error(res.error);
    await loadAll();
    showAlert('Imported library backup successfully.', 'success');
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    e.target.value = '';
  }
});

// Filter listeners
['lib-search', 'lib-status-filter', 'lib-rating-filter', 'lib-sort'].forEach((id) => {
  const el = document.getElementById(id);
  el.addEventListener(id === 'lib-search' ? 'input' : 'change', renderLibraryTable);
});

async function loadAll() {
  const res = await sendMessage('GET_STATE');
  if (!res.ok) {
    showAlert(res.error || 'Failed to load extension state', 'error');
    return;
  }
  state = res;
  renderStatsAndSubtitle();
  renderCategorySidebar();
  renderLibraryTable();
  renderHistory();
  renderSettings();
}

const params = new URLSearchParams(window.location.search);
if (params.get('tab')) {
  switchTab(params.get('tab'));
}

loadAll();
