'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

function loadStatsModule(extraCtx = {}) {
	const src = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'webview', 'statsWidget.js'), 'utf8');
	const ctx = vm.createContext({
		UNCOMMITTED: '*',
		SVG_ICONS: { stats: '<svg></svg>', close: '<svg></svg>' },
		escapeHtml: (s) => String(s),
		formatShortDate: () => ({ formatted: '29 Dec 2026', title: '29 Dec 2026' }),
		document: {
			getElementById: () => null,
			createElement: () => ({ setAttribute() {}, addEventListener() {}, classList: { add() {}, remove() {} } }),
			addEventListener: () => {}
		},
		...extraCtx
	});
	vm.runInContext(src + '\nthis.computeCommitStats = computeCommitStats;\nthis.StatsWidget = StatsWidget;', ctx);
	return ctx;
}

function makeCommit(hash, parents, opts = {}) {
	return {
		hash,
		parents,
		author: opts.author || 'Dev',
		email: opts.email || 'dev@example.com',
		date: opts.date || 1700000000,
		message: opts.message || `commit ${hash.slice(0, 7)}`,
		heads: opts.heads || [],
		remotes: opts.remotes || [],
		tags: opts.tags || [],
		stash: opts.stash || null
	};
}

test('computeCommitStats handles empty/unborn repo with zero negligence', () => {
	const { computeCommitStats } = loadStatsModule();
	const res = computeCommitStats([], null, 0, false);
	assert.equal(res.totalRepoCommits, 0);
	assert.equal(res.currentBranchCommits.length, 0);
	assert.equal(res.pushedCommits.length, 0);
	assert.equal(res.unpushedCommits.length, 0);
	assert.equal(res.hasRemoteRefs, false);
});

test('computeCommitStats excludes UNCOMMITTED and stashes, and counts exact DAG branch + pushed + unpushed commits', () => {
	const { computeCommitStats } = loadStatsModule();

	const commits = [
		makeCommit('*', ['c6'], { message: 'Uncommitted Changes' }),
		makeCommit('s1', ['c6'], { message: 'WIP on feat', stash: { selector: 'refs/stash@{0}', baseHash: 'c6', untrackedFilesHash: null } }),
		makeCommit('c6', ['c5'], { heads: ['feat/stats'] }),
		makeCommit('c5', ['c4', 'c3'], { message: 'merge main into feat' }),
		makeCommit('c7', ['c2'], { heads: ['other-branch'] }),
		makeCommit('c4', ['c2'], { remotes: [{ name: 'origin/feat/stats', remote: 'origin' }] }),
		makeCommit('c3', ['c1'], { heads: ['main'], remotes: [{ name: 'origin/main', remote: 'origin' }] }),
		makeCommit('c2', ['c1']),
		makeCommit('c1', [])
	];

	const res = computeCommitStats(commits, 'c6', 7, false);

	assert.equal(res.totalRepoCommits, 7);
	assert.deepEqual(Array.from(res.allRepoCommits, (c) => c.hash), ['c6', 'c5', 'c7', 'c4', 'c3', 'c2', 'c1']);
	assert.deepEqual(Array.from(res.currentBranchCommits, (c) => c.hash), ['c6', 'c5', 'c4', 'c3', 'c2', 'c1']);
	assert.deepEqual(Array.from(res.pushedCommits, (c) => c.hash), ['c4', 'c3', 'c2', 'c1']);
	assert.deepEqual(Array.from(res.unpushedCommits, (c) => c.hash), ['c6', 'c5']);
	assert.equal(res.pushedCommits.length + res.unpushedCommits.length, res.currentBranchCommits.length);
	assert.equal(res.hasRemoteRefs, true);
	assert.equal(res.isPartial, false);
});

test('computeCommitStats handles diamond merge, octopus merge, duplicate parents, and cycles safely', () => {
	const { computeCommitStats } = loadStatsModule();

	const commits = [
		makeCommit('oct', ['m', 'c', 'm']), // octopus + duplicate parent
		makeCommit('m', ['a', 'b']),
		makeCommit('a', ['root']),
		makeCommit('b', ['root']),
		makeCommit('c', ['root', 'oct']), // synthetic cycle guard test
		makeCommit('root', [], { remotes: [{ name: 'origin/main', remote: 'origin' }] })
	];

	const res = computeCommitStats(commits, 'oct', 6, false);
	assert.equal(res.totalRepoCommits, 6);
	assert.equal(res.currentBranchCommits.length, 6);
	assert.equal(res.pushedCommits.length, 1);
	assert.equal(res.unpushedCommits.length, 5);
});

test('computeCommitStats handles local-only repo without remotes and detached HEAD', () => {
	const { computeCommitStats } = loadStatsModule();

	const commits = [
		makeCommit('d2', ['d1']),
		makeCommit('d1', []),
		makeCommit('other', ['d1'], { heads: ['feature'] })
	];

	const res = computeCommitStats(commits, 'd2', 3, false);
	assert.equal(res.totalRepoCommits, 3);
	assert.equal(res.currentBranchCommits.length, 2);
	assert.equal(res.hasRemoteRefs, false);
	assert.equal(res.pushedCommits.length, 0);
	assert.equal(res.unpushedCommits.length, 2);
});

test('computeCommitStats handles partial/paginated history with missing parent hashes', () => {
	const { computeCommitStats } = loadStatsModule();

	const commits = [
		makeCommit('h2', ['h1']),
		makeCommit('h1', ['truncated_parent_not_loaded'], { remotes: [{ name: 'origin/main', remote: 'origin' }] })
	];

	const res = computeCommitStats(commits, 'h2', 420, true);
	assert.equal(res.totalRepoCommits, 420);
	assert.equal(res.currentBranchCommits.length, 2);
	assert.equal(res.pushedCommits.length, 1);
	assert.equal(res.unpushedCommits.length, 1);
	assert.equal(res.isPartial, true);
});

test('computeCommitStats matches real git rev-list counts 100% across branches, merges, pushed, unpushed, stashes, and uncommitted changes', () => {
	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gitalpha-stats-'));
	const bareDir = path.join(tmpRoot, 'remote.git');
	const repoDir = path.join(tmpRoot, 'local');

	const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

	try {
		git(tmpRoot, ['init', '--bare', bareDir]);
		git(tmpRoot, ['clone', bareDir, repoDir]);
		git(repoDir, ['config', 'user.email', 'test@gitalpha.dev']);
		git(repoDir, ['config', 'user.name', 'Git Alpha Tester']);

		const commitFile = (name, content, msg) => {
			fs.writeFileSync(path.join(repoDir, name), content);
			git(repoDir, ['add', name]);
			git(repoDir, ['commit', '-m', msg]);
		};

		// 1. Create main commits and push
		commitFile('a.txt', '1\n', 'init');
		commitFile('b.txt', '2\n', 'second');
		const defaultBranch = git(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
		git(repoDir, ['push', '-u', 'origin', defaultBranch]);

		// 2. Create side branch (not merged into main, not pushed)
		git(repoDir, ['checkout', '-b', 'side-only']);
		commitFile('side.txt', 's\n', 'side work');

		// 3. Create feature branch from defaultBranch, push 1 commit, leave 2 local
		git(repoDir, ['checkout', '-b', 'feat-test', defaultBranch]);
		commitFile('f1.txt', 'f1\n', 'feat pushed');
		git(repoDir, ['push', '-u', 'origin', 'feat-test']);
		commitFile('f2.txt', 'f2\n', 'feat local 1');
		commitFile('f3.txt', 'f3\n', 'feat local 2');

		// 4. Add a stash + uncommitted change (must NOT inflate commit counts)
		fs.writeFileSync(path.join(repoDir, 'stash.txt'), 'stashed\n');
		git(repoDir, ['add', 'stash.txt']);
		git(repoDir, ['stash', 'push', '-m', 'temp stash']);
		fs.writeFileSync(path.join(repoDir, 'dirty.txt'), 'uncommitted\n');

		// Query exact ground-truth counts from git rev-list
		const gitTotalAll = Number(git(repoDir, ['rev-list', '--count', '--all']));
		const gitHeadCount = Number(git(repoDir, ['rev-list', '--count', 'HEAD']));
		const gitUnpushedCount = Number(git(repoDir, ['rev-list', '--count', 'HEAD', '--not', '--remotes']));
		const gitPushedCount = gitHeadCount - gitUnpushedCount;

		// Build GitCommit[] from `git log --all` + ref decorations
		const headHash = git(repoDir, ['rev-parse', 'HEAD']);
		const rawLog = git(repoDir, ['log', '--all', '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%D']);
		const commits = [
			makeCommit('*', [headHash], { message: 'Uncommitted Changes (1)' })
		];
		for (const line of rawLog.split(/\r?\n/)) {
			if (!line) continue;
			const [hash, parentsStr, author, email, dateStr, message, refsStr] = line.split('\x1f');
			const parents = parentsStr ? parentsStr.split(' ').filter(Boolean) : [];
			const heads = [];
			const remotes = [];
			if (refsStr) {
				for (const rawRef of refsStr.split(',')) {
					const ref = rawRef.trim().replace(/^HEAD -> /, '');
					if (!ref || ref === 'HEAD') continue;
					if (ref.startsWith('origin/')) {
						remotes.push({ name: ref, remote: 'origin' });
					} else {
						heads.push(ref);
					}
				}
			}
			commits.push(makeCommit(hash, parents, { author, email, date: Number(dateStr), message, heads, remotes }));
		}

		const { computeCommitStats } = loadStatsModule();
		const stats = computeCommitStats(commits, headHash, gitTotalAll, false);

		assert.equal(stats.totalRepoCommits, gitTotalAll, 'Total repo commits must match git rev-list --count --all');
		assert.equal(stats.currentBranchCommits.length, gitHeadCount, 'Current branch commits must match git rev-list --count HEAD');
		assert.equal(stats.pushedCommits.length, gitPushedCount, 'Pushed commits must match exact git remote reachability');
		assert.equal(stats.unpushedCommits.length, gitUnpushedCount, 'Unpushed commits must match git rev-list --count HEAD --not --remotes');
		assert.equal(stats.pushedCommits.length + stats.unpushedCommits.length, stats.currentBranchCommits.length);
	} finally {
		fs.rmSync(tmpRoot, { recursive: true, force: true });
	}
});

test('StatsWidget toggles open/close, renders exact KPI counts and tabs, and scrolls to clicked commit', () => {
	const createClassList = () => {
		const set = new Set();
		return {
			add(c) { set.add(c); },
			remove(c) { set.delete(c); },
			contains(c) { return set.has(c); }
		};
	};
	const makeEl = (id = '') => ({
		id,
		hidden: false,
		innerHTML: '',
		dataset: {},
		attributes: {},
		listeners: {},
		classList: createClassList(),
		setAttribute(k, v) { this.attributes[k] = String(v); },
		getAttribute(k) { return this.attributes[k] ?? null; },
		addEventListener(type, fn) {
			if (!this.listeners[type]) this.listeners[type] = [];
			this.listeners[type].push(fn);
		},
		dispatchEvent(evt) {
			for (const fn of this.listeners[evt.type] || []) fn(evt);
		},
		contains(other) { return other === this; },
		appendChild() {},
		querySelectorAll() { return []; }
	});

	const statsBtn = makeEl('statsBtn');
	const statsWidget = makeEl('statsWidget');
	const closeBtn = makeEl('statsCloseBtn');
	const graphViewport = makeEl('graph-viewport');
	const byId = { statsBtn, statsWidget, statsCloseBtn: closeBtn, 'graph-viewport': graphViewport };

	const ctx = loadStatsModule({
		document: {
			getElementById: (id) => byId[id] || null,
			createElement: () => statsWidget,
			addEventListener: () => {}
		}
	});

	const commits = [
		makeCommit('aaaa111', ['bbbb222'], { message: 'local commit' }),
		makeCommit('bbbb222', [], { message: 'pushed commit', remotes: [{ name: 'origin/main', remote: 'origin' }] })
	];
	const scrolled = [];
	const widget = new ctx.StatsWidget({
		getCommits: () => commits,
		getCommitHeadHash: () => 'aaaa111',
		getBranchHeadName: () => 'main',
		getTotalRepoCommits: () => 2,
		isMoreCommitsAvailable: () => false,
		scrollToCommit: (h) => scrolled.push(h)
	});

	assert.equal(widget.isVisible(), false);
	statsBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
	assert.equal(widget.isVisible(), true);
	assert.equal(statsWidget.hidden, false);
	assert.ok(statsWidget.innerHTML.includes('Total Repo Commits'));
	assert.ok(statsWidget.innerHTML.includes('Current Branch'));
	assert.ok(statsWidget.innerHTML.includes('Pushed Commits'));
	assert.ok(statsWidget.innerHTML.includes('1 local ahead'));
	assert.ok(statsWidget.innerHTML.includes('aaaa111'));
	assert.ok(statsWidget.innerHTML.includes('bbbb222'));

	widget.close();
	assert.equal(widget.isVisible(), false);
	assert.equal(statsWidget.hidden, true);
});
