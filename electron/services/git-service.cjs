const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const COMMIT_HASH_RE = /^[0-9a-f]{7,64}$/i;
const RESET_MODES = new Set(['soft', 'mixed', 'hard']);
const activeChildren = new Set();

function normalizePath(value) {
  return path.normalize(value).replace(/[\\/]$/, '');
}

function sanitizeErrorText(text) {
  return String(text || '')
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1***:***@')
    .trim();
}

function formatGitError(detail) {
  const clean = sanitizeErrorText(detail);
  if (/ENOENT|not recognized as an internal or external command/i.test(clean)) {
    return 'Git is not installed or not available on PATH. Install Git and restart Git Alpha.';
  }
  if (/Authentication failed|could not read Username|Permission denied \(publickey\)|fatal: repository .* not found/i.test(clean)) {
    return `Remote authentication or access failed: ${clean}`;
  }
  return clean || 'Git command failed';
}

function killActiveGitProcesses() {
  for (const child of activeChildren) {
    try {
      child.kill();
    } catch (_) {
      // Process already exited.
    }
  }
  activeChildren.clear();
}

function runGit(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8'
    }, (error, stdout, stderr) => {
      activeChildren.delete(child);
      if (error) {
        reject(new Error(formatGitError(stderr || error.message)));
        return;
      }
      resolve(String(stdout).trimEnd());
    });
    activeChildren.add(child);
  });
}

function assertCommitHash(commitHash) {
  if (typeof commitHash !== 'string' || !COMMIT_HASH_RE.test(commitHash)) {
    throw new Error('Choose a valid commit.');
  }
}

function assertRefTarget(target) {
  if (typeof target !== 'string' || target.trim() === '' || target.startsWith('-')) {
    throw new Error('Choose a valid branch or commit target.');
  }
}

function parseRefList(raw) {
  return raw.split('\x1e').filter(Boolean).map((record) => {
    const [fullName, hash] = record.split('\x1f');
    const type = fullName.startsWith('refs/tags/') ? 'tag' : fullName.startsWith('refs/remotes/') ? 'remote' : 'branch';
    const name = fullName.replace(/^refs\/(heads|remotes|tags)\//, '');
    return { name, hash, type };
  });
}

function parseStatus(raw) {
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const branchLine = lines.find((line) => line.startsWith('##')) || '';
  const branchMatch = branchLine.match(/^## (.+?)(?:\.\.\S+)?(?: \[|$)/);
  const aheadMatch = branchLine.match(/ahead (\d+)/);
  const behindMatch = branchLine.match(/behind (\d+)/);
  const files = lines.filter((line) => !line.startsWith('##'));
  return {
    branch: branchMatch && branchMatch[1] !== 'HEAD (no branch)' ? branchMatch[1] : null,
    detached: branchLine.includes('HEAD (no branch)'),
    ahead: aheadMatch ? Number(aheadMatch[1]) : 0,
    behind: behindMatch ? Number(behindMatch[1]) : 0,
    changedFiles: files.length,
    dirty: files.length > 0
  };
}

function parseCommits(raw) {
  return raw.split('\x1e').filter(Boolean).map((record) => {
    const [hash, parents, authorName, authorEmail, date, subject] = record.split('\x1f');
    return {
      hash,
      shortHash: hash.slice(0, 8),
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      authorName: authorName || '',
      authorEmail: authorEmail || '',
      date: date || '',
      subject: subject || ''
    };
  });
}

function parseStashes(raw) {
  if (!raw) return [];
  return raw.split('\x1e').filter(Boolean).map((record) => {
    const [hash, parents, selector, authorName, authorEmail, date, subject] = record.split('\x1f');
    const parentList = parents ? parents.split(' ').filter(Boolean) : [];
    return {
      hash,
      selector: selector || 'stash@{0}',
      baseHash: parentList[0] || null,
      authorName: authorName || '',
      authorEmail: authorEmail || '',
      date: date || '',
      subject: subject || ''
    };
  });
}

function parseFileChanges(raw) {
  const nulDelimited = raw.includes('\0');
  const entries = nulDelimited ? raw.split('\0').filter(Boolean) : raw.split(/\r?\n/).filter(Boolean);
  const changes = [];
  for (let index = 0; index < entries.length; index += 1) {
    const [status, firstPath] = nulDelimited
      ? [entries[index], entries[index + 1]]
      : entries[index].split('\t');
    if (status && firstPath) {
      const rename = status.startsWith('R');
      const nextPath = nulDelimited && rename ? entries[index + 2] : null;
      changes.push({ status, path: nextPath || firstPath, oldPath: rename ? firstPath : null });
      index += nulDelimited ? (rename ? 2 : 1) : 0;
    }
  }
  return changes;
}

async function validateProject(candidatePath) {
  if (typeof candidatePath !== 'string' || candidatePath.trim() === '') {
    throw new Error('Choose a project folder to continue.');
  }

  const requestedPath = normalizePath(path.resolve(candidatePath));
  let stats;
  try {
    stats = await fs.promises.stat(requestedPath);
  } catch (_) {
    throw new Error('That project folder no longer exists. Choose another folder.');
  }
  if (!stats.isDirectory()) {
    throw new Error('Choose a folder, not a file.');
  }

  let root;
  try {
    root = normalizePath(await runGit(['-C', requestedPath, 'rev-parse', '--show-toplevel'], requestedPath));
  } catch (_) {
    throw new Error('This folder is not a Git repository. Choose a folder containing .git.');
  }

  const gitDirValue = await runGit(['-C', requestedPath, 'rev-parse', '--git-dir'], requestedPath);
  const gitDirectory = path.isAbsolute(gitDirValue) ? normalizePath(gitDirValue) : normalizePath(path.resolve(root, gitDirValue));
  return {
    root,
    name: path.basename(root) || root,
    gitDirectory
  };
}

async function getRepoInfo(project) {
  const [head, refs, status, stashRaw] = await Promise.all([
    runGit(['rev-parse', '--verify', 'HEAD'], project.root).catch(() => null),
    runGit(['for-each-ref', '--format=%(refname)%x1f%(objectname)%x1e', 'refs/heads', 'refs/remotes', 'refs/tags'], project.root),
    runGit(['status', '--porcelain=v1', '--branch'], project.root),
    runGit(['stash', 'list', '--date=iso-strict', '--format=%H%x1f%P%x1f%gd%x1f%an%x1f%ae%x1f%ad%x1f%s%x1e'], project.root).catch(() => '')
  ]);
  const parsedStatus = parseStatus(status);
  return {
    head,
    branch: parsedStatus.branch,
    detached: parsedStatus.detached,
    ahead: parsedStatus.ahead,
    behind: parsedStatus.behind,
    changedFiles: parsedStatus.changedFiles,
    dirty: parsedStatus.dirty,
    refs: parseRefList(refs),
    stashes: parseStashes(stashRaw)
  };
}

async function getCommits(project, options = {}) {
  const maxCommits = Math.max(1, Math.min(Number(options.maxCommits) || 100, 500));
  const skip = Math.max(0, Number(options.skip) || 0);
  const args = [
    'log',
    '--date=iso-strict',
    '--topo-order',
    `--max-count=${maxCommits + 1}`,
    `--skip=${skip}`,
    '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1e'
  ];
  if (options.firstParentOnly) args.push('--first-parent');

  if (Array.isArray(options.branches) && options.branches.length > 0) {
    args.push(...options.branches.filter((b) => typeof b === 'string' && b && !b.startsWith('-')));
  } else if (options.showRemoteBranches === false) {
    args.push('--branches', '--tags', 'HEAD');
  } else {
    args.push('--all');
  }

  const raw = await runGit(args, project.root).catch((error) => {
    if (/does not have any commits yet/i.test(error.message)) return '';
    throw error;
  });
  const commits = parseCommits(raw);
  return {
    commits: commits.slice(0, maxCommits),
    moreAvailable: commits.length > maxCommits,
    skip,
    maxCommits
  };
}

async function getCommitDetails(project, commitHash) {
  assertCommitHash(commitHash);
  const [commitRecord, changes] = await Promise.all([
    runGit(['show', '-s', '--date=iso-strict', '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1f%b', commitHash], project.root),
    runGit(['diff-tree', '--no-commit-id', '--name-status', '-r', '-z', '--find-renames', '--root', commitHash], project.root)
  ]);
  const [hash, parents, authorName, authorEmail, date, subject, ...bodyParts] = commitRecord.split('\x1f');
  return {
    hash,
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    authorName: authorName || '',
    authorEmail: authorEmail || '',
    date: date || '',
    subject: subject || '',
    body: bodyParts.join('\x1f').trim(),
    changes: parseFileChanges(changes)
  };
}

async function getFileDiff(project, commitHash, filePath, oldPath) {
  assertCommitHash(commitHash);
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    throw new Error('Choose a valid file path.');
  }
  const paths = oldPath && typeof oldPath === 'string' ? [oldPath, filePath] : [filePath];
  return runGit(['show', '--format=', '--patch', '--no-color', '--find-renames', commitHash, '--', ...paths], project.root);
}

async function fetchRemotes(project, prune = true) {
  const args = ['fetch', '--all'];
  if (prune) args.push('--prune');
  return runGit(args, project.root);
}

async function checkoutTarget(project, target) {
  assertRefTarget(target);
  return runGit(['checkout', target], project.root);
}

async function createBranch(project, name, startPoint, checkout = false) {
  assertRefTarget(name);
  await runGit(['check-ref-format', '--branch', name], project.root);
  const args = checkout ? ['checkout', '-b', name] : ['branch', name];
  if (startPoint) {
    assertRefTarget(startPoint);
    args.push(startPoint);
  }
  return runGit(args, project.root);
}

async function deleteBranch(project, name, force = false) {
  assertRefTarget(name);
  return runGit(['branch', force ? '-D' : '-d', name], project.root);
}

async function cherryPickCommit(project, commitHash) {
  assertCommitHash(commitHash);
  return runGit(['cherry-pick', commitHash], project.root);
}

async function revertCommit(project, commitHash) {
  assertCommitHash(commitHash);
  return runGit(['revert', '--no-edit', commitHash], project.root);
}

async function resetToCommit(project, commitHash, mode = 'mixed') {
  assertCommitHash(commitHash);
  if (!RESET_MODES.has(mode)) throw new Error('Choose a valid reset mode.');
  return runGit(['reset', `--${mode}`, commitHash], project.root);
}

async function checkGit() {
  try {
    const version = await runGit(['--version'], process.cwd());
    return { available: true, version: version.trim() };
  } catch (_) {
    return { available: false, version: null };
  }
}

module.exports = {
  checkGit,
  checkoutTarget,
  createBranch,
  cherryPickCommit,
  deleteBranch,
  fetchRemotes,
  formatGitError,
  getCommitDetails,
  getCommits,
  getFileDiff,
  getRepoInfo,
  killActiveGitProcesses,
  normalizePath,
  resetToCommit,
  revertCommit,
  runGit,
  sanitizeErrorText,
  validateProject
};
