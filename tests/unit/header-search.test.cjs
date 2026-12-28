'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockClassList(el) {
	const set = new Set();
	const sync = () => {
		el.className = Array.from(set).join(' ');
	};
	return {
		add(c) { set.add(c); sync(); },
		remove(c) { set.delete(c); sync(); },
		toggle(c, force) {
			if (force === undefined) {
				if (set.has(c)) set.delete(c);
				else set.add(c);
			} else if (force) {
				set.add(c);
			} else {
				set.delete(c);
			}
			sync();
			return set.has(c);
		},
		contains(c) { return set.has(c); }
	};
}

function createMockElement(tagName, id) {
	const el = {
		tagName: tagName.toUpperCase(),
		id: id || '',
		className: '',
		dataset: {},
		attributes: {},
		listeners: {},
		children: [],
		value: '',
		textContent: '',
		disabled: false,
		hidden: false,
		focused: false,
		selected: false,
		style: { setProperty() {} },
		setAttribute(k, v) { this.attributes[k] = String(v); },
		getAttribute(k) { return this.attributes[k] ?? null; },
		removeAttribute(k) { delete this.attributes[k]; },
		addEventListener(type, fn) {
			if (!this.listeners[type]) this.listeners[type] = [];
			this.listeners[type].push(fn);
		},
		dispatchEvent(evt) {
			const list = this.listeners[evt.type] || [];
			for (const fn of list) fn(evt);
		},
		focus() { this.focused = true; },
		blur() { this.focused = false; },
		select() { this.selected = true; },
		contains(other) { return other === this || this.children.includes(other); },
		querySelector(sel) {
			if (sel === '.header-search-panel') return this._panel || null;
			return null;
		}
	};
	el.classList = createMockClassList(el);
	return el;
}

function setupFindWidgetHarness(commits) {
	const findSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'webview', 'findWidget.js'), 'utf8');

	const widgetElem = createMockElement('div', 'findWidget');
	const toggleBtnElem = createMockElement('button', 'findToggleBtn');
	toggleBtnElem.setAttribute('aria-expanded', 'false');
	const panelElem = createMockElement('div', '');
	const inputElem = createMockElement('input', 'findInput');
	const caseSensitiveElem = createMockElement('button', 'findCaseSensitive');
	const regexElem = createMockElement('button', 'findRegex');
	const positionElem = createMockElement('span', 'findPosition');
	const prevElem = createMockElement('button', 'findPrev');
	const nextElem = createMockElement('button', 'findNext');
	const clearElem = createMockElement('button', 'findClose');
	const badgesRoot = createMockElement('div', 'commitBadges');

	widgetElem._panel = panelElem;
	widgetElem.children = [toggleBtnElem, panelElem, inputElem, caseSensitiveElem, regexElem, positionElem, prevElem, nextElem, clearElem];

	for (let i = 0; i < commits.length; i++) {
		const badge = createMockElement('button', '');
		badge.classList.add('commitBadge');
		badge.dataset.id = String(i);
		badgesRoot.children.push(badge);
	}

	const byId = {
		findWidget: widgetElem,
		findToggleBtn: toggleBtnElem,
		findInput: inputElem,
		findCaseSensitive: caseSensitiveElem,
		findRegex: regexElem,
		findPosition: positionElem,
		findPrev: prevElem,
		findNext: nextElem,
		findClose: clearElem,
		commitBadges: badgesRoot
	};

	const ctx = vm.createContext({
		UNCOMMITTED: '*',
		CLASS_ACTIVE: 'active',
		ATTR_ERROR: 'data-error',
		SVG_ICONS: { search: '<svg></svg>', arrowUp: '<svg></svg>', arrowDown: '<svg></svg>', close: '<svg></svg>' },
		workspaceState: { findIsCaseSensitive: false, findIsRegex: false },
		updateWorkspaceViewState(k, v) { ctx.workspaceState[k] = v; },
		alterClass(el, cls, add) { el.classList.toggle(cls, add); },
		handledEvent() {},
		modifyColourOpacity(c) { return c; },
		formatShortDate: () => ({ formatted: '28 Dec 2026', title: '28 Dec 2026' }),
		window: {
			setTimeout: (fn) => { fn(); return 1; },
			clearTimeout() {},
			requestAnimationFrame: (fn) => { fn(); }
		},
		document: {
			body: createMockElement('body', ''),
			activeElement: null,
			createElement: (tag) => createMockElement(tag, ''),
			getElementById: (id) => byId[id] || null
		}
	});

	vm.runInContext(findSrc + '\nthis.FindWidget = FindWidget;', ctx);

	const scrolledTo = [];
	let saveCount = 0;
	const view = {
		getCommits: () => commits,
		scrollToCommit: (hash) => { scrolledTo.push(hash); },
		saveState: () => { saveCount++; }
	};

	const widget = new ctx.FindWidget(view);
	return {
		widget,
		widgetElem,
		toggleBtnElem,
		inputElem,
		caseSensitiveElem,
		regexElem,
		positionElem,
		prevElem,
		nextElem,
		clearElem,
		badgesRoot,
		scrolledTo,
		getSaveCount: () => saveCount
	};
}

const SAMPLE_COMMITS = [
	{ hash: '1111111111111111111111111111111111111111', parents: [], author: 'Alice', email: 'alice@dev.io', date: 100, message: 'feat: header search icon', heads: ['main'], remotes: [], tags: [], stash: null },
	{ hash: '2222222222222222222222222222222222222222', parents: [], author: 'Bob', email: 'bob@dev.io', date: 90, message: 'fix: branch color highlight', heads: ['feature/ui'], remotes: [], tags: [], stash: null },
	{ hash: '3333333333333333333333333333333333333333', parents: [], author: 'Alice', email: 'alice@dev.io', date: 80, message: 'chore: cleanup styles', heads: [], remotes: [], tags: [], stash: null }
];

test('FindWidget is collapsed by default and expands only when search icon is clicked or Ctrl+F triggered', () => {
	const h = setupFindWidgetHarness(SAMPLE_COMMITS);

	assert.equal(h.widgetElem.classList.contains('is-open'), false);
	assert.equal(h.widget.isVisible(), false);
	assert.equal(h.toggleBtnElem.getAttribute('aria-expanded'), 'false');

	// Clicking search icon opens the search bar and focuses input
	h.toggleBtnElem.dispatchEvent({ type: 'click' });
	assert.equal(h.widgetElem.classList.contains('is-open'), true);
	assert.equal(h.widget.isVisible(), true);
	assert.equal(h.toggleBtnElem.getAttribute('aria-expanded'), 'true');
	assert.equal(h.inputElem.focused, true);
});

test('FindWidget searches commits, navigates matches, highlights badges, and collapses on close/Escape', () => {
	const h = setupFindWidgetHarness(SAMPLE_COMMITS);
	h.toggleBtnElem.dispatchEvent({ type: 'click' });

	// Type query matching commits 0 and 2 (author Alice)
	h.inputElem.value = 'Alice';
	h.inputElem.dispatchEvent({ type: 'input' });

	assert.equal(h.positionElem.textContent, '1 / 2');
	assert.equal(h.prevElem.disabled, false);
	assert.equal(h.nextElem.disabled, false);
	assert.equal(h.badgesRoot.classList.contains('has-find-matches'), true);
	assert.equal(h.badgesRoot.children[0].classList.contains('findMatch'), true);
	assert.equal(h.badgesRoot.children[0].classList.contains('findCurrentCommit'), true);
	assert.equal(h.badgesRoot.children[1].classList.contains('findMatch'), false);
	assert.equal(h.badgesRoot.children[2].classList.contains('findMatch'), true);
	assert.equal(h.badgesRoot.children[2].classList.contains('findCurrentCommit'), false);

	// Navigate to next match
	h.nextElem.dispatchEvent({ type: 'click' });
	assert.equal(h.positionElem.textContent, '2 / 2');
	assert.equal(h.badgesRoot.children[0].classList.contains('findCurrentCommit'), false);
	assert.equal(h.badgesRoot.children[2].classList.contains('findCurrentCommit'), true);
	assert.equal(h.scrolledTo[h.scrolledTo.length - 1], SAMPLE_COMMITS[2].hash);

	// Close via close button -> clears highlights and collapses back to icon
	h.clearElem.dispatchEvent({ type: 'click' });
	assert.equal(h.widgetElem.classList.contains('is-open'), false);
	assert.equal(h.widget.isVisible(), false);
	assert.equal(h.inputElem.value, '');
	assert.equal(h.positionElem.textContent, '');
	assert.equal(h.badgesRoot.classList.contains('has-find-matches'), false);
	assert.equal(h.badgesRoot.children[0].classList.contains('findMatch'), false);
	assert.equal(h.badgesRoot.children[2].classList.contains('findCurrentCommit'), false);

	// Re-open and close via Escape
	h.widget.show(true);
	assert.equal(h.widgetElem.classList.contains('is-open'), true);
	h.inputElem.dispatchEvent({ type: 'keydown', key: 'Escape' });
	assert.equal(h.widgetElem.classList.contains('is-open'), false);
});

test('Header layout and commit highlight CSS use single-row header and branch-own colors without yellow', () => {
	const toolbarCss = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'styles', 'toolbar.css'), 'utf8');
	const graphCss = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'styles', 'graph-theme.css'), 'utf8');
	const indexHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index.html'), 'utf8');

	// Single-row header: no wrapping
	assert.match(toolbarCss, /#gg-root\s+#controls\s*\{[^}]*flex-wrap:\s*nowrap;/s);
	// Collapsed by default, expanded only with .is-open
	assert.match(toolbarCss, /#gg-root\s+\.header-search-panel\s*\{[^}]*display:\s*none;/s);
	assert.match(toolbarCss, /#gg-root\s+#findWidget\.header-search\.is-open\s+\.header-search-panel\s*\{[^}]*display:\s*inline-flex;/s);

	// Commit highlights use --badge-branch-colour, not --color-warning (yellow)
	const findMatchBlock = graphCss.match(/#gg-root\s+\.commitBadge\.findMatch\s*\{[^}]*\}/s)?.[0] || '';
	const findCurrentBlock = graphCss.match(/#gg-root\s+\.commitBadge\.findCurrentCommit\s*\{[^}]*\}/s)?.[0] || '';
	assert.ok(findMatchBlock.includes('--badge-branch-colour'), 'findMatch should use --badge-branch-colour');
	assert.ok(!findMatchBlock.includes('--color-warning'), 'findMatch must not use yellow --color-warning');
	assert.ok(findCurrentBlock.includes('--badge-branch-colour'), 'findCurrentCommit should use --badge-branch-colour');

	// No duplicate legacy findWidget.css stylesheet in index.html
	assert.equal(indexHtml.includes('findWidget.css'), false);
	assert.equal((indexHtml.match(/id="findWidget"/g) || []).length, 1);

	// Refresh button moved from topbar-project-badge back into #controls header
	assert.equal(indexHtml.includes('id="topbar-project-refresh"'), false);
	assert.equal(indexHtml.includes('id="refreshBtn"'), true);

	// Branches & Remote Branches first on the left; Search, Theme, and Open Project on the right
	const controlsBlock = indexHtml.match(/<div id="controls">[\s\S]*?<\/div>\s*<div id="graph-viewport">/)?.[0] || '';
	const branchIdx = controlsBlock.indexOf('id="branchControl"');
	const remoteIdx = controlsBlock.indexOf('id="showRemoteBranchesControl"');
	const settingsIdx = controlsBlock.indexOf('id="settingsBtn"');
	const fetchIdx = controlsBlock.indexOf('id="fetchBtn"');
	const refreshIdx = controlsBlock.indexOf('id="refreshBtn"');
	const terminalIdx = controlsBlock.indexOf('id="terminalBtn"');
	const statsIdx = controlsBlock.indexOf('id="statsBtn"');
	const findIdx = controlsBlock.indexOf('id="findWidget"');
	const themeIdx = controlsBlock.indexOf('id="header-theme-toggle"');
	const openIdx = controlsBlock.indexOf('id="header-open-project"');
	assert.ok(
		settingsIdx > -1 && statsIdx > settingsIdx && fetchIdx > statsIdx &&
		terminalIdx > fetchIdx && remoteIdx > terminalIdx && branchIdx > remoteIdx &&
		findIdx > branchIdx && themeIdx > findIdx && refreshIdx > themeIdx && openIdx > refreshIdx,
		'Expected left tray (settings, stats, fetch, terminal, remote, branch) followed by right group (find, theme, refresh, open project)'
	);

	const overlaysCss = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'styles', 'overlays-theme.css'), 'utf8');
	assert.match(overlaysCss, /#settingsWidget\.active\s*\{[^}]*--control-height/s);

	// No white focus/appearance blink on search toggle or input
	assert.match(toolbarCss, /#gg-root\s+#findToggleBtn\.header-search-toggle:focus\s*\{[^}]*outline:\s*none;/s);
	assert.match(toolbarCss, /#gg-root\s+#findInput\.header-search-input\s*\{[^}]*appearance:\s*none;[^}]*outline:\s*none\s*!important;/s);

	// Dedicated fetchBranch icon replaces old download cloud icon
	const utilsTs = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'webview', 'utils.ts'), 'utf8');
	assert.ok(utilsTs.includes('fetchBranch:'), 'utils.ts should define SVG_ICONS.fetchBranch');

	// Zero-layout-shift search overlay + dynamic-ui-retrofit (@container + cqi + clamp)
	assert.match(toolbarCss, /#gg-root\s+#controls\s*\{[^}]*container-type:\s*inline-size;/s);
	assert.match(toolbarCss, /#gg-root\s+#findWidget\.header-search\s*\{[^}]*width:\s*var\(--icon-button-size\);/s);
	assert.match(toolbarCss, /#gg-root\s+\.header-search-panel\s*\{[^}]*position:\s*absolute;[^}]*clamp\(/s);
	assert.match(toolbarCss, /@container\s+header-controls\s+\(max-width:/);

	// Branches and Remote Branches collapse to icon buttons and expand consistently without resizing other header controls
	assert.equal(indexHtml.includes('id="branchToggleBtn"'), true);
	assert.equal(indexHtml.includes('id="remoteToggleBtn"'), true);
	assert.match(toolbarCss, /#gg-root\s+\.toolbar-expand-panel\s*\{[^}]*display:\s*none;[^}]*position:\s*absolute;[^}]*left:\s*0;/s);
	assert.match(toolbarCss, /#gg-root\s+#branchControl\.is-open\s+\.toolbar-icon-toggle,\s*#gg-root\s+#showRemoteBranchesControl\.is-open\s+\.toolbar-icon-toggle\s*\{[^}]*visibility:\s*hidden;/s);
	assert.match(toolbarCss, /#gg-root\s+#branchControl\.is-open\s+\.toolbar-expand-panel/);
	assert.match(toolbarCss, /#gg-root\s+#showRemoteBranchesControl\.is-open\s+\.toolbar-expand-panel/);
	assert.equal(toolbarCss.includes('#controls:has(#branchControl.is-open, #showRemoteBranchesControl.is-open)'), false);

	// Open Project & Light/Dark Theme toggle in header (and removed from sidebar)
	assert.equal(controlsBlock.includes('id="header-open-project"'), true);
	assert.equal(controlsBlock.includes('id="header-theme-toggle"'), true);
	assert.equal(indexHtml.includes('id="open-project"'), false);
	assert.equal(indexHtml.includes('id="theme-toggle"'), false);
	assert.match(toolbarCss, /#gg-root\s+#header-open-project\.header-open-project/);
	assert.match(toolbarCss, /#gg-root\s+#header-open-project\.header-open-project\.is-loading/);
	assert.match(toolbarCss, /#gg-root\s+#header-theme-toggle\.header-theme-toggle/);
	assert.match(toolbarCss, /html\[data-theme="light"\]\s+#gg-root\s+\.toolbar-icon-toggle/);
});
