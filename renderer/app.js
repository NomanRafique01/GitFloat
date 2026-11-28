(function () {
  'use strict';

  const emptyState = document.getElementById('empty-state');
  const projectState = document.getElementById('project-state');
  const openProject = document.getElementById('open-project');
  const chooseProject = document.getElementById('choose-project');
  const openLast = document.getElementById('open-last');
  const refreshProject = document.getElementById('refresh-project');
  const projectPath = document.getElementById('project-path');
  const gitStatus = document.getElementById('git-status');
  const trackingIndicator = document.getElementById('tracking-indicator');
  const emptyMessage = document.getElementById('empty-message');
  const projectMessage = document.getElementById('project-message');
  const projectBadge = document.getElementById('project-state-badge');
  const repoBranch = document.getElementById('repo-branch');
  const repoChanges = document.getElementById('repo-changes');
  const repoCommitCount = document.getElementById('repo-commit-count');
  const repoHead = document.getElementById('repo-head');
  const repoUpdated = document.getElementById('repo-updated');
  const commitList = document.getElementById('commit-list');

  function setMessage(element, message, isError) {
    element.textContent = message || '';
    element.classList.toggle('error', Boolean(isError));
  }

  function setBusy(button, busy, busyLabel) {
    if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent;
    button.disabled = busy;
    button.textContent = busy ? busyLabel : button.dataset.defaultLabel;
  }

  function render(state) {
    const hasProject = Boolean(state && state.project);
    emptyState.hidden = hasProject;
    projectState.hidden = !hasProject;
    openProject.textContent = hasProject ? 'Change project' : 'Open project';
    openLast.hidden = hasProject || !state || !state.lastProjectPath;
    trackingIndicator.querySelector('span:last-child').textContent = hasProject ? 'Tracking' : 'Idle';
    trackingIndicator.classList.toggle('rail-item-muted', !hasProject);
    trackingIndicator.classList.toggle('rail-item-active', hasProject);

    if (hasProject) {
      projectPath.textContent = state.project.root;
      projectPath.title = `Open ${state.project.root}`;
      projectBadge.innerHTML = `<span class="status-dot"></span>${state.status === 'refreshing' ? 'Refreshing' : 'Tracking'}`;
      setMessage(projectMessage, state.message || 'Project connected. Git metadata is being watched.', false);
      setBusy(refreshProject, state.status === 'refreshing', 'Refreshing');
      renderRepositoryData(state);
    } else {
      setMessage(emptyMessage, state && (state.error || state.message) ? (state.error || state.message) : 'No project selected.', Boolean(state && state.error));
    }
  }

  function renderRepositoryData(state) {
    const info = state.repoInfo;
    repoBranch.textContent = info ? (info.branch || 'Detached HEAD') : 'Loading';
    repoChanges.textContent = info ? String(info.changedFiles) : '—';
    repoCommitCount.textContent = state.commits ? String(state.commits.length) : '—';
    repoHead.textContent = info && info.head ? info.head.slice(0, 8) : 'Loading';
    repoUpdated.textContent = state.lastUpdated ? `Updated ${new Date(state.lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Loading Git';
    commitList.replaceChildren();
    (state.commits || []).slice(0, 5).forEach((commit) => {
      const item = document.createElement('li');
      item.className = 'commit-row';
      const subject = document.createElement('span');
      subject.className = 'commit-subject';
      subject.textContent = commit.subject;
      const meta = document.createElement('span');
      meta.className = 'commit-meta';
      meta.textContent = commit.shortHash;
      item.append(subject, meta);
      commitList.append(item);
    });
  }

  async function choose() {
    setBusy(chooseProject, true, 'Choosing…');
    setMessage(emptyMessage, 'Choose a Git project folder.', false);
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

  openProject.addEventListener('click', changeProject);
  chooseProject.addEventListener('click', choose);
  openLast.addEventListener('click', restoreRecent);
  refreshProject.addEventListener('click', async () => render(await window.gitfloat.refreshProject()));
  projectPath.addEventListener('click', () => window.gitfloat.openProjectFolder(projectPath.textContent));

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
