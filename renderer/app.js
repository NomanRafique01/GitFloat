(function () {
  'use strict';

  const emptyFrame = document.getElementById('empty-frame');
  const emptyState = document.getElementById('empty-state');
  const projectState = document.getElementById('project-state');
  const openProject = document.getElementById('open-project');
  const chooseProject = document.getElementById('choose-project');
  const openLast = document.getElementById('open-last');
  const refreshProject = document.getElementById('refresh-project');
  const fetchBtn = document.getElementById('fetch-btn');
  const findToggleBtn = document.getElementById('find-toggle-btn');
  const commandPaletteBtn = document.getElementById('command-palette-btn');
  const railTerminalBtn = document.getElementById('rail-terminal-btn');
  const railFolderBtn = document.getElementById('rail-folder-btn');
  const gitStatus = document.getElementById('git-status');
  const trackingIndicator = document.getElementById('tracking-indicator');
  const emptyMessage = document.getElementById('empty-message');
  const projectMessage = document.getElementById('project-message');
  const topbarProjectInfo = document.getElementById('topbar-project-info');
  const topbarProjectPath = document.getElementById('topbar-project-path');
  const topbarBranchPill = document.getElementById('topbar-branch-pill');
  const topbarDirtyChip = document.getElementById('topbar-dirty-chip');

  const branchFilter = document.getElementById('branch-filter');
  const showRemotesToggle = document.getElementById('show-remotes-toggle');
  const firstParentToggle = document.getElementById('first-parent-toggle');

  const findBar = document.getElementById('find-bar');
  const findInput = document.getElementById('find-input');
  const findCount = document.getElementById('find-count');
  const findPrevBtn = document.getElementById('find-prev-btn');
  const findNextBtn = document.getElementById('find-next-btn');
  const findCloseBtn = document.getElementById('find-close-btn');

  const graphSplit = document.getElementById('graph-split');
  const graphPane = document.getElementById('graph-pane');
  const graphSvgLayer = document.getElementById('graph-svg-layer');
  const commitRows = document.getElementById('commit-rows');
  const graphEmptyFilter = document.getElementById('graph-empty-filter');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  const loadMoreBtn = document.getElementById('load-more-btn');
  const splitResizer = document.getElementById('split-resizer');

  const detailsPane = document.getElementById('details-pane');
  const detailsEmpty = document.getElementById('details-empty');
  const detailsContent = document.getElementById('details-content');
  const detailHash = document.getElementById('detail-hash');
  const detailCopyHash = document.getElementById('detail-copy-hash');
  const detailCloseBtn = document.getElementById('detail-close-btn');
  const detailSubject = document.getElementById('detail-subject');
  const detailBody = document.getElementById('detail-body');
  const detailAuthor = document.getElementById('detail-author');
  const detailDate = document.getElementById('detail-date');
  const detailParentsWrap = document.getElementById('detail-parents-wrap');
  const detailParents = document.getElementById('detail-parents');
  const detailBranchBtn = document.getElementById('detail-branch-btn');
  const detailCheckoutBtn = document.getElementById('detail-checkout-btn');
  const detailCherryPickBtn = document.getElementById('detail-cherry-pick-btn');
  const detailRevertBtn = document.getElementById('detail-revert-btn');
  const detailResetBtn = document.getElementById('detail-reset-btn');
  const detailFileCount = document.getElementById('detail-file-count');
  const detailFiles = document.getElementById('detail-files');
  const diffViewerWrap = document.getElementById('diff-viewer-wrap');
  const diffFileTitle = document.getElementById('diff-file-title');
  const diffContent = document.getElementById('diff-content');
  const diffCloseBtn = document.getElementById('diff-close-btn');

  const contextMenu = document.getElementById('context-menu');
  const dialogBackdrop = document.getElementById('dialog-backdrop');
  const dialogTitle = document.getElementById('dialog-title');
  const dialogDesc = document.getElementById('dialog-desc');
  const dialogBody = document.getElementById('dialog-body');
  const dialogError = document.getElementById('dialog-error');
  const dialogCancel = document.getElementById('dialog-cancel');
  const dialogConfirm = document.getElementById('dialog-confirm');

  const paletteBackdrop = document.getElementById('palette-backdrop');
  const paletteInput = document.getElementById('palette-input');
  const paletteList = document.getElementById('palette-list');

  let currentState = null;
  let selectedHash = null;
  let activeDetails = null;
  let findMatches = [];
  let findCursor = -1;
  let lastGraphKey = '';
  let graphInstance = null;
  let activeDialogConfirm = null;

  function setMessage(element, message, isError) {
    element.textContent = message || '';
    element.classList.toggle('error', Boolean(isError));
  }

  function setBusy(button, busy, busyLabel) {
    if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent;
    button.disabled = busy;
    button.textContent = busy ? busyLabel : button.dataset.defaultLabel;
  }

  function formatRelativeOrShortDate(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function buildRefIndex(repoInfo) {
    const byHash = new Map();
    if (!repoInfo) return byHash;
    for (const ref of repoInfo.refs || []) {
      if (!byHash.has(ref.hash)) byHash.set(ref.hash, []);
      byHash.get(ref.hash).push(ref);
    }
    for (const stash of repoInfo.stashes || []) {
      if (!byHash.has(stash.hash)) byHash.set(stash.hash, []);
      byHash.get(stash.hash).push({ name: stash.selector, hash: stash.hash, type: 'stash' });
    }
    return byHash;
  }

  function render(state) {
    currentState = state;
    const hasProject = Boolean(state && state.project);
    emptyFrame.hidden = hasProject;
    emptyState.hidden = hasProject;
    projectState.hidden = !hasProject;
    topbarProjectInfo.hidden = !hasProject;
    railTerminalBtn.disabled = !hasProject;
    railFolderBtn.disabled = !hasProject;

    openProject.textContent = hasProject ? 'Change project' : 'Open project';
    openLast.hidden = hasProject || !state || !state.lastProjectPath;
    trackingIndicator.querySelector('span:last-child').textContent = hasProject
      ? (state.status === 'refreshing' ? 'Syncing' : 'Tracking')
      : 'Idle';
    trackingIndicator.classList.toggle('rail-item-muted', !hasProject);
    trackingIndicator.classList.toggle('rail-item-active', hasProject);

    if (!hasProject) {
      lastGraphKey = '';
      selectedHash = null;
      activeDetails = null;
      setMessage(emptyMessage, state && (state.error || state.message) ? (state.error || state.message) : 'No project selected.', Boolean(state && state.error));
      return;
    }

    const info = state.repoInfo;
    topbarProjectPath.textContent = state.project.name;
    topbarProjectPath.title = state.project.root;
    if (info) {
      const branchLabel = info.branch || (info.detached ? 'Detached HEAD' : 'No commits');
      const syncDelta = `${info.ahead ? ` +${info.ahead}` : ''}${info.behind ? ` -${info.behind}` : ''}`;
      topbarBranchPill.textContent = `${branchLabel}${syncDelta}`;
      topbarDirtyChip.hidden = !info.dirty;
      topbarDirtyChip.textContent = `${info.changedFiles} changed`;
    }

    setBusy(refreshProject, state.status === 'refreshing', 'Refreshing');
    setMessage(projectMessage, state.error || state.message || '', Boolean(state.error));

    syncFilterControls(state);
    renderGraphAndRows(state);

    if (state.selectedCommitDetails && state.selectedCommit === selectedHash) {
      renderCommitDetails(state.selectedCommitDetails);
    } else if (selectedHash && !state.commits.some((c) => c.hash === selectedHash)) {
      selectedHash = null;
      activeDetails = null;
      showDetailsEmpty();
    }
  }

  function syncFilterControls(state) {
    const filters = state.filters || {};
    showRemotesToggle.checked = filters.showRemoteBranches !== false;
    firstParentToggle.checked = Boolean(filters.firstParentOnly);

    const refs = (state.repoInfo && state.repoInfo.refs) || [];
    const currentSelection = (filters.branches && filters.branches[0]) || '';
    const options = [{ value: '', label: 'All branches' }];
    for (const ref of refs) {
      if (ref.type === 'branch') {
        options.push({ value: ref.name, label: ref.name });
      } else if (ref.type === 'remote' && showRemotesToggle.checked) {
        options.push({ value: ref.name, label: `remote: ${ref.name}` });
      }
    }
    branchFilter.replaceChildren();
    for (const opt of options) {
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = opt.label;
      branchFilter.append(el);
    }
    branchFilter.value = options.some((o) => o.value === currentSelection) ? currentSelection : '';
  }

  function renderGraphAndRows(state) {
    const commits = state.commits || [];
    const info = state.repoInfo || {};
    const graphKey = JSON.stringify({
      root: state.project.root,
      head: info.head,
      branch: info.branch,
      refs: info.refs,
      stashes: info.stashes,
      hashes: commits.map((c) => c.hash)
    });

    graphEmptyFilter.hidden = commits.length > 0;
    loadMoreWrap.hidden = !state.moreCommitsAvailable;

    if (graphKey === lastGraphKey) {
      updateSelectedRowClass();
      return;
    }
    lastGraphKey = graphKey;

    if (!graphInstance) {
      graphInstance = new window.CommitGraph(graphSvgLayer);
    }

    const stashSet = new Set((info.stashes || []).map((s) => s.hash));
    graphInstance.loadCommits(commits, info.head || null, stashSet);
    const graphWidth = graphInstance.render();
    const refIndex = buildRefIndex(info);

    commitRows.replaceChildren();
    for (let i = 0; i < commits.length; i += 1) {
      const commit = commits[i];
      const row = document.createElement('li');
      row.className = 'commit-item';
      if (commit.hash === selectedHash) row.classList.add('is-selected');
      row.dataset.hash = commit.hash;
      row.dataset.index = String(i);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', commit.hash === selectedHash ? 'true' : 'false');
      row.tabIndex = i === 0 ? 0 : -1;

      const laneSpacer = document.createElement('span');
      laneSpacer.className = 'commit-lane-spacer';
      laneSpacer.style.width = `${Math.max(graphWidth, graphInstance.getRowLaneWidth(i))}px`;
      const srLane = document.createElement('span');
      srLane.className = 'sr-only';
      srLane.textContent = `Lane ${graphInstance.getLaneIndex(i) + 1}`;
      laneSpacer.append(srLane);

      const descCell = document.createElement('div');
      descCell.className = 'commit-desc-cell';

      const refsForCommit = refIndex.get(commit.hash) || [];
      for (const ref of refsForCommit) {
        if (!showRemotesToggle.checked && ref.type === 'remote') continue;
        const badge = document.createElement('span');
        const isHeadBranch = info.branch && ref.type === 'branch' && ref.name === info.branch;
        const isHeadCommit = info.head === commit.hash && ref.type === 'branch' && isHeadBranch;
        badge.className = `ref-badge ref-${ref.type}${isHeadCommit ? ' ref-head' : ''}`;
        badge.textContent = isHeadCommit ? `HEAD · ${ref.name}` : ref.name;
        badge.dataset.refName = ref.name;
        badge.dataset.refType = ref.type;
        descCell.append(badge);
      }
      if (info.detached && info.head === commit.hash) {
        const detachedBadge = document.createElement('span');
        detachedBadge.className = 'ref-badge ref-head';
        detachedBadge.textContent = 'HEAD (detached)';
        descCell.append(detachedBadge);
      }

      const subject = document.createElement('span');
      subject.className = 'commit-item-subject';
      subject.textContent = commit.subject || '(no message)';
      descCell.append(subject);

      const dateCell = document.createElement('span');
      dateCell.className = 'commit-item-date';
      dateCell.textContent = formatRelativeOrShortDate(commit.date);

      const authorCell = document.createElement('span');
      authorCell.className = 'commit-item-author';
      authorCell.textContent = commit.authorName;

      const hashCell = document.createElement('code');
      hashCell.className = 'commit-item-hash';
      hashCell.textContent = commit.shortHash;

      row.append(laneSpacer, descCell, dateCell, authorCell, hashCell);
      commitRows.append(row);
    }

    if (!findBar.hidden && findInput.value.trim() !== '') {
      runFind(findInput.value);
    }
  }

  function updateSelectedRowClass() {
    const items = commitRows.querySelectorAll('.commit-item');
    items.forEach((item) => {
      const match = item.dataset.hash === selectedHash;
      item.classList.toggle('is-selected', match);
      item.setAttribute('aria-selected', match ? 'true' : 'false');
    });
  }

  async function selectCommit(commitHash) {
    if (!commitHash) return;
    selectedHash = commitHash;
    updateSelectedRowClass();
    detailsPane.classList.add('is-open');
    detailsEmpty.hidden = true;
    detailsContent.hidden = false;
    detailSubject.textContent = 'Loading commit details…';
    detailHash.textContent = commitHash.slice(0, 12);
    detailFiles.replaceChildren();
    diffViewerWrap.hidden = true;

    try {
      const details = await window.gitfloat.getCommitDetails(commitHash);
      if (selectedHash === commitHash) {
        renderCommitDetails(details);
      }
    } catch (error) {
      setMessage(projectMessage, error.message || 'Could not load commit details.', true);
    }
  }

  function showDetailsEmpty() {
    detailsEmpty.hidden = false;
    detailsContent.hidden = true;
    diffViewerWrap.hidden = true;
    detailsPane.classList.remove('is-open');
  }

  function renderCommitDetails(details) {
    activeDetails = details;
    detailsEmpty.hidden = true;
    detailsContent.hidden = false;
    detailHash.textContent = details.hash;
    detailSubject.textContent = details.subject || '(no subject)';
    if (details.body) {
      detailBody.hidden = false;
      detailBody.textContent = details.body;
    } else {
      detailBody.hidden = true;
      detailBody.textContent = '';
    }
    detailAuthor.textContent = details.authorEmail ? `${details.authorName} <${details.authorEmail}>` : details.authorName;
    detailDate.textContent = formatRelativeOrShortDate(details.date);

    detailParents.replaceChildren();
    if (details.parents && details.parents.length > 0) {
      detailParentsWrap.hidden = false;
      for (const parent of details.parents) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'parent-chip';
        btn.textContent = parent.slice(0, 8);
        btn.addEventListener('click', () => selectCommit(parent));
        detailParents.append(btn);
      }
    } else {
      detailParentsWrap.hidden = true;
    }

    const changes = details.changes || [];
    detailFileCount.textContent = `${changes.length} ${changes.length === 1 ? 'file' : 'files'}`;
    detailFiles.replaceChildren();
    for (const change of changes) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'detail-file-btn';

      const status = document.createElement('span');
      const code = (change.status || 'M')[0];
      status.className = `file-status file-status-${code}`;
      status.textContent = code;

      const filePath = document.createElement('span');
      filePath.className = 'detail-file-path';
      filePath.textContent = change.oldPath ? `${change.oldPath} -> ${change.path}` : change.path;

      btn.append(status, filePath);
      btn.addEventListener('click', () => loadAndShowDiff(details.hash, change));
      li.append(btn);
      detailFiles.append(li);
    }
  }

  async function loadAndShowDiff(commitHash, change) {
    diffViewerWrap.hidden = false;
    diffFileTitle.textContent = change.path;
    diffContent.textContent = 'Loading diff…';
    try {
      const rawDiff = await window.gitfloat.getFileDiff(commitHash, change.path, change.oldPath);
      renderDiffLines(rawDiff || 'No textual diff available.');
    } catch (error) {
      diffContent.textContent = error.message || 'Could not load diff.';
    }
  }

  function renderDiffLines(rawDiff) {
    diffContent.replaceChildren();
    const lines = rawDiff.split(/\r?\n/);
    for (const line of lines) {
      const span = document.createElement('span');
      span.className = 'diff-line';
      if (line.startsWith('+') && !line.startsWith('+++')) span.classList.add('diff-add');
      else if (line.startsWith('-') && !line.startsWith('---')) span.classList.add('diff-del');
      else if (line.startsWith('@@')) span.classList.add('diff-hunk');
      span.textContent = `${line}\n`;
      diffContent.append(span);
    }
  }

  function runFind(query) {
    const q = query.trim().toLowerCase();
    findMatches = [];
    findCursor = -1;
    const rows = commitRows.querySelectorAll('.commit-item');
    rows.forEach((row) => {
      row.classList.remove('is-find-match', 'is-find-active');
      if (!q) return;
      const hash = (row.dataset.hash || '').toLowerCase();
      const text = row.textContent.toLowerCase();
      if (hash.includes(q) || text.includes(q)) {
        row.classList.add('is-find-match');
        findMatches.push(row);
      }
    });
    if (findMatches.length > 0) {
      jumpFindMatch(0);
    } else {
      findCount.textContent = q ? '0 matches' : 'Type to search';
    }
  }

  function jumpFindMatch(nextIndex) {
    if (findMatches.length === 0) return;
    findMatches.forEach((r) => r.classList.remove('is-find-active'));
    findCursor = ((nextIndex % findMatches.length) + findMatches.length) % findMatches.length;
    const target = findMatches[findCursor];
    target.classList.add('is-find-active');
    target.scrollIntoView({ block: 'nearest' });
    findCount.textContent = `${findCursor + 1} / ${findMatches.length}`;
  }

  function openFindBar() {
    findBar.hidden = false;
    findInput.focus();
    findInput.select();
  }

  function closeFindBar() {
    findBar.hidden = true;
    findInput.value = '';
    runFind('');
    graphPane.focus();
  }

  function closeContextMenu() {
    contextMenu.hidden = true;
    contextMenu.replaceChildren();
  }

  function openContextMenu(x, y, commit, refInfo) {
    closeContextMenu();
    const items = [];
    if (refInfo && refInfo.type === 'branch') {
      items.push({ label: `Checkout ${refInfo.name}`, action: () => runGitAction(() => window.gitfloat.checkoutTarget(refInfo.name)) });
      if (!currentState.repoInfo || currentState.repoInfo.branch !== refInfo.name) {
        items.push({ label: `Delete branch ${refInfo.name}…`, danger: true, action: () => promptDeleteBranch(refInfo.name) });
      }
    }
    items.push({ label: 'Create branch here…', action: () => promptCreateBranch(commit.hash) });
    items.push({ label: `Checkout commit ${commit.shortHash}`, action: () => runGitAction(() => window.gitfloat.checkoutTarget(commit.hash)) });
    items.push({ label: 'Cherry-pick commit', action: () => runGitAction(() => window.gitfloat.cherryPickCommit(commit.hash)) });
    items.push({ label: 'Revert commit', action: () => runGitAction(() => window.gitfloat.revertCommit(commit.hash)) });
    items.push({ label: 'Reset current branch here…', danger: true, action: () => promptResetCommit(commit) });
    items.push({ type: 'sep' });
    items.push({ label: 'Copy commit hash', action: () => window.gitfloat.copyText(commit.hash) });
    items.push({ label: 'Copy commit subject', action: () => window.gitfloat.copyText(commit.subject) });

    for (const item of items) {
      if (item.type === 'sep') {
        const sep = document.createElement('div');
        sep.className = 'context-menu-sep';
        contextMenu.append(sep);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'menuitem';
      btn.className = `context-menu-item${item.danger ? ' is-danger' : ''}`;
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        closeContextMenu();
        item.action();
      });
      contextMenu.append(btn);
    }

    contextMenu.hidden = false;
    const rect = contextMenu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 8);
    const top = Math.min(y, window.innerHeight - rect.height - 8);
    contextMenu.style.left = `${Math.max(8, left)}px`;
    contextMenu.style.top = `${Math.max(8, top)}px`;
  }

  function openDialog({ title, description, bodyBuilder, confirmLabel = 'Confirm', danger = false, onConfirm }) {
    dialogTitle.textContent = title;
    dialogDesc.textContent = description;
    dialogBody.replaceChildren();
    if (bodyBuilder) bodyBuilder(dialogBody);
    dialogError.hidden = true;
    dialogError.textContent = '';
    dialogConfirm.textContent = confirmLabel;
    dialogConfirm.className = `button button-sm ${danger ? 'button-danger' : 'button-primary'}`;
    activeDialogConfirm = onConfirm;
    dialogBackdrop.hidden = false;
    const firstInput = dialogBody.querySelector('input, select');
    if (firstInput) firstInput.focus();
    else dialogConfirm.focus();
  }

  function closeDialog() {
    dialogBackdrop.hidden = true;
    activeDialogConfirm = null;
  }

  function promptCreateBranch(startPoint) {
    let nameInput;
    let checkoutBox;
    openDialog({
      title: 'Create branch',
      description: `Create a new branch at ${startPoint.slice(0, 8)} in ${currentState.project.name}.`,
      confirmLabel: 'Create branch',
      bodyBuilder(container) {
        const label = document.createElement('label');
        label.className = 'dialog-field';
        label.textContent = 'Branch name';
        nameInput = document.createElement('input');
        nameInput.className = 'input-control';
        nameInput.placeholder = 'feature/my-branch';
        label.append(nameInput);

        const checkLabel = document.createElement('label');
        checkLabel.className = 'toggle-control';
        checkoutBox = document.createElement('input');
        checkoutBox.type = 'checkbox';
        checkoutBox.checked = true;
        const checkText = document.createElement('span');
        checkText.textContent = 'Check out after creating';
        checkLabel.append(checkoutBox, checkText);

        container.append(label, checkLabel);
      },
      async onConfirm() {
        const name = nameInput.value.trim();
        if (!name) throw new Error('Enter a branch name.');
        render(await window.gitfloat.createBranch(name, startPoint, checkoutBox.checked));
      }
    });
  }

  function promptDeleteBranch(branchName) {
    let forceBox;
    openDialog({
      title: `Delete branch "${branchName}"`,
      description: `Repository: ${currentState.project.root}. This deletes the local branch pointer.`,
      confirmLabel: 'Delete branch',
      danger: true,
      bodyBuilder(container) {
        const checkLabel = document.createElement('label');
        checkLabel.className = 'toggle-control';
        forceBox = document.createElement('input');
        forceBox.type = 'checkbox';
        const checkText = document.createElement('span');
        checkText.textContent = 'Force delete (-D), even if not fully merged';
        checkLabel.append(forceBox, checkText);
        container.append(checkLabel);
      },
      async onConfirm() {
        render(await window.gitfloat.deleteBranch(branchName, forceBox.checked));
      }
    });
  }

  function promptResetCommit(commit) {
    let modeSelect;
    const branch = (currentState.repoInfo && currentState.repoInfo.branch) || 'HEAD';
    openDialog({
      title: `Reset ${branch} to ${commit.shortHash}`,
      description: `Repository: ${currentState.project.root}. Moving "${branch}" to "${commit.subject}" can discard commits or local changes depending on mode.`,
      confirmLabel: 'Reset branch',
      danger: true,
      bodyBuilder(container) {
        const label = document.createElement('label');
        label.className = 'dialog-field';
        label.textContent = 'Reset mode';
        modeSelect = document.createElement('select');
        modeSelect.className = 'select-control';
        for (const mode of [
          { value: 'soft', label: 'Soft — keep staged and working changes' },
          { value: 'mixed', label: 'Mixed — keep working changes, unstage' },
          { value: 'hard', label: 'Hard — discard all staged and working changes' }
        ]) {
          const opt = document.createElement('option');
          opt.value = mode.value;
          opt.textContent = mode.label;
          if (mode.value === 'mixed') opt.selected = true;
          modeSelect.append(opt);
        }
        label.append(modeSelect);
        container.append(label);
      },
      async onConfirm() {
        render(await window.gitfloat.resetToCommit(commit.hash, modeSelect.value));
      }
    });
  }

  async function runGitAction(fn) {
    try {
      const next = await fn();
      if (next) render(next);
    } catch (error) {
      setMessage(projectMessage, error.message || 'Git action failed.', true);
    }
  }

  function getCommands() {
    const hasProject = Boolean(currentState && currentState.project);
    const cmds = [
      { label: 'Choose project folder', shortcut: 'Ctrl+O', action: () => choose() }
    ];
    if (hasProject) {
      cmds.push(
        { label: 'Refresh repository', shortcut: 'Ctrl+R', action: () => runGitAction(() => window.gitfloat.refreshProject()) },
        { label: 'Fetch all remotes', shortcut: '', action: () => runGitAction(() => window.gitfloat.fetchRemotes(true)) },
        { label: 'Find commits', shortcut: '/', action: () => openFindBar() },
        { label: 'Toggle remote branches', shortcut: '', action: () => { showRemotesToggle.checked = !showRemotesToggle.checked; applyFilters(); } },
        { label: 'Toggle first-parent only', shortcut: '', action: () => { firstParentToggle.checked = !firstParentToggle.checked; applyFilters(); } },
        { label: 'Open terminal in project', shortcut: '', action: () => window.gitfloat.openTerminal() },
        { label: 'Open project folder', shortcut: '', action: () => window.gitfloat.openProjectFolder(currentState.project.root) }
      );
    }
    return cmds;
  }

  function openPalette() {
    paletteBackdrop.hidden = false;
    paletteInput.value = '';
    renderPaletteList('');
    paletteInput.focus();
  }

  function closePalette() {
    paletteBackdrop.hidden = true;
  }

  function renderPaletteList(query) {
    const q = query.trim().toLowerCase();
    const cmds = getCommands().filter((c) => !q || c.label.toLowerCase().includes(q));
    paletteList.replaceChildren();
    cmds.forEach((cmd, idx) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `palette-item${idx === 0 ? ' is-active' : ''}`;
      const label = document.createElement('span');
      label.textContent = cmd.label;
      const kbd = document.createElement('kbd');
      kbd.textContent = cmd.shortcut;
      kbd.hidden = !cmd.shortcut;
      btn.append(label, kbd);
      btn.addEventListener('click', () => {
        closePalette();
        cmd.action();
      });
      li.append(btn);
      paletteList.append(li);
    });
  }

  async function applyFilters() {
    const selectedBranch = branchFilter.value;
    await runGitAction(() => window.gitfloat.setFilters({
      branches: selectedBranch ? [selectedBranch] : [],
      showRemoteBranches: showRemotesToggle.checked,
      firstParentOnly: firstParentToggle.checked
    }));
  }

  async function choose() {
    setBusy(chooseProject, true, 'Choosing…');
    try {
      render(await window.gitfloat.chooseProject());
    } catch (error) {
      setMessage(emptyMessage, error.message || 'The project could not be opened.', true);
    } finally {
      setBusy(chooseProject, false, 'Choose project folder');
    }
  }

  async function restoreRecent() {
    setBusy(openLast, true, 'Opening…');
    try {
      render(await window.gitfloat.openLastProject());
    } catch (error) {
      setMessage(emptyMessage, error.message || 'The recent project could not be opened.', true);
    } finally {
      setBusy(openLast, false, 'Open recent project');
    }
  }

  async function changeProject() {
    setBusy(openProject, true, 'Choosing…');
    try {
      render(await window.gitfloat.chooseProject());
    } catch (error) {
      setMessage(projectMessage, error.message || 'The project could not be opened.', true);
    } finally {
      setBusy(openProject, false, 'Change project');
    }
  }

  // Event bindings
  openProject.addEventListener('click', changeProject);
  chooseProject.addEventListener('click', choose);
  openLast.addEventListener('click', restoreRecent);
  refreshProject.addEventListener('click', () => runGitAction(() => window.gitfloat.refreshProject()));
  fetchBtn.addEventListener('click', () => runGitAction(() => window.gitfloat.fetchRemotes(true)));
  findToggleBtn.addEventListener('click', () => (findBar.hidden ? openFindBar() : closeFindBar()));
  commandPaletteBtn.addEventListener('click', openPalette);
  topbarProjectPath.addEventListener('click', () => currentState && currentState.project && window.gitfloat.openProjectFolder(currentState.project.root));
  railFolderBtn.addEventListener('click', () => currentState && currentState.project && window.gitfloat.openProjectFolder(currentState.project.root));
  railTerminalBtn.addEventListener('click', () => currentState && currentState.project && window.gitfloat.openTerminal());

  branchFilter.addEventListener('change', applyFilters);
  showRemotesToggle.addEventListener('change', applyFilters);
  firstParentToggle.addEventListener('change', applyFilters);
  loadMoreBtn.addEventListener('click', () => runGitAction(() => window.gitfloat.loadMoreCommits()));

  findInput.addEventListener('input', () => runFind(findInput.value));
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      jumpFindMatch(findCursor + (e.shiftKey ? -1 : 1));
    }
  });
  findPrevBtn.addEventListener('click', () => jumpFindMatch(findCursor - 1));
  findNextBtn.addEventListener('click', () => jumpFindMatch(findCursor + 1));
  findCloseBtn.addEventListener('click', closeFindBar);

  commitRows.addEventListener('click', (e) => {
    const row = e.target.closest('.commit-item');
    if (!row) return;
    row.focus();
    selectCommit(row.dataset.hash);
  });

  commitRows.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.commit-item');
    if (!row || !currentState) return;
    e.preventDefault();
    const commit = (currentState.commits || []).find((c) => c.hash === row.dataset.hash);
    if (!commit) return;
    const badge = e.target.closest('.ref-badge');
    const refInfo = badge && badge.dataset.refName ? { name: badge.dataset.refName, type: badge.dataset.refType } : null;
    openContextMenu(e.clientX, e.clientY, commit, refInfo);
  });

  commitRows.addEventListener('keydown', (e) => {
    const current = document.activeElement.closest('.commit-item');
    if (!current) return;
    if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = current.nextElementSibling;
      if (next) {
        next.focus();
        next.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = current.previousElementSibling;
      if (prev) {
        prev.focus();
        prev.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectCommit(current.dataset.hash);
    }
  });

  detailCopyHash.addEventListener('click', () => activeDetails && window.gitfloat.copyText(activeDetails.hash));
  detailCloseBtn.addEventListener('click', showDetailsEmpty);
  detailBranchBtn.addEventListener('click', () => activeDetails && promptCreateBranch(activeDetails.hash));
  detailCheckoutBtn.addEventListener('click', () => activeDetails && runGitAction(() => window.gitfloat.checkoutTarget(activeDetails.hash)));
  detailCherryPickBtn.addEventListener('click', () => activeDetails && runGitAction(() => window.gitfloat.cherryPickCommit(activeDetails.hash)));
  detailRevertBtn.addEventListener('click', () => activeDetails && runGitAction(() => window.gitfloat.revertCommit(activeDetails.hash)));
  detailResetBtn.addEventListener('click', () => activeDetails && promptResetCommit({ hash: activeDetails.hash, shortHash: activeDetails.hash.slice(0, 8), subject: activeDetails.subject }));
  diffCloseBtn.addEventListener('click', () => { diffViewerWrap.hidden = true; });

  dialogCancel.addEventListener('click', closeDialog);
  dialogConfirm.addEventListener('click', async () => {
    if (!activeDialogConfirm) return;
    dialogConfirm.disabled = true;
    dialogError.hidden = true;
    try {
      await activeDialogConfirm();
      closeDialog();
    } catch (error) {
      dialogError.textContent = error.message || 'Action failed.';
      dialogError.hidden = false;
    } finally {
      dialogConfirm.disabled = false;
    }
  });

  paletteInput.addEventListener('input', () => renderPaletteList(paletteInput.value));
  paletteInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = paletteList.querySelector('.palette-item');
      if (first) first.click();
    }
  });
  paletteBackdrop.addEventListener('click', (e) => {
    if (e.target === paletteBackdrop) closePalette();
  });
  dialogBackdrop.addEventListener('click', (e) => {
    if (e.target === dialogBackdrop) closeDialog();
  });

  document.addEventListener('click', (e) => {
    if (!contextMenu.hidden && !contextMenu.contains(e.target)) closeContextMenu();
  });

  // Resizable details panel
  let resizing = false;
  splitResizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    resizing = true;
    document.body.style.cursor = 'col-resize';
  });
  window.addEventListener('mousemove', (e) => {
    if (!resizing) return;
    const rect = graphSplit.getBoundingClientRect();
    const detailsWidth = Math.max(280, Math.min(680, rect.right - e.clientX));
    graphSplit.style.setProperty('--details-width', `${detailsWidth}px`);
  });
  window.addEventListener('mouseup', () => {
    if (!resizing) return;
    resizing = false;
    document.body.style.cursor = '';
  });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const isMod = e.ctrlKey || e.metaKey;
    const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);

    if (e.key === 'Escape') {
      if (!contextMenu.hidden) closeContextMenu();
      else if (!dialogBackdrop.hidden) closeDialog();
      else if (!paletteBackdrop.hidden) closePalette();
      else if (!findBar.hidden) closeFindBar();
      else if (detailsPane.classList.contains('is-open')) showDetailsEmpty();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      changeProject();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      if (currentState && currentState.project) runGitAction(() => window.gitfloat.refreshProject());
      return;
    }
    if (isMod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (paletteBackdrop.hidden) openPalette();
      else closePalette();
      return;
    }
    if (!inInput && e.key === '/' && currentState && currentState.project) {
      e.preventDefault();
      openFindBar();
    }
  });

  window.gitfloat.on('session:state', render);

  Promise.all([window.gitfloat.getState(), window.gitfloat.getGitStatus()]).then(([state, git]) => {
    gitStatus.textContent = git.available ? 'Git ready' : 'Git not found';
    gitStatus.classList.toggle('system-status-error', !git.available);
    render(state);
  }).catch(() => {
    gitStatus.textContent = 'Git status unavailable';
    setMessage(emptyMessage, 'GitFloat could not load its startup state.', true);
  });
}());
