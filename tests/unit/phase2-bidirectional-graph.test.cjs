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
