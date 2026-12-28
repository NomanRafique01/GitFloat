const CLASS_FIND_CURRENT_COMMIT = 'findCurrentCommit';
const CLASS_FIND_MATCH = 'findMatch';

interface FindWidgetState {
	readonly text: string;
	readonly currentHash: string | null;
	readonly visible: boolean;
}

interface FindMatchResult {
	readonly indices: number[];
	readonly error: string | null;
}

/**
 * Pure, zero-DOM commit search across all commit fields (subject, hash, author, email,
 * branches, remotes, tags, stash selector, and formatted date).
 */
function findMatchingCommitIndices(
	commits: ReadonlyArray<GG.GitCommit>,
	query: string,
	isCaseSensitive: boolean,
	isRegex: boolean,
	formatDate: (unixSecs: number) => string = (unixSecs) => formatShortDate(unixSecs).formatted
): FindMatchResult {
	if (query === '') {
		return { indices: [], error: null };
	}

	let regex: RegExp | null = null;
	const needle = isCaseSensitive ? query : query.toLowerCase();

	if (isRegex) {
		try {
			regex = new RegExp(query, 'u' + (isCaseSensitive ? '' : 'i'));
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : String(e);
			return { indices: [], error: msg };
		}
		if (regex.test('')) {
			return { indices: [], error: 'Cannot use a regular expression which has zero length matches' };
		}
	}

	const matchesText = (val: string): boolean => {
		if (!val) return false;
		if (regex !== null) return regex.test(val);
		return (isCaseSensitive ? val : val.toLowerCase()).indexOf(needle) !== -1;
	};

	const indices: number[] = [];
	for (let i = 0; i < commits.length; i++) {
		const c = commits[i];
		if (c.hash === UNCOMMITTED) continue;

		if (
			matchesText(c.message) ||
			matchesText(c.hash) ||
			matchesText(c.author) ||
			matchesText(c.email) ||
			c.heads.some((h) => matchesText(h)) ||
			c.remotes.some((r) => matchesText(r.name)) ||
			c.tags.some((t) => matchesText(t.name)) ||
			(c.stash !== null && matchesText(c.stash.selector)) ||
			matchesText(formatDate(c.date))
		) {
			indices.push(i);
		}
	}

	return { indices, error: null };
}

/**
 * Implements the Git Graph View's inline Header Search System.
 */
class FindWidget {
	private readonly view: GitGraphView;
	private text: string = '';
	private matches: { index: number; hash: string }[] = [];
	private matchIndexSet: Set<number> = new Set();
	private position: number = -1;

	private readonly widgetElem: HTMLElement;
	private readonly toggleBtnElem: HTMLButtonElement;
	private readonly inputElem: HTMLInputElement;
	private readonly caseSensitiveElem: HTMLButtonElement;
	private readonly regexElem: HTMLButtonElement;
	private readonly positionElem: HTMLElement;
	private readonly prevElem: HTMLButtonElement;
	private readonly nextElem: HTMLButtonElement;
	private readonly clearElem: HTMLButtonElement;
	private open: boolean = false;

	constructor(view: GitGraphView) {
		this.view = view;
		const existing = document.getElementById('findWidget');
		if (existing !== null) {
			this.widgetElem = existing;
		} else {
			this.widgetElem = document.createElement('div');
			this.widgetElem.id = 'findWidget';
			this.widgetElem.className = 'header-search';
			document.body.appendChild(this.widgetElem);
		}

		this.widgetElem.innerHTML =
			'<button type="button" id="findToggleBtn" class="header-search-toggle" title="Search commits (Ctrl+F)" aria-label="Search commits" aria-expanded="false">' +
				SVG_ICONS.search +
			'</button>' +
			'<div class="header-search-panel">' +
				'<span class="header-search-icon" aria-hidden="true">' + SVG_ICONS.search + '</span>' +
				'<input id="findInput" class="header-search-input" type="search" placeholder="Search commits..." aria-label="Search commits" />' +
				'<span id="findPosition" class="header-search-count" aria-live="polite"></span>' +
				'<button type="button" id="findCaseSensitive" class="header-search-btn" title="Match Case">Aa</button>' +
				'<button type="button" id="findRegex" class="header-search-btn" title="Use Regular Expression">.*</button>' +
				'<button type="button" id="findPrev" class="header-search-btn" title="Previous match (Shift+Enter)" aria-label="Previous match" disabled>' + SVG_ICONS.arrowUp + '</button>' +
				'<button type="button" id="findNext" class="header-search-btn" title="Next match (Enter)" aria-label="Next match" disabled>' + SVG_ICONS.arrowDown + '</button>' +
				'<button type="button" id="findClose" class="header-search-btn" title="Close search (Escape)" aria-label="Close search">' + SVG_ICONS.close + '</button>' +
			'</div>';

		this.toggleBtnElem = <HTMLButtonElement>document.getElementById('findToggleBtn')!;
		this.inputElem = <HTMLInputElement>document.getElementById('findInput')!;
		this.caseSensitiveElem = <HTMLButtonElement>document.getElementById('findCaseSensitive')!;
		this.regexElem = <HTMLButtonElement>document.getElementById('findRegex')!;
		this.positionElem = document.getElementById('findPosition')!;
		this.prevElem = <HTMLButtonElement>document.getElementById('findPrev')!;
		this.nextElem = <HTMLButtonElement>document.getElementById('findNext')!;
		this.clearElem = <HTMLButtonElement>document.getElementById('findClose')!;

		this.toggleBtnElem.addEventListener('click', () => {
			this.show(true);
		});

		this.widgetElem.addEventListener('focusout', () => {
			if (!this.open || this.text !== '' || this.inputElem.value !== '') return;
			window.requestAnimationFrame(() => {
				if (this.open && this.text === '' && this.inputElem.value === '' && !this.widgetElem.contains(document.activeElement)) {
					this.close();
				}
			});
		});

		let inputTimer: number | null = null;
		this.inputElem.addEventListener('input', () => {
			if (inputTimer !== null) window.clearTimeout(inputTimer);
			inputTimer = window.setTimeout(() => {
				inputTimer = null;
				if (this.text !== this.inputElem.value) {
					this.text = this.inputElem.value;
					this.runSearch(this.getCurrentHash(), true);
				}
			}, 120);
		});

		this.inputElem.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' && this.text !== '') {
				if (inputTimer !== null) {
					window.clearTimeout(inputTimer);
					inputTimer = null;
					if (this.text !== this.inputElem.value) {
						this.text = this.inputElem.value;
						this.runSearch(this.getCurrentHash(), false);
					}
				}
				if (e.shiftKey) {
					this.prev();
				} else {
					this.next();
				}
				handledEvent(e);
			} else if (e.key === 'Escape') {
				this.close();
				handledEvent(e);
			}
		});

		alterClass(this.caseSensitiveElem, CLASS_ACTIVE, workspaceState.findIsCaseSensitive);
		this.caseSensitiveElem.addEventListener('click', () => {
			updateWorkspaceViewState('findIsCaseSensitive', !workspaceState.findIsCaseSensitive);
			alterClass(this.caseSensitiveElem, CLASS_ACTIVE, workspaceState.findIsCaseSensitive);
			this.runSearch(this.getCurrentHash(), true);
		});

		alterClass(this.regexElem, CLASS_ACTIVE, workspaceState.findIsRegex);
		this.regexElem.addEventListener('click', () => {
			updateWorkspaceViewState('findIsRegex', !workspaceState.findIsRegex);
			alterClass(this.regexElem, CLASS_ACTIVE, workspaceState.findIsRegex);
			this.runSearch(this.getCurrentHash(), true);
		});

		this.prevElem.addEventListener('click', () => this.prev());
		this.nextElem.addEventListener('click', () => this.next());
		this.clearElem.addEventListener('click', () => this.close());
	}

	public show(_transition: boolean) {
		this.open = true;
		this.widgetElem.classList.add('is-open');
		this.toggleBtnElem.setAttribute('aria-expanded', 'true');
		this.inputElem.focus();
		this.inputElem.select();
	}

	public close() {
		const wasOpen = this.open;
		this.open = false;
		this.widgetElem.classList.remove('is-open');
		this.toggleBtnElem.setAttribute('aria-expanded', 'false');
		if (!wasOpen && this.text === '' && this.inputElem.value === '' && this.matches.length === 0) {
			return;
		}
		this.text = '';
		this.inputElem.value = '';
		this.matches = [];
		this.matchIndexSet.clear();
		this.position = -1;
		this.widgetElem.removeAttribute(ATTR_ERROR);
		this.positionElem.textContent = '';
		this.prevElem.disabled = true;
		this.nextElem.disabled = true;
		this.applyBadgeHighlights();
		this.view.saveState();
	}

	public refresh() {
		if (this.text !== '') {
			this.runSearch(this.getCurrentHash(), false);
		}
	}

	public setColour(colour: string) {
		document.body.style.setProperty('--git-graph-findMatch', colour);
		document.body.style.setProperty('--git-graph-findMatchCommit', modifyColourOpacity(colour, 0.5));
	}

	public getState(): FindWidgetState {
		return {
			text: this.text,
			currentHash: this.getCurrentHash(),
			visible: this.text !== ''
		};
	}

	public getCurrentHash(): string | null {
		return this.position > -1 && this.position < this.matches.length
			? this.matches[this.position].hash
			: null;
	}

	public restoreState(state: FindWidgetState) {
		if (!state.text) return;
		this.open = true;
		this.widgetElem.classList.add('is-open');
		this.toggleBtnElem.setAttribute('aria-expanded', 'true');
		this.text = state.text;
		this.inputElem.value = this.text;
		this.runSearch(state.currentHash, false);
	}

	public isVisible(): boolean {
		return this.open || this.text !== '';
	}

	private runSearch(goToCommitHash: string | null, scrollToCommit: boolean) {
		if (this.text === '') {
			this.matches = [];
			this.matchIndexSet.clear();
			this.position = -1;
			this.widgetElem.removeAttribute(ATTR_ERROR);
			this.positionElem.textContent = '';
			this.prevElem.disabled = true;
			this.nextElem.disabled = true;
			this.applyBadgeHighlights();
			this.view.saveState();
			return;
		}

		const commits = this.view.getCommits();
		const res = findMatchingCommitIndices(
			commits,
			this.text,
			workspaceState.findIsCaseSensitive,
			workspaceState.findIsRegex
		);

		if (res.error !== null) {
			this.widgetElem.setAttribute(ATTR_ERROR, res.error);
			this.matches = [];
			this.matchIndexSet.clear();
		} else {
			this.widgetElem.removeAttribute(ATTR_ERROR);
			this.matches = res.indices.map((idx) => ({ index: idx, hash: commits[idx].hash }));
			this.matchIndexSet = new Set(res.indices);
		}

		this.prevElem.disabled = this.matches.length === 0;
		this.nextElem.disabled = this.matches.length === 0;

		let newPos = -1;
		if (this.matches.length > 0) {
			newPos = 0;
			if (goToCommitHash !== null) {
				const found = this.matches.findIndex((m) => m.hash === goToCommitHash);
				if (found > -1) newPos = found;
			}
		}

		this.updatePosition(newPos, scrollToCommit);
	}

	private updatePosition(position: number, scrollToCommit: boolean) {
		this.position = position;
		this.positionElem.textContent = this.text === ''
			? ''
			: (this.matches.length > 0 ? (this.position + 1) + ' / ' + this.matches.length : '0');

		this.applyBadgeHighlights();

		if (this.position > -1 && scrollToCommit) {
			this.view.scrollToCommit(this.matches[this.position].hash, false);
		}
		this.view.saveState();
	}

	private applyBadgeHighlights() {
		const badgesRoot = document.getElementById('commitBadges');
		if (!badgesRoot) return;
		badgesRoot.classList.toggle('has-find-matches', this.matches.length > 0);
		const currentIdx = this.position > -1 && this.position < this.matches.length
			? this.matches[this.position].index
			: -1;
		const children = badgesRoot.children;
		for (let i = 0; i < children.length; i++) {
			const el = <HTMLElement>children[i];
			const id = parseInt(el.dataset.id || '-1', 10);
			const isMatch = this.matchIndexSet.has(id);
			const isCurrent = id === currentIdx;
			el.classList.toggle(CLASS_FIND_MATCH, isMatch);
			el.classList.toggle(CLASS_FIND_CURRENT_COMMIT, isCurrent);
		}
	}

	private prev() {
		if (this.matches.length === 0) return;
		this.updatePosition(this.position > 0 ? this.position - 1 : this.matches.length - 1, true);
	}

	private next() {
		if (this.matches.length === 0) return;
		this.updatePosition(this.position < this.matches.length - 1 ? this.position + 1 : 0, true);
	}
}
