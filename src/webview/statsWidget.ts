type CommitStatsTab = 'all' | 'branch' | 'pushed' | 'unpushed';

interface CommitStatsResult {
	readonly totalRepoCommits: number;
	readonly allRepoCommits: ReadonlyArray<GG.GitCommit>;
	readonly currentBranchCommits: ReadonlyArray<GG.GitCommit>;
	readonly pushedCommits: ReadonlyArray<GG.GitCommit>;
	readonly unpushedCommits: ReadonlyArray<GG.GitCommit>;
	readonly pushedHashSet: ReadonlySet<string>;
	readonly branchHashSet: ReadonlySet<string>;
	readonly hasRemoteRefs: boolean;
	readonly isPartial: boolean;
}

/**
 * Computes exact commit statistics across the loaded commit DAG:
 * - Excludes uncommitted working-tree entry (`UNCOMMITTED`) and stash entries (`c.stash !== null`).
 * - Computes `currentBranchCommits` via full DAG parent traversal from `commitHead` (handles merges without double-counting).
 * - Computes `pushedCommits` and `unpushedCommits` on the current branch via DAG reachability from remote tracking refs,
 *   guaranteeing `pushedCommits.length + unpushedCommits.length === currentBranchCommits.length`.
 */
function computeCommitStats(
	commits: ReadonlyArray<GG.GitCommit>,
	commitHead: string | null,
	backendTotalCommits: number,
	moreCommitsAvailable: boolean
): CommitStatsResult {
	const allRepoCommits: GG.GitCommit[] = [];
	const commitByHash = new Map<string, GG.GitCommit>();

	for (let i = 0; i < commits.length; i++) {
		const c = commits[i];
		if (c.hash === UNCOMMITTED || c.stash !== null) continue;
		allRepoCommits.push(c);
		commitByHash.set(c.hash, c);
	}

	const collectReachable = (startHashes: ReadonlyArray<string>): Set<string> => {
		const visited = new Set<string>();
		const queue: string[] = [];
		for (let i = 0; i < startHashes.length; i++) {
			const h = startHashes[i];
			if (h && !visited.has(h) && commitByHash.has(h)) {
				visited.add(h);
				queue.push(h);
			}
		}
		for (let head = 0; head < queue.length; head++) {
			const commit = commitByHash.get(queue[head]);
			if (!commit) continue;
			for (let p = 0; p < commit.parents.length; p++) {
				const parentHash = commit.parents[p];
				if (parentHash && !visited.has(parentHash) && commitByHash.has(parentHash)) {
					visited.add(parentHash);
					queue.push(parentHash);
				}
			}
		}
		return visited;
	};

	const branchHashSet = commitHead ? collectReachable([commitHead]) : new Set<string>();

	const remoteTipHashes: string[] = [];
	for (let i = 0; i < allRepoCommits.length; i++) {
		if (allRepoCommits[i].remotes.length > 0) {
			remoteTipHashes.push(allRepoCommits[i].hash);
		}
	}
	const hasRemoteRefs = remoteTipHashes.length > 0;
	const pushedHashSet = hasRemoteRefs ? collectReachable(remoteTipHashes) : new Set<string>();

	const currentBranchCommits: GG.GitCommit[] = [];
	const pushedCommits: GG.GitCommit[] = [];
	const unpushedCommits: GG.GitCommit[] = [];

	for (let i = 0; i < allRepoCommits.length; i++) {
		const c = allRepoCommits[i];
		if (!branchHashSet.has(c.hash)) continue;
		currentBranchCommits.push(c);
		if (pushedHashSet.has(c.hash)) {
			pushedCommits.push(c);
		} else {
			unpushedCommits.push(c);
		}
	}

	const totalRepoCommits = moreCommitsAvailable
		? Math.max(backendTotalCommits, allRepoCommits.length)
		: allRepoCommits.length;

	return {
		totalRepoCommits,
		allRepoCommits,
		currentBranchCommits,
		pushedCommits,
		unpushedCommits,
		pushedHashSet,
		branchHashSet,
		hasRemoteRefs,
		isPartial: moreCommitsAvailable
	};
}

class StatsWidget {
	private readonly view: GitGraphView;
	private readonly btnElem: HTMLButtonElement;
	private readonly panelElem: HTMLElement;
	private open: boolean = false;
	private activeTab: CommitStatsTab = 'branch';

	constructor(view: GitGraphView) {
		this.view = view;
		this.btnElem = <HTMLButtonElement>document.getElementById('statsBtn')!;
		this.btnElem.innerHTML = SVG_ICONS.stats;

		const existing = document.getElementById('statsWidget');
		if (existing !== null) {
			this.panelElem = existing;
		} else {
			this.panelElem = document.createElement('section');
			this.panelElem.id = 'statsWidget';
			this.panelElem.className = 'stats-widget';
			this.panelElem.setAttribute('role', 'dialog');
			this.panelElem.setAttribute('aria-label', 'Commit Statistics');
			this.panelElem.hidden = true;
			(document.getElementById('graph-viewport') || document.getElementById('view'))?.appendChild(this.panelElem);
		}

		this.btnElem.addEventListener('click', (e) => {
			e.stopPropagation();
			if (this.open) {
				this.close();
			} else {
				this.show();
			}
		});

		document.addEventListener('click', (e) => {
			if (!this.open) return;
			const target = <Node | null>e.target;
			if (target && !this.panelElem.contains(target) && !this.btnElem.contains(target)) {
				this.close();
			}
		});
	}

	public isVisible(): boolean {
		return this.open;
	}

	public show() {
		this.open = true;
		this.panelElem.hidden = false;
		this.panelElem.classList.add('is-open');
		this.btnElem.classList.add('is-active');
		this.btnElem.setAttribute('aria-expanded', 'true');
		this.render();
	}

	public close() {
		if (!this.open) return;
		this.open = false;
		this.panelElem.classList.remove('is-open');
		this.panelElem.hidden = true;
		this.btnElem.classList.remove('is-active');
		this.btnElem.setAttribute('aria-expanded', 'false');
		if (typeof this.view.clearHighlightedCommits === 'function') {
			this.view.clearHighlightedCommits();
		}
	}

	public refresh() {
		if (this.open) {
			this.render();
		}
	}

	private render() {
		const stats = computeCommitStats(
			this.view.getCommits(),
			this.view.getCommitHeadHash(),
			this.view.getTotalRepoCommits(),
			this.view.isMoreCommitsAvailable()
		);
		const branchName = this.view.getBranchHeadName() || 'HEAD';

		const listForTab = this.activeTab === 'all'
			? stats.allRepoCommits
			: this.activeTab === 'branch'
				? stats.currentBranchCommits
				: this.activeTab === 'pushed'
					? stats.pushedCommits
					: stats.unpushedCommits;

		const rowsHtml = listForTab.length > 0
			? listForTab.map((c) => {
				const shortHash = escapeHtml(c.hash.substring(0, 7));
				const msg = escapeHtml(c.message || '(no commit message)');
				const author = escapeHtml(c.author || '');
				const dateText = escapeHtml(formatShortDate(c.date).formatted || '');
				const isPushed = stats.pushedHashSet.has(c.hash);
				const isOnBranch = stats.branchHashSet.has(c.hash);
				const badgeHtml = isPushed
					? '<span class="stats-commit-state is-pushed">Pushed</span>'
					: (isOnBranch && stats.hasRemoteRefs
						? '<span class="stats-commit-state is-unpushed">Local</span>'
						: '');

				return '<button type="button" class="stats-commit-row" data-hash="' + escapeHtml(c.hash) + '">' +
					'<code class="stats-commit-hash">' + shortHash + '</code>' +
					'<span class="stats-commit-msg" title="' + msg + '">' + msg + '</span>' +
					badgeHtml +
					'<span class="stats-commit-meta">' + author + (dateText ? ' · ' + dateText : '') + '</span>' +
				'</button>';
			}).join('')
			: '<div class="stats-empty">No commits in this category.</div>';

		this.panelElem.innerHTML =
			'<header class="stats-header">' +
				'<div class="stats-title-group">' +
					'<h2 class="stats-title">Commit Statistics</h2>' +
					'<span class="stats-branch-pill">' + escapeHtml(branchName) + '</span>' +
				'</div>' +
				'<button type="button" id="statsCloseBtn" class="stats-close-btn" aria-label="Close statistics" title="Close (Esc)">' + SVG_ICONS.close + '</button>' +
			'</header>' +
			'<div class="stats-kpis">' +
				'<div class="stats-kpi">' +
					'<span class="stats-kpi-label">Total Repo Commits</span>' +
					'<strong class="stats-kpi-value">' + stats.totalRepoCommits.toLocaleString() + '</strong>' +
				'</div>' +
				'<div class="stats-kpi">' +
					'<span class="stats-kpi-label">Current Branch</span>' +
					'<strong class="stats-kpi-value">' + stats.currentBranchCommits.length.toLocaleString() + '</strong>' +
				'</div>' +
				'<div class="stats-kpi stats-kpi--accent">' +
					'<span class="stats-kpi-label">Pushed Commits</span>' +
					'<strong class="stats-kpi-value">' + stats.pushedCommits.length.toLocaleString() + '</strong>' +
					(stats.hasRemoteRefs
						? '<span class="stats-kpi-sub">' + stats.unpushedCommits.length.toLocaleString() + ' local ahead</span>'
						: '<span class="stats-kpi-sub">No remote refs</span>') +
				'</div>' +
			'</div>' +
			(stats.isPartial ? '<div class="stats-partial-note">Showing loaded commits (' + stats.allRepoCommits.length.toLocaleString() + ' of ' + stats.totalRepoCommits.toLocaleString() + ')</div>' : '') +
			'<div class="stats-tabs" role="tablist" aria-label="Commit statistic categories">' +
				this.renderTab('branch', 'Current Branch', stats.currentBranchCommits.length) +
				this.renderTab('pushed', 'Pushed', stats.pushedCommits.length) +
				this.renderTab('unpushed', 'Unpushed', stats.unpushedCommits.length) +
				this.renderTab('all', 'All Repo', stats.totalRepoCommits) +
			'</div>' +
			'<div class="stats-list" role="list">' + rowsHtml + '</div>';

		const closeBtn = document.getElementById('statsCloseBtn');
		if (closeBtn) {
			closeBtn.addEventListener('click', () => this.close());
		}

		const tabButtons = this.panelElem.querySelectorAll<HTMLButtonElement>('.stats-tab');
		for (let i = 0; i < tabButtons.length; i++) {
			tabButtons[i].addEventListener('click', () => {
				const tab = <CommitStatsTab>tabButtons[i].dataset.tab;
				if (!tab) return;
				if (tab === 'pushed' || tab === 'unpushed') {
					this.activeTab = tab;
					const targetCommits = tab === 'pushed' ? stats.pushedCommits : stats.unpushedCommits;
					const hashes = targetCommits.map((c) => c.hash);
					this.close();
					if (hashes.length > 0 && typeof this.view.highlightCommits === 'function') {
						this.view.highlightCommits(hashes, true, 5000);
					}
					return;
				}
				if (tab !== this.activeTab) {
					this.activeTab = tab;
					if (typeof this.view.clearHighlightedCommits === 'function') {
						this.view.clearHighlightedCommits();
					}
					this.render();
				}
			});
		}

		const commitRows = this.panelElem.querySelectorAll<HTMLButtonElement>('.stats-commit-row');
		for (let i = 0; i < commitRows.length; i++) {
			commitRows[i].addEventListener('click', () => {
				const hash = commitRows[i].dataset.hash;
				if (hash) {
					this.close();
					if (typeof this.view.highlightCommit === 'function') {
						this.view.highlightCommit(hash);
					} else {
						this.view.scrollToCommit(hash, true, true);
					}
				}
			});
		}
	}

	private renderTab(id: CommitStatsTab, label: string, count: number): string {
		const active = this.activeTab === id;
		return '<button type="button" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" class="stats-tab' + (active ? ' is-active' : '') + '" data-tab="' + id + '">' +
			'<span>' + label + '</span>' +
			'<span class="stats-tab-count">' + count.toLocaleString() + '</span>' +
		'</button>';
	}
}
