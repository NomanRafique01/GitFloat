const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const gitService = require('../../electron/services/git-service.cjs');
const { RepoSessionStore } = require('../../electron/services/repo-session-store.cjs');
const { RepoWatcher } = require('../../electron/services/repo-watcher.cjs');
const { AppState } = require('../../electron/services/app-state.cjs');

function gitSync(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

function createTempRepo(prefix = 'gitfloat-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  gitSync(['init', '-b', 'main'], dir);
  gitSync(['config', 'user.email', 'test@example.com'], dir);
  gitSync(['config', 'user.name', 'Test User'], dir);
  return dir;
}

function cleanupDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

describe('GitService & hardening', () => {
  it('checks Git availability', async () => {
    const status = await gitService.checkGit();
    assert.equal(status.available, true);
    assert.match(status.version, /git version/i);
  });

  it('redacts credentials in error messages', () => {
    const redacted = gitService.sanitizeErrorText('fatal: https://alice:s3cr3t@example.com/repo.git failed');
    assert.equal(redacted, 'fatal: https://***:***@example.com/repo.git failed');
    const authErr = gitService.formatGitError('fatal: Authentication failed for https://alice:tok@example.com/repo.git');
    assert.match(authErr, /Remote authentication or access failed/);
    assert.doesNotMatch(authErr, /tok/);
  });

  it('rejects non-repository folders', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitfloat-nonrepo-'));
    try {
      await assert.rejects(() => gitService.validateProject(dir), /not a Git repository/i);
    } finally {
      cleanupDir(dir);
    }
  });

  it('handles empty repository, commits, pagination, diff, and branch operations', async () => {
    const dir = createTempRepo();
    try {
      const project = await gitService.validateProject(dir);
      const emptyInfo = await gitService.getRepoInfo(project);
      assert.equal(emptyInfo.head, null);
      const emptyPage = await gitService.getCommits(project, { maxCommits: 10 });
      assert.equal(emptyPage.commits.length, 0);

      fs.writeFileSync(path.join(dir, 'README.md'), 'line 1\n', 'utf8');
      gitSync(['add', 'README.md'], dir);
      gitSync(['commit', '-m', 'Initial commit'], dir);

      fs.writeFileSync(path.join(dir, 'README.md'), 'line 1\nline 2\n', 'utf8');
      gitSync(['add', 'README.md'], dir);
      gitSync(['commit', '-m', 'Second commit'], dir);

      const info = await gitService.getRepoInfo(project);
      assert.equal(info.branch, 'main');
      assert.ok(info.head);

      const page1 = await gitService.getCommits(project, { maxCommits: 1 });
      assert.equal(page1.commits.length, 1);
      assert.equal(page1.moreAvailable, true);

      const page2 = await gitService.getCommits(project, { maxCommits: 1, skip: 1 });
      assert.equal(page2.commits.length, 1);
      assert.equal(page2.moreAvailable, false);

      const details = await gitService.getCommitDetails(project, page1.commits[0].hash);
      assert.equal(details.subject, 'Second commit');
      assert.equal(details.changes.length, 1);
      assert.equal(details.changes[0].path, 'README.md');

      const diff = await gitService.getFileDiff(project, page1.commits[0].hash, 'README.md');
      assert.match(diff, /\+line 2/);

      await gitService.createBranch(project, 'feature/test', page1.commits[0].hash, true);
      const afterBranch = await gitService.getRepoInfo(project);
      assert.equal(afterBranch.branch, 'feature/test');

      await gitService.checkoutTarget(project, 'main');
      await gitService.deleteBranch(project, 'feature/test', false);
    } finally {
      cleanupDir(dir);
    }
  });

  it('rejects invalid commit hashes and reset modes', async () => {
    const dir = createTempRepo();
    try {
      const project = await gitService.validateProject(dir);
      await assert.rejects(() => gitService.getCommitDetails(project, 'not-a-hash'), /valid commit/i);
      await assert.rejects(() => gitService.resetToCommit(project, 'abcdef1', 'invalid'), /valid reset mode/i);
    } finally {
      cleanupDir(dir);
    }
  });
});

describe('RepoSessionStore, RepoWatcher, and AppState', () => {
  it('ignores stale request IDs and resets state cleanly', () => {
    const store = new RepoSessionStore();
    const r1 = store.beginRequest();
    const r2 = store.beginRequest();
    assert.equal(store.isCurrent(r1), false);
    assert.equal(store.isCurrent(r2), true);

    store.setRepositoryData({ branch: 'main' }, { commits: [{ hash: '1234567' }], moreAvailable: false });
    assert.equal(store.snapshot().commits.length, 1);
    store.reset();
    assert.equal(store.snapshot().commits.length, 0);
    assert.equal(store.snapshot().repoInfo, null);
  });

  it('coalesces watcher bursts and respects muteFor', async () => {
    let calls = 0;
    const watcher = new RepoWatcher(() => {
      calls += 1;
    });
    watcher.project = { root: process.cwd() };
    watcher.muteFor(500);
    watcher.scheduleChange({ eventType: 'change' });
    assert.equal(calls, 0);
    watcher.stop();
  });

  it('persists AppState atomically and recovers from corrupt JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitfloat-state-'));
    try {
      const stateFile = path.join(dir, 'gitfloat-state.json');
      fs.writeFileSync(stateFile, '{bad json', 'utf8');
      const recovered = new AppState(dir);
      assert.equal(recovered.lastProjectPath, null);

      recovered.setLastProjectPath('C:\\Projects\\Demo');
      const reloaded = new AppState(dir);
      assert.equal(reloaded.lastProjectPath, 'C:\\Projects\\Demo');
    } finally {
      cleanupDir(dir);
    }
  });
});
