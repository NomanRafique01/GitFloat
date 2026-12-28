const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadBadgeLayoutModule() {
	const code = fs.readFileSync(path.join(__dirname, '../../dist/webview/badgeLayout.js'), 'utf8');
	const context = { Math };
	vm.createContext(context);
	vm.runInContext(code, context);
	return context;
}

function loadGraphModule(mode) {
	const code = fs.readFileSync(path.join(__dirname, '../../dist/webview/graph.js'), 'utf8');
	const makeEl = () => ({
		style: {},
		dataset: {},
		classList: { contains: () => false, add: () => {}, remove: () => {} },
		children: [],
		parentElement: { style: {}, clientWidth: 1200, getBoundingClientRect: () => ({ width: 1200 }) },
		setAttribute: () => {},
		appendChild: (c) => c,
		insertBefore: (c) => c,
		removeChild: () => {},
		addEventListener: () => {}
	});
	const context = {
		Math,
		Set,
		Map,
		SVG_NAMESPACE: 'http://www.w3.org/2000/svg',
		UNCOMMITTED: '*',
		ELLIPSIS: '...',
		GG: {
			GraphStyle: { Rounded: 0, Angular: 1 },
			GraphUncommittedChangesStyle: { OpenCircleAtTheCheckedOutCommit: 0, OpenCircleAtTheUncommittedChanges: 1 }
		},
		document: {
			documentElement: { dataset: mode ? { mode } : {} },
			getElementById: () => makeEl(),
			createElementNS: () => makeEl(),
			createElement: () => makeEl()
		}
	};
	vm.createContext(context);
	return vm.runInContext(code + '\n;({ Graph });', context);
}

function overlap(a, b) {
	return !(
		a.x + a.width <= b.x ||
		b.x + b.width <= a.x ||
		a.y + a.height <= b.y ||
		b.y + b.height <= a.y
	);
}

test('computeBadgeLayout places left-side and right-side badges on their assigned sides with zero overlaps', () => {
	const { computeBadgeLayout } = loadBadgeLayoutModule();
	const workspaceWidth = 1200;
	const centerX = 600;
	const nodes = [];
	for (let i = 0; i < 40; i++) {
		const side = i % 2 === 0 ? -1 : 1;
		const x = centerX + side * 24;
		nodes.push({
			index: i,
			x,
			y: 12 + i * 24,
			side,
			colour: side === -1 ? '#3b82f6' : '#ef4444',
			minPathX: centerX - 30,
			maxPathX: centerX + 30,
			estimatedWidth: 180,
			height: 20
		});
	}

	const placed = computeBadgeLayout({ workspaceWidth, centerX, nodes });
	assert.equal(placed.length, nodes.length);

	for (let i = 0; i < placed.length; i++) {
		const b = placed[i];
		assert.equal(b.side, nodes[i].side);
		assert.ok(b.x >= 12, `badge ${i} x (${b.x}) within left margin`);
		assert.ok(b.x + b.width <= workspaceWidth - 12, `badge ${i} right edge within workspace`);
		if (b.side === -1) {
			assert.ok(b.x + b.width < centerX - 30, `left badge ${i} stays left of graph`);
		} else {
			assert.ok(b.x > centerX + 30, `right badge ${i} stays right of graph`);
		}
		for (let j = i + 1; j < placed.length; j++) {
			assert.equal(overlap(b, placed[j]), false, `badges ${i} and ${j} must not overlap`);
		}
	}
});

test('computeBadgeLayout prevents overlaps in dense same-side histories and generates elbow stems when offset', () => {
	const { computeBadgeLayout } = loadBadgeLayoutModule();
	const workspaceWidth = 1000;
	const centerX = 500;
	const nodes = [];
	// Very dense vertical spacing (10px apart, badge height 20px) on the same side
	for (let i = 0; i < 20; i++) {
		nodes.push({
			index: i,
			x: centerX - 20,
			y: 20 + i * 10,
			side: -1,
			colour: '#22c55e',
			minPathX: centerX - 26,
			maxPathX: centerX + 26,
			estimatedWidth: 150,
			height: 20
		});
	}

	const placed = computeBadgeLayout({ workspaceWidth, centerX, nodes });
	assert.equal(placed.length, nodes.length);

	let sawElbow = false;
	for (let i = 0; i < placed.length; i++) {
		const b = placed[i];
		assert.equal(b.side, -1);
		if (Math.abs((b.y + b.height / 2) - b.nodeY) >= 0.75) {
			sawElbow = true;
			assert.ok(b.stemPath.split('L').length >= 4, 'offset badge uses elbow connector');
		}
		for (let j = i + 1; j < placed.length; j++) {
			assert.equal(overlap(b, placed[j]), false, `dense badges ${i} and ${j} must not overlap`);
		}
	}
	assert.equal(sawElbow, true);
});

test('computeBadgeLayout handles narrow viewports without NaN or negative coordinates', () => {
	const { computeBadgeLayout } = loadBadgeLayoutModule();
	const placed = computeBadgeLayout({
		workspaceWidth: 320,
		centerX: 160,
		nodes: [
			{ index: 0, x: 140, y: 12, side: -1, colour: '#f59e0b', minPathX: 132, maxPathX: 188, estimatedWidth: 200, height: 20 },
			{ index: 1, x: 180, y: 36, side: 1, colour: '#8b5cf6', minPathX: 132, maxPathX: 188, estimatedWidth: 200, height: 20 }
		]
	});
	assert.equal(placed.length, 2);
	for (const b of placed) {
		assert.ok(Number.isFinite(b.x) && b.x >= 0);
		assert.ok(Number.isFinite(b.y) && b.y >= 0);
		assert.ok(Number.isFinite(b.width) && b.width > 0);
	}
});

test('Graph enforces parent-to-child branch-side inheritance without crossing central trunk', () => {
	const { Graph } = loadGraphModule();
	const config = {
		colours: ['#e5141f', '#3b82f6', '#22c55e', '#f59e0b'],
		grid: { x: 16, y: 24, offsetX: 16, offsetY: 12, expandY: 200 },
		style: 0,
		uncommittedChanges: 0
	};
	const graph = new Graph('commitGraph', { clientHeight: 800, clientWidth: 1200 }, config, { mergeCommits: false, commitsNotAncestorsOfHead: false });

	// Topology:
	// 0: main tip -> parent 3
	// 1: feature/A-child tip -> parent 2 (child of feature/A)
	// 2: feature/A tip -> parent 3 (top-level branch off main)
	// 3: main base -> []
	const commits = [
		{ hash: 'c0', parents: ['c3'], author: 'A', email: 'a@b', date: 100, message: 'main tip', heads: ['main'], remotes: [], tags: [], stash: null },
		{ hash: 'c1', parents: ['c2'], author: 'A', email: 'a@b', date: 90, message: 'feature/A-child', heads: ['feature/A-child'], remotes: [], tags: [], stash: null },
		{ hash: 'c2', parents: ['c3'], author: 'A', email: 'a@b', date: 80, message: 'feature/A', heads: ['feature/A'], remotes: [], tags: [], stash: null },
		{ hash: 'c3', parents: [], author: 'A', email: 'a@b', date: 70, message: 'root', heads: [], remotes: [], tags: [], stash: null }
	];
	const lookup = { c0: 0, c1: 1, c2: 2, c3: 3 };
	graph.loadCommits(commits, 'c0', lookup, false);
	graph.render(null);

	const layouts = graph.getCommitNodeLayouts(commits, () => 140);
	assert.equal(layouts.length, 4);
	// c1 (feature/A-child) and c2 (feature/A) must be on the exact same side!
	assert.equal(layouts[1].side, layouts[2].side, 'child branch must inherit parent branch side');
});

test('Graph grows all branches on right side and places all badges including main on right side in overlay mode while keeping normal mode bidirectional', () => {
	const config = {
		colours: ['#e5141f', '#3b82f6', '#22c55e', '#f59e0b'],
		grid: { x: 16, y: 24, offsetX: 16, offsetY: 12, expandY: 200 },
		style: 0,
		uncommittedChanges: 0
	};
	const commits = [
		{ hash: 'c0', parents: ['c3'], author: 'A', email: 'a@b', date: 100, message: 'main tip', heads: ['main'], remotes: [], tags: [], stash: null },
		{ hash: 'c1', parents: ['c3'], author: 'A', email: 'a@b', date: 90, message: 'feature/A', heads: ['feature/A'], remotes: [], tags: [], stash: null },
		{ hash: 'c2', parents: ['c3'], author: 'A', email: 'a@b', date: 80, message: 'feature/B', heads: ['feature/B'], remotes: [], tags: [], stash: null },
		{ hash: 'c3', parents: [], author: 'A', email: 'a@b', date: 70, message: 'root', heads: [], remotes: [], tags: [], stash: null }
	];
	const lookup = { c0: 0, c1: 1, c2: 2, c3: 3 };

	// Overlay (floating) mode: all branches grow on right side (x > centerX) and all badges (including main) are on right side (side === 1)
	const { Graph: OverlayGraph } = loadGraphModule('overlay');
	const overlayGraph = new OverlayGraph('commitGraph', { clientHeight: 800, clientWidth: 1200 }, config, { mergeCommits: false, commitsNotAncestorsOfHead: false });
	overlayGraph.loadCommits(commits, 'c0', lookup, false);
	overlayGraph.render(null);
	const overlayCenterX = overlayGraph.getCenterX();
	const overlayLayouts = overlayGraph.getCommitNodeLayouts(commits, () => 140);
	assert.equal(overlayLayouts.length, 4);
	for (let i = 0; i < overlayLayouts.length; i++) {
		assert.equal(overlayLayouts[i].side, 1, `commit ${i} badge must be on right side in overlay mode`);
	}
	assert.ok(overlayLayouts[1].x > overlayCenterX, 'feature/A x must be strictly right of centerX');
	assert.ok(overlayLayouts[2].x > overlayCenterX, 'feature/B x must be strictly right of centerX');

	// Normal app mode: branches remain bidirectional
	const { Graph: NormalGraph } = loadGraphModule();
	const normalGraph = new NormalGraph('commitGraph', { clientHeight: 800, clientWidth: 1200 }, config, { mergeCommits: false, commitsNotAncestorsOfHead: false });
	normalGraph.loadCommits(commits, 'c0', lookup, false);
	normalGraph.render(null);
	const normalLayouts = normalGraph.getCommitNodeLayouts(commits, () => 140);
	assert.equal(normalLayouts.length, 4);
	assert.notEqual(normalLayouts[1].side, normalLayouts[2].side, 'normal mode branches should alternate sides');
});

test('Graph accurately visualizes complex commit history (uncommitted, stash, merge, branches, mute, first-parent) with zero badge overlaps', () => {
	const { Graph } = loadGraphModule();
	const { computeBadgeLayout } = loadBadgeLayoutModule();
	const config = {
		colours: ['#e5141f', '#3b82f6', '#22c55e', '#f59e0b'],
		grid: { x: 16, y: 28, offsetX: 16, offsetY: 14, expandY: 200 },
		style: 0,
		uncommittedChanges: 2
	};

	// Realistic topology:
	// 0: * (uncommitted) -> c1
	// 1: c1 (main HEAD, merge of c2 and c4) -> [c2, c4]
	// 2: c2 (stash on c3) -> [c3]
	// 3: c3 (main) -> [c6]
	// 4: c4 (feature/ui) -> [c5]
	// 5: c5 (feature/ui base) -> [c6]
	// 6: c6 (root) -> []
	const commits = [
		{ hash: '*', parents: ['c1'], author: '*', email: '', date: 170, message: 'Uncommitted Changes (2)', heads: [], remotes: [], tags: [], stash: null },
		{ hash: 'c1', parents: ['c2', 'c4'], author: 'A', email: 'a@b', date: 160, message: 'Merge pull request #12 from feature/ui', heads: ['main'], remotes: [{ name: 'origin/main', remote: 'origin' }], tags: [], stash: null },
		{ hash: 'c2', parents: ['c3'], author: 'A', email: 'a@b', date: 150, message: 'WIP on main: temp work', heads: [], remotes: [], tags: [], stash: { selector: 'refs/stash@{0}', baseHash: 'c3', untrackedFilesHash: null } },
		{ hash: 'c3', parents: ['c6'], author: 'A', email: 'a@b', date: 140, message: 'feat: core layout', heads: [], remotes: [], tags: [{ name: 'v1.0.0', annotated: true }], stash: null },
		{ hash: 'c4', parents: ['c5'], author: 'B', email: 'b@b', date: 130, message: 'style: refine badges', heads: ['feature/ui'], remotes: [{ name: 'origin/feature/ui', remote: 'origin' }], tags: [], stash: null },
		{ hash: 'c5', parents: ['c6'], author: 'B', email: 'b@b', date: 120, message: 'feat: add badges', heads: [], remotes: [], tags: [], stash: null },
		{ hash: 'c6', parents: [], author: 'A', email: 'a@b', date: 110, message: 'chore: initial commit', heads: [], remotes: [], tags: [], stash: null }
	];
	const lookup = { '*': 0, c1: 1, c2: 2, c3: 3, c4: 4, c5: 5, c6: 6 };

	const graph = new Graph('commitGraph', { clientHeight: 800, clientWidth: 1200 }, config, { mergeCommits: true, commitsNotAncestorsOfHead: true });
	graph.loadCommits(commits, 'c1', lookup, false);
	graph.render(null);

	// 1. Parent / child navigation matches commit history
	assert.equal(graph.getFirstParentIndex(1), 2);
	assert.equal(graph.getAlternativeParentIndex(1), 4);
	assert.equal(graph.getFirstParentIndex(6), -1);

	// 2. Mute logic: merge commit c1 is muted when mergeCommits=true; root c6 is ancestor of HEAD so not muted
	const muted = graph.getMutedCommits('c1');
	assert.equal(muted.length, commits.length);
	assert.equal(muted[1], true, 'merge commit should be muted when muteConfig.mergeCommits is true');
	assert.equal(muted[6], false, 'root ancestor of HEAD should not be muted');

	// 3. Node layouts & badge placement have finite geometry and zero overlaps
	const nodes = graph.getCommitNodeLayouts(commits, (c) => Math.max(80, Math.min(240, c.message.length * 7)));
	assert.equal(nodes.length, commits.length);
	for (const n of nodes) {
		assert.ok(Number.isFinite(n.x) && n.x > 0);
		assert.ok(Number.isFinite(n.y) && n.y > 0);
		assert.ok(n.side === -1 || n.side === 1);
	}

	const placed = computeBadgeLayout({
		workspaceWidth: 1200,
		centerX: graph.getCenterX(),
		nodes
	});
	assert.equal(placed.length, commits.length);
	for (let i = 0; i < placed.length; i++) {
		assert.ok(placed[i].stemPath.startsWith('M'), `badge ${i} must have a valid SVG stem path`);
		for (let j = i + 1; j < placed.length; j++) {
			assert.equal(overlap(placed[i], placed[j]), false, `badges ${i} and ${j} must not overlap`);
		}
	}

	// 4. First-parent mode renders cleanly without errors
	graph.loadCommits(commits, 'c1', lookup, true);
	graph.render(null);
	const firstParentNodes = graph.getCommitNodeLayouts(commits, () => 120);
	assert.equal(firstParentNodes.length, commits.length);
});

test('computeBadgeLayout scales linearly on 2000 commits without heavy CPU or overlaps', () => {
	const { computeBadgeLayout } = loadBadgeLayoutModule();
	const nodes = [];
	const total = 2000;
	for (let i = 0; i < total; i++) {
		const side = i % 2 === 0 ? 1 : -1;
		nodes.push({
			index: i,
			x: 600 + side * 16,
			y: 14 + i * 30,
			side,
			colour: side === 1 ? '#e51d36' : '#159b68',
			minPathX: 584,
			maxPathX: 616,
			estimatedWidth: 160 + (i % 5) * 20,
			height: 26
		});
	}

	const start = performance.now();
	const placed = computeBadgeLayout({
		workspaceWidth: 1200,
		centerX: 600,
		nodes
	});
	const elapsedMs = performance.now() - start;

	assert.equal(placed.length, total);
	assert.ok(elapsedMs < 250, `expected 2000-commit layout under 250ms, took ${elapsedMs.toFixed(1)}ms`);
	for (let i = 1; i < placed.length; i++) {
		// Verify nearby placed badges never overlap
		for (let j = Math.max(0, i - 12); j < i; j++) {
			assert.equal(overlap(placed[i], placed[j]), false, `badges ${i} and ${j} must not overlap`);
		}
	}
});

test('findMatchingCommitIndices searches all types accurately with near-zero CPU on 2000 commits', () => {
	const findSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'webview', 'findWidget.js'), 'utf8');
	const ctx = vm.createContext({
		UNCOMMITTED: '*',
		document: { createElement: () => ({}), getElementById: () => null },
		formatShortDate: () => ({ formatted: '28 Dec 2026', title: '28 Dec 2026' })
	});
	vm.runInContext(findSrc + '\nthis.findMatchingCommitIndices = findMatchingCommitIndices;', ctx);
	const { findMatchingCommitIndices } = ctx;

	const sample = [
		{ hash: '*', parents: ['a1'], author: '*', email: '', date: 100, message: 'Uncommitted Changes (1)', heads: [], remotes: [], tags: [], stash: null },
		{ hash: 'a1b2c3d4e5f60000000000000000000000000001', parents: ['b2'], author: 'Alice Dev', email: 'alice@example.com', date: 90, message: 'feat(auth): add OAuth login', heads: ['main'], remotes: [{ name: 'origin/main', remote: 'origin' }], tags: [{ name: 'v2.1.0', annotated: true }], stash: null },
		{ hash: 'b2c3d4e5f6000000000000000000000000000002', parents: [], author: 'Bob Ops', email: 'bob@corp.io', date: 80, message: 'WIP temp fix', heads: ['hotfix/db'], remotes: [], tags: [], stash: { selector: 'refs/stash@{0}', baseHash: 'b2', untrackedFilesHash: null } }
	];

	// 1. Excludes UNCOMMITTED even if query matches its message
	assert.deepEqual(findMatchingCommitIndices(sample, 'Uncommitted', false, false).indices, []);
	// 2. Subject search (case-insensitive & case-sensitive)
	assert.deepEqual(findMatchingCommitIndices(sample, 'oauth', false, false).indices, [1]);
	assert.deepEqual(findMatchingCommitIndices(sample, 'oauth', true, false).indices, []);
	assert.deepEqual(findMatchingCommitIndices(sample, 'OAuth', true, false).indices, [1]);
	// 3. Full and short hash search
	assert.deepEqual(findMatchingCommitIndices(sample, 'b2c3d4e5', false, false).indices, [2]);
	// 4. Author & email search
	assert.deepEqual(findMatchingCommitIndices(sample, 'alice@example', false, false).indices, [1]);
	assert.deepEqual(findMatchingCommitIndices(sample, 'Bob Ops', false, false).indices, [2]);
	// 5. Branch, remote, tag, and stash search
	assert.deepEqual(findMatchingCommitIndices(sample, 'origin/main', false, false).indices, [1]);
	assert.deepEqual(findMatchingCommitIndices(sample, 'v2.1.0', false, false).indices, [1]);
	assert.deepEqual(findMatchingCommitIndices(sample, 'hotfix/db', false, false).indices, [2]);
	assert.deepEqual(findMatchingCommitIndices(sample, 'stash@{0}', false, false).indices, [2]);
	// 6. Regex search + invalid & zero-length regex error handling
	assert.deepEqual(findMatchingCommitIndices(sample, '^feat\\(auth\\):', false, true).indices, [1]);
	assert.ok(findMatchingCommitIndices(sample, '[invalid', false, true).error !== null);
	assert.ok(findMatchingCommitIndices(sample, '.*', false, true).error !== null);

	// 7. 2000-commit CPU benchmark
	const large = [];
	for (let i = 0; i < 2000; i++) {
		large.push({
			hash: ('0000000' + i.toString(16)).padStart(40, 'a'),
			parents: [],
			author: i === 1500 ? 'Target Author' : 'User ' + (i % 20),
			email: 'u@example.com',
			date: 1700000000 - i * 60,
			message: i % 50 === 0 ? 'fix(perf): optimize graph pipeline' : 'chore: commit #' + i,
			heads: i === 0 ? ['main'] : [],
			remotes: [],
			tags: [],
			stash: null
		});
	}
	const start = performance.now();
	const res = findMatchingCommitIndices(large, 'optimize graph', false, false);
	const elapsed = performance.now() - start;
	assert.equal(res.error, null);
	assert.equal(res.indices.length, 40);
	assert.ok(elapsed < 25, `expected 2000-commit search under 25ms, took ${elapsed.toFixed(2)}ms`);
});
