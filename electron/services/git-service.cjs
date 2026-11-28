const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function normalizePath(value) {
  return path.normalize(value).replace(/[\\/]$/, '');
}

function runGit(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile('git', args, {
      cwd,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8'
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || error.message || 'Git command failed').trim();
        reject(new Error(detail));
        return;
      }
      resolve(String(stdout).trim());
    });
  });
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
      authorName,
      authorEmail,
      date,
      subject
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
  const [head, refs, status] = await Promise.all([
    runGit(['rev-parse', '--verify', 'HEAD'], project.root).catch(() => null),
    runGit(['for-each-ref', '--format=%(refname)%x1f%(objectname)%x1e', 'refs/heads', 'refs/remotes', 'refs/tags'], project.root),
    runGit(['status', '--porcelain=v1', '--branch'], project.root)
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
    refs: parseRefList(refs)
  };
}

async function getCommits(project, options = {}) {
  const maxCommits = Math.max(1, Math.min(Number(options.maxCommits) || 100, 500));
  const skip = Math.max(0, Number(options.skip) || 0);
  const args = [
    'log',
    '--date=iso-strict',
    `--max-count=${maxCommits + 1}`,
    `--skip=${skip}`,
    '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1e'
  ];
  if (Array.isArray(options.revisions) && options.revisions.length > 0) {
    args.push('--', ...options.revisions);
  } else {
    args.push('--all');
  }
  const commits = parseCommits(await runGit(args, project.root));
  return {
    commits: commits.slice(0, maxCommits),
    moreAvailable: commits.length > maxCommits,
    skip,
    maxCommits
  };
}

async function getCommitDetails(project, commitHash) {
  if (typeof commitHash !== 'string' || !/^[0-9a-f]{7,64}$/i.test(commitHash)) {
    throw new Error('Choose a valid commit.');
  }
  const [commitRecord, changes] = await Promise.all([
    runGit(['show', '-s', '--date=iso-strict', '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s', commitHash], project.root),
    runGit(['diff-tree', '--no-commit-id', '--name-status', '-r', '-z', '--find-renames', commitHash], project.root)
  ]);
  const [hash, parents, authorName, authorEmail, date, subject] = commitRecord.split('\x1f');
  return {
    hash,
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    authorName,
    authorEmail,
    date,
    subject,
    changes: parseFileChanges(changes)
  };
}

async function checkGit() {
  try {
    const version = await runGit(['--version'], process.cwd());
    return { available: true, version };
  } catch (_) {
    return { available: false, version: null };
  }
}

module.exports = { checkGit, getCommitDetails, getCommits, getRepoInfo, normalizePath, runGit, validateProject };
