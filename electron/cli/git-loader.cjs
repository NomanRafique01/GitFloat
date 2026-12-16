'use strict';

const { execFile } = require('node:child_process');
const { UNCOMMITTED } = require('./graph-layout.cjs');

const GIT_TIMEOUT_MS = 15000;
const MAX_BUFFER = 32 * 1024 * 1024;

function runGit(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: MAX_BUFFER,
        windowsHide: true,
        encoding: 'utf8'
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = (stderr || err.message || 'Git command failed').trim();
          const wrapped = new Error(msg);
          wrapped.code = err.code;
          return reject(wrapped);
        }
        resolve(stdout);
      }
    );
  });
}

async function resolveRepoRoot(cwd) {
  const out = await runGit(['rev-parse', '--show-toplevel'], cwd);
  return out.trim();
}

async function loadRefs(repoRoot) {
  const [headHashOut, headBranchOut, refsOut] = await Promise.all([
    runGit(['rev-parse', 'HEAD'], repoRoot).catch(() => ''),
    runGit(['symbolic-ref', '--short', 'HEAD'], repoRoot).catch(() => ''),
    runGit(
      ['for-each-ref', '--format=%(objectname)\x1f%(*objectname)\x1f%(refname)'],
      repoRoot
    ).catch(() => '')
  ]);

  const headHash = headHashOut.trim() || null;
  const headBranch = headBranchOut.trim() || null;
  const byHash = Object.create(null);

  const ensureEntry = (hash) => {
    if (!byHash[hash]) {
      byHash[hash] = { heads: [], remotes: [], tags: [] };
    }
    return byHash[hash];
  };

  for (const line of refsOut.split(/\r?\n/)) {
    if (!line) continue;
    const [objHash, peeledHash, refname] = line.split('\x1f');
    const targetHash = peeledHash || objHash;
    if (!targetHash || !refname) continue;

    if (refname.startsWith('refs/heads/')) {
      ensureEntry(objHash).heads.push(refname.slice('refs/heads/'.length));
    } else if (refname.startsWith('refs/remotes/')) {
      const full = refname.slice('refs/remotes/'.length);
      if (full.endsWith('/HEAD')) continue;
      const slash = full.indexOf('/');
      const remote = slash > 0 ? full.slice(0, slash) : '';
      ensureEntry(objHash).remotes.push({ name: full, remote });
    } else if (refname.startsWith('refs/tags/')) {
      ensureEntry(targetHash).tags.push({
        name: refname.slice('refs/tags/'.length),
        annotated: Boolean(peeledHash)
      });
    }
  }

  return { headHash, headBranch, byHash };
}

async function loadUncommittedCount(repoRoot) {
  const statusOut = await runGit(['status', '--porcelain=v1', '-z'], repoRoot).catch(() => '');
  if (!statusOut) return 0;
  let count = 0;
  const entries = statusOut.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    count++;
    // Renames/copies have an extra NUL-terminated path
    if ((entry[0] === 'R' || entry[0] === 'C') && i + 1 < entries.length) {
      i++;
    }
  }
  return count;
}

async function loadStashes(repoRoot) {
  const raw = await runGit(
    ['stash', 'list', '--format=%H%x1f%P%x1f%gd%x1f%an%x1f%ae%x1f%at%x1f%s%x1e'],
    repoRoot
  ).catch(() => '');
  const byHash = new Map();
  if (!raw) return byHash;
  for (const record of raw.split('\x1e')) {
    const trimmed = record.replace(/^\r?\n+/, '');
    if (!trimmed) continue;
    const [hash, parentsStr, selector] = trimmed.split('\x1f');
    if (!hash) continue;
    const parents = parentsStr ? parentsStr.split(' ').filter(Boolean) : [];
    byHash.set(hash, {
      hash,
      selector: selector || 'stash@{0}',
      baseHash: parents[0] || null
    });
  }
  return byHash;
}

async function loadTotalCommitCount(repoRoot, options = {}) {
  const search = typeof options.search === 'string' ? options.search.trim() : '';
  const args = ['rev-list', '--count'];
  if (options.firstParentOnly) args.push('--first-parent');
  if (search) {
    args.push('--regexp-ignore-case', `--grep=${search}`);
  }
  if (options.showRemoteBranches === false) {
    args.push('--branches', '--tags', 'HEAD');
  } else {
    args.push('--all');
  }

  const out = await runGit(args, repoRoot).catch(() => '0');
  const parsed = Number.parseInt(out.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

async function loadCommitsPage(repoRoot, options = {}) {
  const maxCommits = Math.max(1, Math.min(Number(options.maxCommits) || 300, 1000));
  const skip = Math.max(0, Number(options.skip) || 0);
  const search = typeof options.search === 'string' ? options.search.trim() : '';

  const [refs, stashes, uncommittedCount, totalCommits] = await Promise.all([
    loadRefs(repoRoot),
    loadStashes(repoRoot),
    skip === 0 && !search ? loadUncommittedCount(repoRoot) : Promise.resolve(0),
    skip === 0 ? loadTotalCommitCount(repoRoot, options) : Promise.resolve(null)
  ]);

  const args = [
    'log',
    '--topo-order',
    `--max-count=${maxCommits + 1}`,
    `--skip=${skip}`,
    '--format=%H\x1f%P\x1f%an\x1f%ae\x1f%at\x1f%s\x1e'
  ];

  if (options.firstParentOnly) args.push('--first-parent');
  if (search) {
    args.push('--regexp-ignore-case', `--grep=${search}`);
  }
  if (options.showRemoteBranches === false) {
    args.push('--branches', '--tags', 'HEAD');
  } else {
    args.push('--all');
  }

  const raw = await runGit(args, repoRoot).catch((err) => {
    if (/does not have any commits yet/i.test(err.message)) return '';
    throw err;
  });

  const commits = [];
  if (skip === 0 && !search && uncommittedCount > 0) {
    commits.push({
      hash: UNCOMMITTED,
      parents: refs.headHash ? [refs.headHash] : [],
      author: '*',
      email: '',
      date: Math.floor(Date.now() / 1000),
      message: `Uncommitted Changes (${uncommittedCount})`,
      heads: [],
      remotes: [],
      tags: [],
      stash: null
    });
  }

  const records = raw.split('\x1e');
  let parsedCount = 0;
  for (const record of records) {
    const trimmed = record.replace(/^\r?\n+/, '');
    if (!trimmed) continue;
    if (parsedCount >= maxCommits) {
      parsedCount++;
      break;
    }
    const [hash, parentsStr, author, email, dateStr, ...subjectParts] = trimmed.split('\x1f');
    if (!hash) continue;
    const refInfo = refs.byHash[hash] || { heads: [], remotes: [], tags: [] };
    const stashInfo = stashes.get(hash) || null;
    const parsedParents = parentsStr ? parentsStr.split(' ').filter(Boolean) : [];
    commits.push({
      hash,
      parents: stashInfo && stashInfo.baseHash ? [stashInfo.baseHash] : parsedParents,
      author: author || '',
      email: email || '',
      date: Number(dateStr) || 0,
      message: subjectParts.join('\x1f').trim(),
      heads: refInfo.heads,
      remotes: refInfo.remotes,
      tags: refInfo.tags,
      stash: stashInfo
    });
    parsedCount++;
  }

  const moreAvailable = parsedCount > maxCommits;
  const resolvedTotal = totalCommits !== null
    ? (!moreAvailable ? parsedCount : Math.max(totalCommits, parsedCount))
    : null;

  return {
    repoRoot,
    headHash: refs.headHash,
    headBranch: refs.headBranch,
    commits,
    moreAvailable,
    totalCommits: resolvedTotal
  };
}

async function loadCommitDetails(repoRoot, hash) {
  if (hash === UNCOMMITTED) {
    const statusOut = await runGit(['status', '--short'], repoRoot).catch(() => '');
    const lines = statusOut.split(/\r?\n/).filter(Boolean);
    return {
      hash: UNCOMMITTED,
      body: '',
      files: lines.slice(0, 20).map((line) => ({
        status: line.slice(0, 2).trim() || 'M',
        path: line.slice(3).trim()
      })),
      totalFiles: lines.length
    };
  }

  const [showOut, filesOut] = await Promise.all([
    runGit(['show', '-s', '--format=%b', hash], repoRoot).catch(() => ''),
    runGit(['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', hash], repoRoot).catch(() => '')
  ]);

  const files = filesOut
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [status, ...rest] = line.split('\t');
      return { status: status || 'M', path: rest.join('\t') };
    });

  return {
    hash,
    body: showOut.trim(),
    files: files.slice(0, 15),
    totalFiles: files.length
  };
}

module.exports = {
  resolveRepoRoot,
  loadCommitsPage,
  loadCommitDetails
};
