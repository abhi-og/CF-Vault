(async () => {
  const utils = await import(chrome.runtime.getURL('src/shared/utils.js'));
  const {
    SOLVE_STATUS,
    STATUS_LABELS,
    buildProblemUrl,
    formatVerdictLabel,
    getProblemKey,
    isAcceptedVerdict,
    parseCodeforcesUrl,
    resolvePrimaryCategory,
  } = utils;

  function sendMessage(type, payload = {}) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type, payload }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || { ok: false, error: 'No response' });
      });
    });
  }

  function getToastContainer() {
    let container = document.getElementById('cfv-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'cfv-toast-container';
      container.className = 'cfv-toast-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast({ title, message, type = 'info', linkUrl = '', linkText = '', duration = 5000 }) {
    const container = getToastContainer();
    const toast = document.createElement('div');
    toast.className = `cfv-toast ${type}`;

    const titleEl = document.createElement('div');
    titleEl.className = 'cfv-toast-title';
    titleEl.textContent = title;
    toast.appendChild(titleEl);

    if (message) {
      const msgEl = document.createElement('div');
      msgEl.textContent = message;
      toast.appendChild(msgEl);
    }

    if (linkUrl) {
      const link = document.createElement('a');
      link.href = linkUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = linkText || 'View on GitHub';
      toast.appendChild(link);
    }

    container.appendChild(toast);
    if (duration > 0) {
      setTimeout(() => {
        toast.remove();
      }, duration);
    }
    return toast;
  }

  function getLoggedInHandle() {
    const profileLink = document.querySelector(
      '.lang-chooser a[href^="/profile/"], .header a[href^="/profile/"]',
    );
    return profileLink?.textContent?.trim() || '';
  }

  async function syncHandleIfNeeded(settings) {
    const handle = getLoggedInHandle();
    if (handle && !settings?.cfHandle) {
      await sendMessage('SAVE_SETTINGS', { cfHandle: handle });
    }
    return handle || settings?.cfHandle || '';
  }

  function extractProblemMetaFromDocument(doc, fallbackInfo = {}) {
    const titleRaw = doc.querySelector('.problem-statement .header .title')?.textContent?.trim() || '';
    const title = titleRaw.replace(/^[A-Za-z0-9]+\.\s*/, '').trim() || fallbackInfo.key || '';

    let rating = null;
    const tags = [];
    doc.querySelectorAll('.tag-box').forEach((el) => {
      const txt = el.textContent.trim();
      const ratingMatch = txt.match(/^\*(\d+)$/);
      if (ratingMatch || el.getAttribute('title') === 'Difficulty') {
        if (ratingMatch) {
          rating = parseInt(ratingMatch[1], 10);
        }
      } else if (txt) {
        tags.push(txt.toLowerCase());
      }
    });

    return {
      title,
      rating,
      tags,
    };
  }

  async function fetchProblemDetails(contestId, index, isGym) {
    const url = buildProblemUrl(contestId, index, isGym);
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) return null;
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return extractProblemMetaFromDocument(doc, {
        key: getProblemKey(contestId, index, isGym),
      });
    } catch {
      return null;
    }
  }

  function parseMemoryToBytes(text) {
    if (!text) return null;
    const m = text.match(/(\d+)\s*(KB|MB|B)/i);
    if (!m) return null;
    const val = parseInt(m[1], 10);
    const unit = m[2].toUpperCase();
    if (unit === 'MB') return val * 1024 * 1024;
    if (unit === 'KB') return val * 1024;
    return val;
  }

  function parseTimeToMs(text) {
    if (!text) return null;
    const m = text.match(/(\d+)\s*ms/i);
    return m ? parseInt(m[1], 10) : null;
  }

  async function fetchSubmissionFromPage(contestId, submissionId, isGym = false) {
    const base = isGym ? 'gym' : 'contest';
    const submissionUrl = `https://codeforces.com/${base}/${contestId}/submission/${submissionId}`;
    const res = await fetch(submissionUrl, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`Unable to fetch submission page (${res.status})`);
    }
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const codeEl = doc.querySelector('#program-source-text');
    const sourceCode = codeEl ? codeEl.textContent : '';

    // Parse info table from submission page
    const row = doc.querySelector('.datatable table tr:nth-child(2)');
    const cells = row ? [...row.querySelectorAll('td')] : [];
    const problemAnchor = row?.querySelector('a[href*="/problem/"]');
    const parsedProb = problemAnchor ? parseCodeforcesUrl(problemAnchor.href) : {};
    const language = cells[4]?.textContent?.trim() || '';
    const verdictText = cells[5]?.textContent?.trim() || '';
    const timeConsumedMillis = parseTimeToMs(cells[6]?.textContent?.trim() || '');
    const memoryConsumedBytes = parseMemoryToBytes(cells[7]?.textContent?.trim() || '');

    return {
      sourceCode,
      submissionUrl,
      language,
      verdictText,
      timeConsumedMillis,
      memoryConsumedBytes,
      problemParsed: parsedProb,
      problemTitle: problemAnchor?.textContent?.trim() || '',
    };
  }

  function hookSubmitForm(pageInfo) {
    const attach = (form) => {
      if (form.dataset.cfvHooked) return;
      form.dataset.cfvHooked = '1';
      form.addEventListener('submit', () => {
        try {
          const indexInput =
            form.querySelector('select[name="submittedProblemIndex"], input[name="submittedProblemIndex"]');
          const codeInput =
            form.querySelector('input[name="submittedProblemCode"]');
          const langSelect = form.querySelector('select[name="programTypeId"]');
          const textarea = form.querySelector('#sourceCodeTextarea, textarea[name="source"]');

          let contestId = pageInfo.contestId || '';
          let index = pageInfo.index || indexInput?.value || '';
          if (!contestId && codeInput?.value) {
            const m = codeInput.value.trim().match(/^(\d+)([A-Za-z0-9]+)$/);
            if (m) {
              contestId = m[1];
              index = m[2];
            }
          }
          const key = getProblemKey(contestId, index, pageInfo.isGym);
          const sourceCode = textarea?.value || '';
          const language = langSelect?.selectedOptions?.[0]?.textContent?.trim() || '';
          if (key && sourceCode.trim()) {
            sendMessage('CACHE_SUBMITTED_SOURCE', {
              problemKey: key,
              sourceCode,
              language,
            });
          }
        } catch {
          // Ignore form hook errors
        }
      });
    };

    document.querySelectorAll('form.submit-form, form[action*="submit"]').forEach(attach);
  }

  // -------------------- PROBLEM PAGE UI --------------------
  async function initProblemPage(pageInfo, state) {
    hookSubmitForm(pageInfo);

    const statementEl = document.querySelector('.problem-statement');
    if (!statementEl || document.getElementById('cfv-problem-bar')) return;

    const key = pageInfo.problemKey;
    const domMeta = extractProblemMetaFromDocument(document, { key });
    const existing = state.problems[key] || null;
    const settings = state.settings;

    let currentProblem = {
      key,
      contestId: pageInfo.contestId,
      index: pageInfo.index,
      isGym: pageInfo.isGym,
      title: domMeta.title || existing?.title || key,
      url: buildProblemUrl(pageInfo.contestId, pageInfo.index, pageInfo.isGym),
      rating: domMeta.rating ?? existing?.rating ?? null,
      tags: domMeta.tags.length ? domMeta.tags : existing?.tags || [],
      customCategories: existing?.customCategories || [],
      primaryCategory:
        existing?.primaryCategory ||
        resolvePrimaryCategory({
          customCategories: existing?.customCategories || [],
          tags: domMeta.tags.length ? domMeta.tags : existing?.tags || [],
        }),
      status: existing?.status || SOLVE_STATUS.UNSOLVED,
      favorite: Boolean(existing?.favorite),
      notes: existing?.notes || '',
      githubUrl: existing?.githubUrl || '',
    };

    // Sync title/tags/rating if problem already exists or keep clean
    if (existing) {
      await sendMessage('SAVE_PROBLEM_META', {
        key,
        patch: {
          title: currentProblem.title,
          rating: currentProblem.rating,
          tags: currentProblem.tags,
          url: currentProblem.url,
        },
      });
    }

    // Build top bar
    const bar = document.createElement('div');
    bar.id = 'cfv-problem-bar';
    bar.className = 'cfv-problem-bar';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'cfv-bar-group';

    const brand = document.createElement('span');
    brand.className = 'cfv-brand';
    brand.textContent = 'CF Vault';
    leftGroup.appendChild(brand);

    const statusGroup = document.createElement('div');
    statusGroup.className = 'cfv-status-group';
    const statusButtons = new Map();

    const updateStatusUI = (status) => {
      for (const [s, btn] of statusButtons.entries()) {
        btn.classList.toggle('active', s === status);
      }
    };

    for (const statusKey of [
      SOLVE_STATUS.UNSOLVED,
      SOLVE_STATUS.ATTEMPTED,
      SOLVE_STATUS.SOLVED,
      SOLVE_STATUS.REVIEW,
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cfv-status-btn';
      btn.dataset.status = statusKey;
      btn.textContent = STATUS_LABELS[statusKey];
      btn.addEventListener('click', async () => {
        currentProblem.status = statusKey;
        updateStatusUI(statusKey);
        await persistProblemPatch({ status: statusKey });
      });
      statusButtons.set(statusKey, btn);
      statusGroup.appendChild(btn);
    }
    updateStatusUI(currentProblem.status);
    leftGroup.appendChild(statusGroup);

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'cfv-btn cfv-btn-fav';
    const updateFavUI = () => {
      favBtn.classList.toggle('active', Boolean(currentProblem.favorite));
      favBtn.textContent = currentProblem.favorite ? '★ Favourited' : '☆ Favourite';
    };
    updateFavUI();
    favBtn.addEventListener('click', async () => {
      currentProblem.favorite = !currentProblem.favorite;
      updateFavUI();
      await persistProblemPatch({ favorite: currentProblem.favorite });
    });
    leftGroup.appendChild(favBtn);

    const rightGroup = document.createElement('div');
    rightGroup.className = 'cfv-bar-group';

    const pushBtn = document.createElement('button');
    pushBtn.type = 'button';
    pushBtn.className = 'cfv-btn cfv-btn-primary';
    pushBtn.textContent = currentProblem.githubUrl ? 'Re-Push GitHub' : 'Push to GitHub';

    const githubLink = document.createElement('a');
    githubLink.className = 'cfv-btn';
    githubLink.target = '_blank';
    githubLink.rel = 'noopener noreferrer';
    githubLink.textContent = 'GitHub ↗';
    githubLink.style.display = currentProblem.githubUrl ? 'inline-flex' : 'none';
    if (currentProblem.githubUrl) githubLink.href = currentProblem.githubUrl;

    const libraryBtn = document.createElement('button');
    libraryBtn.type = 'button';
    libraryBtn.className = 'cfv-btn';
    libraryBtn.textContent = 'Library';
    libraryBtn.addEventListener('click', () => {
      sendMessage('OPEN_DASHBOARD');
    });

    pushBtn.addEventListener('click', async () => {
      pushBtn.disabled = true;
      const origText = pushBtn.textContent;
      pushBtn.textContent = 'Pushing...';
      try {
        await persistProblemPatch({});
        const handle = await syncHandleIfNeeded(settings);
        let submissionPayload = null;

        if (handle) {
          const latestRes = await sendMessage('FETCH_LATEST_CF_SUBMISSION', {
            handle,
            contestId: currentProblem.contestId,
            index: currentProblem.index,
          });
          if (latestRes.ok && latestRes.submission) {
            const sub = latestRes.submission;
            let sourceCode = '';
            try {
              const fetched = await fetchSubmissionFromPage(
                currentProblem.contestId,
                sub.id,
                currentProblem.isGym,
              );
              sourceCode = fetched.sourceCode;
            } catch {
              const cachedRes = await sendMessage('GET_CACHED_SUBMITTED_SOURCE', {
                problemKey: key,
              });
              sourceCode = cachedRes?.cached?.sourceCode || '';
            }
            submissionPayload = {
              id: String(sub.id),
              verdict: sub.verdict || '',
              verdictLabel: formatVerdictLabel(sub.verdict),
              language: sub.programmingLanguage || '',
              timeConsumedMillis: sub.timeConsumedMillis ?? null,
              memoryConsumedBytes: sub.memoryConsumedBytes ?? null,
              submissionUrl: `https://codeforces.com/${currentProblem.isGym ? 'gym' : 'contest'}/${currentProblem.contestId}/submission/${sub.id}`,
              submittedAt: sub.creationTimeSeconds
                ? new Date(sub.creationTimeSeconds * 1000).toISOString()
                : new Date().toISOString(),
              sourceCode,
            };
          }
        }

        const pushRes = await sendMessage('PUSH_SUBMISSION', {
          problemMeta: currentProblem,
          submission: submissionPayload,
          forcePush: true,
        });

        if (!pushRes.ok) {
          throw new Error(pushRes.error || 'Failed to push');
        }

        currentProblem = pushRes.problem || currentProblem;
        updateStatusUI(currentProblem.status);
        if (currentProblem.githubUrl) {
          githubLink.href = currentProblem.githubUrl;
          githubLink.style.display = 'inline-flex';
        }
        pushBtn.textContent = 'Re-Push GitHub';
        showToast({
          title: `Pushed ${key} to GitHub`,
          message: pushRes.solutionPath
            ? `Saved ${pushRes.solutionPath}`
            : 'Synced problem README & library index',
          type: 'success',
          linkUrl: pushRes.githubUrl || pushRes.commitUrl,
        });
      } catch (err) {
        pushBtn.textContent = origText;
        showToast({
          title: `Push failed for ${key}`,
          message: err.message,
          type: 'error',
        });
      } finally {
        pushBtn.disabled = false;
      }
    });

    rightGroup.appendChild(pushBtn);
    rightGroup.appendChild(githubLink);
    rightGroup.appendChild(libraryBtn);
    bar.appendChild(leftGroup);
    bar.appendChild(rightGroup);

    statementEl.parentNode.insertBefore(bar, statementEl);

    // Sidebar card for Categories & Notes
    const sidebar = document.getElementById('sidebar');
    let saveHintEl = null;

    async function persistProblemPatch(patch) {
      const fullPatch = {
        contestId: currentProblem.contestId,
        index: currentProblem.index,
        isGym: currentProblem.isGym,
        title: currentProblem.title,
        url: currentProblem.url,
        rating: currentProblem.rating,
        tags: currentProblem.tags,
        customCategories: currentProblem.customCategories,
        primaryCategory: currentProblem.primaryCategory,
        status: currentProblem.status,
        favorite: currentProblem.favorite,
        notes: currentProblem.notes,
        ...patch,
      };
      const res = await sendMessage('SAVE_PROBLEM_META', {
        key,
        patch: fullPatch,
      });
      if (res.ok && res.problem) {
        currentProblem = { ...currentProblem, ...res.problem };
      }
      if (saveHintEl) {
        saveHintEl.textContent = 'Saved';
        setTimeout(() => {
          if (saveHintEl) saveHintEl.textContent = '';
        }, 1600);
      }
    }

    if (sidebar) {
      const sidebox = document.createElement('div');
      sidebox.className = 'roundbox sidebox borderTopRound cfv-sidebar-box';

      const caption = document.createElement('div');
      caption.className = 'caption titled';
      caption.textContent = '→ CF Vault Categories & Notes';
      sidebox.appendChild(caption);

      const body = document.createElement('div');
      body.className = 'cfv-sidebar-body';

      // Primary Category Folder selector
      const primaryWrap = document.createElement('div');
      const primaryLabel = document.createElement('div');
      primaryLabel.className = 'cfv-field-label';
      primaryLabel.textContent = 'GitHub Folder Category';
      primaryWrap.appendChild(primaryLabel);

      const primarySelect = document.createElement('select');
      primarySelect.className = 'cfv-select';

      const rebuildPrimaryOptions = (allCustomCats) => {
        const candidates = [
          ...new Set([
            ...currentProblem.customCategories,
            ...currentProblem.tags,
            ...allCustomCats,
            'uncategorized',
          ]),
        ];
        primarySelect.innerHTML = '';
        for (const cat of candidates) {
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = cat;
          if (cat === currentProblem.primaryCategory) {
            opt.selected = true;
          }
          primarySelect.appendChild(opt);
        }
      };
      rebuildPrimaryOptions(settings.customCategories || []);

      primarySelect.addEventListener('change', async () => {
        currentProblem.primaryCategory = primarySelect.value;
        await persistProblemPatch({ primaryCategory: currentProblem.primaryCategory });
      });
      primaryWrap.appendChild(primarySelect);
      body.appendChild(primaryWrap);

      // Custom Categories chips
      const catWrap = document.createElement('div');
      const catLabel = document.createElement('div');
      catLabel.className = 'cfv-field-label';
      catLabel.textContent = 'Custom Categories';
      catWrap.appendChild(catLabel);

      const chipsEl = document.createElement('div');
      chipsEl.className = 'cfv-chips';

      let availableCategories = [...(settings.customCategories || [])];
      const renderChips = () => {
        chipsEl.innerHTML = '';
        const merged = [...new Set([...availableCategories, ...currentProblem.customCategories])];
        for (const cat of merged) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'cfv-chip';
          const isSelected = currentProblem.customCategories.includes(cat);
          if (isSelected) chip.classList.add('active');
          chip.textContent = cat;
          chip.addEventListener('click', async () => {
            if (currentProblem.customCategories.includes(cat)) {
              currentProblem.customCategories = currentProblem.customCategories.filter(
                (c) => c !== cat,
              );
            } else {
              currentProblem.customCategories = [...currentProblem.customCategories, cat];
              if (!currentProblem.primaryCategory || currentProblem.primaryCategory === 'uncategorized') {
                currentProblem.primaryCategory = cat;
              }
            }
            renderChips();
            rebuildPrimaryOptions(availableCategories);
            await persistProblemPatch({
              customCategories: currentProblem.customCategories,
              primaryCategory: currentProblem.primaryCategory,
            });
          });
          chipsEl.appendChild(chip);
        }
      };
      renderChips();
      catWrap.appendChild(chipsEl);

      const addRow = document.createElement('div');
      addRow.className = 'cfv-add-cat-row';
      const addInput = document.createElement('input');
      addInput.type = 'text';
      addInput.className = 'cfv-input';
      addInput.placeholder = 'New category...';
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'cfv-btn';
      addBtn.textContent = '+';
      const handleAddCategory = async () => {
        const val = addInput.value.trim();
        if (!val) return;
        const res = await sendMessage('ADD_CUSTOM_CATEGORY', { category: val });
        if (res.ok && Array.isArray(res.categories)) {
          availableCategories = res.categories;
        }
        if (!currentProblem.customCategories.includes(val)) {
          currentProblem.customCategories = [...currentProblem.customCategories, val];
        }
        currentProblem.primaryCategory = val;
        addInput.value = '';
        renderChips();
        rebuildPrimaryOptions(availableCategories);
        await persistProblemPatch({
          customCategories: currentProblem.customCategories,
          primaryCategory: currentProblem.primaryCategory,
        });
      };
      addBtn.addEventListener('click', handleAddCategory);
      addInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleAddCategory();
        }
      });
      addRow.appendChild(addInput);
      addRow.appendChild(addBtn);
      catWrap.appendChild(addRow);
      body.appendChild(catWrap);

      // Personal Notes
      const notesWrap = document.createElement('div');
      const notesLabel = document.createElement('div');
      notesLabel.className = 'cfv-field-label';
      const labelTitle = document.createElement('span');
      labelTitle.textContent = 'Notes & Intuition';
      saveHintEl = document.createElement('span');
      saveHintEl.className = 'cfv-save-hint';
      notesLabel.appendChild(labelTitle);
      notesLabel.appendChild(saveHintEl);
      notesWrap.appendChild(notesLabel);

      const notesArea = document.createElement('textarea');
      notesArea.className = 'cfv-textarea';
      notesArea.placeholder = 'Key idea, time complexity, mistakes to avoid...';
      notesArea.value = currentProblem.notes || '';
      let noteTimer = null;
      notesArea.addEventListener('input', () => {
        currentProblem.notes = notesArea.value;
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => {
          persistProblemPatch({ notes: currentProblem.notes });
        }, 500);
      });
      notesWrap.appendChild(notesArea);
      body.appendChild(notesWrap);

      sidebox.appendChild(body);
      sidebar.insertBefore(sidebox, sidebar.firstChild);
    }
  }

  // -------------------- STATUS / MY SUBMISSIONS WATCHER --------------------
  function extractRowInfo(row) {
    const submissionId = row.getAttribute('data-submission-id') || '';
    if (!submissionId) return null;

    const author =
      row.querySelector('td.status-party-cell a[href^="/profile/"]')?.textContent?.trim() || '';
    const problemAnchor =
      row.querySelector('td[data-problemid] a') ||
      row.querySelector('td a[href*="/problem/"]');
    const parsedProb = problemAnchor ? parseCodeforcesUrl(problemAnchor.href) : {};
    const rawProbText = problemAnchor?.textContent?.trim() || '';
    const title = rawProbText.replace(/^[A-Za-z0-9]+\s*-\s*/, '').trim() || parsedProb.problemKey || '';

    const cells = [...row.querySelectorAll('td')];
    const language = cells[4]?.textContent?.trim() || '';
    const verdictCell = row.querySelector('td.status-verdict-cell');
    const waitingAttr = verdictCell?.getAttribute('waiting');
    let verdictText = '';
    if (verdictCell) {
      const clone = verdictCell.cloneNode(true);
      clone.querySelectorAll('.cfv-row-push-btn').forEach((el) => el.remove());
      verdictText = clone.textContent.trim();
    }
    const isWaiting =
      waitingAttr === 'true' ||
      /in queue|running|compiling|judging/i.test(verdictText);
    const isAC =
      Boolean(row.querySelector('.verdict-accepted')) ||
      isAcceptedVerdict(verdictText);

    const timeConsumedMillis = parseTimeToMs(
      row.querySelector('td.time-consumed-cell')?.textContent?.trim() || '',
    );
    const memoryConsumedBytes = parseMemoryToBytes(
      row.querySelector('td.memory-consumed-cell')?.textContent?.trim() || '',
    );
    const timeCellText = row.querySelector('td.status-small')?.textContent?.trim() || '';

    return {
      submissionId,
      author,
      problemKey: parsedProb.problemKey || '',
      contestId: parsedProb.contestId || '',
      index: parsedProb.index || '',
      isGym: Boolean(parsedProb.isGym),
      title,
      language,
      verdictCell,
      verdictText,
      isWaiting,
      isAC,
      timeConsumedMillis,
      memoryConsumedBytes,
      timeCellText,
    };
  }

  function isRowRecent(timeCellText) {
    if (!timeCellText) return false;
    // Codeforces status time format: "Dec/30/2026 00:39" or "2026-12-30 00:39:12"
    const parsed = Date.parse(timeCellText.replace(/\//g, ' '));
    if (Number.isNaN(parsed)) return false;
    // Allow timezone offset differences on Codeforces server time by checking <= 14 hours diff?
    // Better: Codeforces uses UTC+3 (MSK) by default unless user timezone is set, so we shouldn't rely solely on local clock diff!
    return true;
  }

  async function pushRowSubmission(info, isAuto = false) {
    if (!info.contestId || !info.index || !info.submissionId) return;

    const existingState = await sendMessage('GET_PROBLEM', { key: info.problemKey });
    const existingProblem = existingState?.problem || null;

    let fetchedSub = null;
    try {
      fetchedSub = await fetchSubmissionFromPage(
        info.contestId,
        info.submissionId,
        info.isGym,
      );
    } catch {
      // Fallback to cached source code from submit hook
      const cached = await sendMessage('GET_CACHED_SUBMITTED_SOURCE', {
        problemKey: info.problemKey,
      });
      if (cached?.cached?.sourceCode) {
        fetchedSub = {
          sourceCode: cached.cached.sourceCode,
          language: info.language || cached.cached.language,
          submissionUrl: `https://codeforces.com/${info.isGym ? 'gym' : 'contest'}/${info.contestId}/submission/${info.submissionId}`,
        };
      }
    }

    if (!fetchedSub?.sourceCode) {
      throw new Error('Could not read submission source code.');
    }

    let extraMeta = null;
    if (!existingProblem || !(existingProblem.tags || []).length) {
      extraMeta = await fetchProblemDetails(info.contestId, info.index, info.isGym);
    }

    const problemMeta = {
      key: info.problemKey,
      contestId: info.contestId,
      index: info.index,
      isGym: info.isGym,
      title: extraMeta?.title || existingProblem?.title || info.title || info.problemKey,
      url: buildProblemUrl(info.contestId, info.index, info.isGym),
      rating: extraMeta?.rating ?? existingProblem?.rating ?? null,
      tags: extraMeta?.tags?.length ? extraMeta.tags : existingProblem?.tags || [],
    };

    const verdictCode = info.isAC ? 'OK' : info.verdictText;
    const submission = {
      id: info.submissionId,
      verdict: verdictCode,
      verdictLabel: info.isAC ? 'Accepted' : info.verdictText,
      language: fetchedSub.language || info.language,
      timeConsumedMillis: fetchedSub.timeConsumedMillis ?? info.timeConsumedMillis,
      memoryConsumedBytes: fetchedSub.memoryConsumedBytes ?? info.memoryConsumedBytes,
      submissionUrl: fetchedSub.submissionUrl,
      submittedAt: new Date().toISOString(),
      sourceCode: fetchedSub.sourceCode,
    };

    const res = await sendMessage('PUSH_SUBMISSION', {
      problemMeta,
      submission,
      forcePush: !isAuto,
    });

    if (!res.ok) {
      throw new Error(res.error || 'GitHub push failed');
    }
    return res;
  }

  async function initStatusPage(pageInfo, state) {
    const table = document.querySelector('.status-frame-datatable');
    if (!table) return;

    const handle = await syncHandleIfNeeded(state.settings);
    const settings = state.settings;
    const pushedMap = state.pushedSubmissions || {};
    const activeAutoWatch = new Set();
    const processingAuto = new Set();

    const decorateAndCheckRow = async (row, isInitialScan) => {
      const info = extractRowInfo(row);
      if (!info || !info.problemKey) return;

      const isOwnRow =
        !handle ||
        !info.author ||
        info.author.toLowerCase() === handle.toLowerCase() ||
        pageInfo.subtype === 'my';

      if (!isOwnRow) return;

      // Add manual Push button to verdict cell
      if (info.verdictCell && !info.verdictCell.querySelector('.cfv-row-push-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const alreadyPushed = Boolean(pushedMap[info.submissionId]);
        btn.className = `cfv-row-push-btn ${alreadyPushed ? 'pushed' : ''}`;
        btn.textContent = alreadyPushed ? '✓ Pushed' : 'Push';
        btn.title = 'Push this submission to GitHub via CF Vault';
        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.disabled = true;
          btn.textContent = 'Pushing...';
          try {
            const latestInfo = extractRowInfo(row) || info;
            const res = await pushRowSubmission(latestInfo, false);
            btn.classList.add('pushed');
            btn.textContent = '✓ Pushed';
            pushedMap[info.submissionId] = { pushedAt: new Date().toISOString() };
            showToast({
              title: `Pushed ${latestInfo.problemKey}`,
              message: `${latestInfo.isAC ? 'Accepted' : latestInfo.verdictText} → ${res.folderPath}`,
              type: 'success',
              linkUrl: res.githubUrl || res.commitUrl,
            });
          } catch (err) {
            btn.textContent = 'Retry Push';
            showToast({
              title: 'Push failed',
              message: err.message,
              type: 'error',
            });
          } finally {
            btn.disabled = false;
          }
        });
        info.verdictCell.appendChild(btn);
      }

      // Check if we should auto-watch/auto-push this submission
      if (info.isWaiting) {
        activeAutoWatch.add(info.submissionId);
        return;
      }

      const isTopRow = row === table.querySelector('tr[data-submission-id]');
      const shouldAutoPush =
        settings.autoPushEnabled !== false &&
        !pushedMap[info.submissionId] &&
        !processingAuto.has(info.submissionId) &&
        (activeAutoWatch.has(info.submissionId) ||
          (isInitialScan && isTopRow && pageInfo.subtype === 'my' && isRowRecent(info.timeCellText)));

      if (!shouldAutoPush) return;

      processingAuto.add(info.submissionId);
      activeAutoWatch.delete(info.submissionId);

      // Always record solve/attempt status locally when a watched submission settles
      if (!info.isAC) {
        const existingProb = (await sendMessage('GET_PROBLEM', { key: info.problemKey }))?.problem;
        if (!existingProb || existingProb.status === SOLVE_STATUS.UNSOLVED) {
          await sendMessage('SAVE_PROBLEM_META', {
            key: info.problemKey,
            patch: {
              contestId: info.contestId,
              index: info.index,
              isGym: info.isGym,
              title: existingProb?.title || info.title,
              url: buildProblemUrl(info.contestId, info.index, info.isGym),
              status: SOLVE_STATUS.ATTEMPTED,
            },
          });
        }
        if (settings.autoPushOnlyAC !== false) {
          return;
        }
      }

      // Trigger auto-push!
      const pendingToast = showToast({
        title: `${info.isAC ? 'Accepted!' : info.verdictText} — ${info.problemKey}`,
        message: 'Pushing solution & library index to GitHub...',
        duration: 0,
      });

      try {
        const res = await pushRowSubmission(info, true);
        pendingToast.remove();
        if (!res.alreadyPushed) {
          pushedMap[info.submissionId] = { pushedAt: new Date().toISOString() };
          const btn = row.querySelector('.cfv-row-push-btn');
          if (btn) {
            btn.classList.add('pushed');
            btn.textContent = '✓ Pushed';
          }
          showToast({
            title: `Pushed ${info.problemKey} to GitHub`,
            message: `Saved to ${res.folderPath}`,
            type: 'success',
            linkUrl: res.githubUrl || res.commitUrl,
          });
        }
      } catch (err) {
        pendingToast.remove();
        showToast({
          title: `Auto-push failed (${info.problemKey})`,
          message: err.message,
          type: 'error',
        });
      }
    };

    const scanAllRows = (isInitialScan) => {
      table.querySelectorAll('tr[data-submission-id]').forEach((row) => {
        decorateAndCheckRow(row, isInitialScan);
      });
    };

    scanAllRows(true);

    const observer = new MutationObserver(() => {
      scanAllRows(false);
    });
    observer.observe(table, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['waiting', 'class'],
    });

    // Periodic safety check while any submission is in queue
    setInterval(() => {
      if (activeAutoWatch.size > 0) {
        scanAllRows(false);
      }
    }, 2000);
  }

  // -------------------- SUBMISSION DETAIL PAGE --------------------
  async function initSubmissionPage(pageInfo, state) {
    const codeEl = document.getElementById('program-source-text');
    if (!codeEl || document.getElementById('cfv-submission-bar')) return;

    const row = document.querySelector('.datatable table tr:nth-child(2)');
    const cells = row ? [...row.querySelectorAll('td')] : [];
    const problemAnchor = row?.querySelector('a[href*="/problem/"]');
    const parsedProb = problemAnchor ? parseCodeforcesUrl(problemAnchor.href) : {};
    const problemKey = parsedProb.problemKey;
    if (!problemKey) return;

    const existing = state.problems[problemKey] || null;
    const language = cells[4]?.textContent?.trim() || '';
    const verdictText = cells[5]?.textContent?.trim() || '';
    const isAC = Boolean(row?.querySelector('.verdict-accepted')) || isAcceptedVerdict(verdictText);

    const bar = document.createElement('div');
    bar.id = 'cfv-submission-bar';
    bar.className = 'cfv-submission-bar';

    const left = document.createElement('div');
    left.className = 'cfv-bar-group';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'cfv-brand';
    titleSpan.textContent = `CF Vault · ${problemKey}`;
    left.appendChild(titleSpan);

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `cfv-btn cfv-btn-fav ${existing?.favorite ? 'active' : ''}`;
    let isFav = Boolean(existing?.favorite);
    favBtn.textContent = isFav ? '★ Favourited' : '☆ Favourite';
    favBtn.addEventListener('click', async () => {
      isFav = !isFav;
      favBtn.classList.toggle('active', isFav);
      favBtn.textContent = isFav ? '★ Favourited' : '☆ Favourite';
      await sendMessage('SAVE_PROBLEM_META', {
        key: problemKey,
        patch: {
          contestId: parsedProb.contestId,
          index: parsedProb.index,
          isGym: parsedProb.isGym,
          title: existing?.title || problemAnchor?.textContent?.trim() || problemKey,
          url: buildProblemUrl(parsedProb.contestId, parsedProb.index, parsedProb.isGym),
          favorite: isFav,
        },
      });
    });
    left.appendChild(favBtn);

    const right = document.createElement('div');
    right.className = 'cfv-bar-group';

    const pushBtn = document.createElement('button');
    pushBtn.type = 'button';
    pushBtn.className = 'cfv-btn cfv-btn-primary';
    const alreadyPushed = Boolean(state.pushedSubmissions?.[pageInfo.submissionId]);
    pushBtn.textContent = alreadyPushed ? 'Re-Push This Submission' : 'Push This Submission to GitHub';

    pushBtn.addEventListener('click', async () => {
      pushBtn.disabled = true;
      pushBtn.textContent = 'Pushing...';
      try {
        let extraMeta = null;
        if (!existing || !(existing.tags || []).length) {
          extraMeta = await fetchProblemDetails(
            parsedProb.contestId,
            parsedProb.index,
            parsedProb.isGym,
          );
        }
        const res = await sendMessage('PUSH_SUBMISSION', {
          problemMeta: {
            key: problemKey,
            contestId: parsedProb.contestId,
            index: parsedProb.index,
            isGym: parsedProb.isGym,
            title:
              extraMeta?.title ||
              existing?.title ||
              problemAnchor?.textContent?.replace(/^[A-Za-z0-9]+\s*-\s*/, '').trim() ||
              problemKey,
            url: buildProblemUrl(parsedProb.contestId, parsedProb.index, parsedProb.isGym),
            rating: extraMeta?.rating ?? existing?.rating ?? null,
            tags: extraMeta?.tags?.length ? extraMeta.tags : existing?.tags || [],
          },
          submission: {
            id: pageInfo.submissionId,
            verdict: isAC ? 'OK' : verdictText,
            verdictLabel: isAC ? 'Accepted' : verdictText,
            language,
            timeConsumedMillis: parseTimeToMs(cells[6]?.textContent?.trim() || ''),
            memoryConsumedBytes: parseMemoryToBytes(cells[7]?.textContent?.trim() || ''),
            submissionUrl: window.location.href,
            submittedAt: new Date().toISOString(),
            sourceCode: codeEl.textContent || '',
          },
          forcePush: true,
        });
        if (!res.ok) throw new Error(res.error || 'Push failed');
        pushBtn.textContent = '✓ Pushed (Re-Push)';
        showToast({
          title: `Pushed #${pageInfo.submissionId}`,
          message: `Saved to ${res.folderPath}`,
          type: 'success',
          linkUrl: res.githubUrl || res.commitUrl,
        });
      } catch (err) {
        pushBtn.textContent = 'Push This Submission to GitHub';
        showToast({
          title: 'Push failed',
          message: err.message,
          type: 'error',
        });
      } finally {
        pushBtn.disabled = false;
      }
    });

    right.appendChild(pushBtn);
    bar.appendChild(left);
    bar.appendChild(right);

    const sourceContainer = codeEl.closest('.roundbox') || codeEl.parentElement;
    sourceContainer.parentNode.insertBefore(bar, sourceContainer);
  }

  // -------------------- PROBLEM LIST DECORATION --------------------
  function initProblemListPage(state) {
    const problems = state.problems || {};
    const rows = document.querySelectorAll('table.problems tr');
    rows.forEach((row) => {
      const link = row.querySelector('a[href*="/problem/"]');
      if (!link || row.querySelector('.cfv-list-badges')) return;
      const parsed = parseCodeforcesUrl(link.href);
      if (!parsed.problemKey) return;
      const item = problems[parsed.problemKey];
      if (!item) return;

      const wrap = document.createElement('span');
      wrap.className = 'cfv-list-badges';

      if (item.favorite) {
        const fav = document.createElement('span');
        fav.className = 'cfv-badge cfv-badge-fav';
        fav.textContent = '★';
        fav.title = 'Favourited in CF Vault';
        wrap.appendChild(fav);
      }

      if (item.status && item.status !== SOLVE_STATUS.UNSOLVED) {
        const st = document.createElement('span');
        st.className = `cfv-badge cfv-badge-${item.status}`;
        st.textContent = STATUS_LABELS[item.status];
        wrap.appendChild(st);
      }

      const cat = resolvePrimaryCategory(item);
      if (cat && cat !== 'uncategorized') {
        const catEl = document.createElement('span');
        catEl.className = 'cfv-badge cfv-badge-cat';
        catEl.textContent = cat;
        wrap.appendChild(catEl);
      }

      if (wrap.children.length > 0) {
        link.parentElement.appendChild(wrap);
      }
    });
  }

  // -------------------- BOOTSTRAP --------------------
  const pageInfo = parseCodeforcesUrl(window.location.href);
  const state = await sendMessage('GET_STATE');
  if (!state.ok) return;

  await syncHandleIfNeeded(state.settings);

  if (pageInfo.pageType === 'problem') {
    await initProblemPage(pageInfo, state);
  } else if (pageInfo.pageType === 'submit') {
    hookSubmitForm(pageInfo);
  } else if (pageInfo.pageType === 'status') {
    await initStatusPage(pageInfo, state);
  } else if (pageInfo.pageType === 'submission') {
    await initSubmissionPage(pageInfo, state);
  } else if (pageInfo.pageType === 'problem_list') {
    initProblemListPage(state);
  }
})();
