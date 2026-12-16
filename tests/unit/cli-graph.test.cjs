'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { computeGraphLayout, GRAPH_COLOURS, UNCOMMITTED } = require('../../electron/cli/graph-layout.cjs');
const { GraphTui, renderGraphRowCells, resolveCopiedText, applySelectionHighlight, buildTopRightNotification } = require('../../electron/cli/graph-tui.cjs');
const { resolveRepoRoot, loadCommitsPage } = require('../../electron/cli/git-loader.cjs');

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

test('computeGraphLayout builds centered bidirectional layout with branch colors', () => {
  const commits = [
    { hash: UNCOMMITTED, parents: ['c3'], author: '*', email: '', date: 1000, message: 'Uncommitted Changes (1)', heads: [], remotes: [], tags: [], stash: null },
    { hash: 'c3', parents: ['c2', 'b1'], author: 'Dev', email: '', date: 900, message: 'Merge feature', heads: ['main'], remotes: [], tags: [], stash: null },
    { hash: 'b1', parents: ['c1'], author: 'Dev', email: '', date: 800, message: 'Feature commit', heads: ['feat'], remotes: [], tags: [], stash: null },
    { hash: 'c2', parents: ['c1'], author: 'Dev', email: '', date: 700, message: 'Main commit', heads: [], remotes: [], tags: [], stash: null },
    { hash: 'c1', parents: [], author: 'Dev', email: '', date: 600, message: 'Initial commit', heads: [], remotes: [], tags: [], stash: null }
  ];

  const layout = computeGraphLayout(commits, 'c3');
  assert.equal(layout.vertices.length, 5);
  assert.equal(layout.vertices[0].isCommitted, false);
  assert.equal(layout.vertices[0].isCurrent, true);
  assert.equal(layout.vertices[1].x, 0);
  assert.ok(GRAPH_COLOURS.includes(layout.vertices[1].colourHex));
  assert.ok(layout.branches.length >= 2);
});

test('renderGraphRowCells renders node glyphs and ANSI TrueColor', () => {
  const commits = [
    { hash: 'a2', parents: ['a1'], author: 'Dev', email: '', date: 900, message: 'Second', heads: ['main'], remotes: [], tags: [], stash: null },
    { hash: 'a1', parents: [], author: 'Dev', email: '', date: 800, message: 'First', heads: [], remotes: [], tags: [], stash: null }
  ];
  const layout = computeGraphLayout(commits, 'a2');
  const row0 = renderGraphRowCells(layout, 0, 2);
  assert.ok(stripAnsi(row0.nodeStr).includes('◆'));
  assert.ok(row0.nodeStr.includes('\x1b[38;2;'));
});

test('GraphTui adapts to wide and small terminals without right scrollbar', () => {
  const commits = [
    { hash: 'a3', parents: ['a2', 'b1'], author: 'Alice', email: '', date: 900, message: 'Merge branch feat into main', heads: ['main'], remotes: [], tags: [], stash: null },
    { hash: 'b1', parents: ['a1'], author: 'Bob', email: '', date: 850, message: 'Add feature card', heads: ['feat'], remotes: [], tags: [], stash: null },
    { hash: 'a2', parents: ['a1'], author: 'Alice', email: '', date: 800, message: 'Update core layout', heads: [], remotes: [], tags: [], stash: null },
    { hash: 'a1', parents: [], author: 'Alice', email: '', date: 700, message: 'Initial commit', heads: [], remotes: [], tags: [], stash: null }
  ];

  const tui = new GraphTui(process.cwd(), {
    headHash: 'a3',
    headBranch: 'main',
    commits,
    moreAvailable: false
  });

  // Wide terminal: bidirectional centered graph
  const wideLines = tui.buildVirtualLines(140);
  assert.equal(wideLines.length, 8);
  const firstPlain = stripAnsi(wideLines[0].text);
  const nodePos = firstPlain.indexOf('◆');
  assert.ok(nodePos > 45 && nodePos < 95, `Expected centered node, got col ${nodePos}`);

  // Small terminal: compact layout without crashing or overflowing
  const smallLines = tui.buildVirtualLines(60);
  assert.equal(smallLines.length, 8);
  for (const line of smallLines) {
    assert.ok(!stripAnsi(line.text).includes('█'), 'Should not render a scrollbar');
  }
});

test('GraphTui renders expanded commit details on the clicked commit side', () => {
  const commits = [
    { hash: 'a200000', parents: ['a100000'], author: 'Alice', email: 'alice@example.com', date: 1700000000, message: 'Left side commit subject', heads: ['main'], remotes: [], tags: [], stash: null },
    { hash: 'a100000', parents: [], author: 'Bob', email: 'bob@example.com', date: 1699990000, message: 'Right side commit subject', heads: [], remotes: [], tags: [], stash: null }
  ];

  const tui = new GraphTui(process.cwd(), {
    headHash: 'a200000',
    headBranch: 'main',
    commits,
    moreAvailable: false
  });
  tui.detailsCache.set('a200000', { hash: 'a200000', body: 'Detailed body text here', files: [{ status: 'M', path: 'src/app.ts' }], totalFiles: 1 });
  tui.detailsCache.set('a100000', { hash: 'a100000', body: 'Right body text', files: [{ status: 'A', path: 'README.md' }], totalFiles: 1 });

  // Index 0 has cardSide === -1 (left)
  tui.expandedIndex = 0;
  const leftExpanded = tui.buildVirtualLines(140).map((l) => stripAnsi(l.text));
  const leftBoxLine = leftExpanded.find((l) => l.includes('Commit Details'));
  assert.ok(leftBoxLine, 'Should render Commit Details box');
  assert.ok(leftBoxLine.indexOf('Commit Details') < leftBoxLine.indexOf('│', leftBoxLine.indexOf('╮')), 'Left commit details box should appear left of graph rails');
  assert.ok(leftExpanded.some((l) => l.includes('Alice <alice@example.com>')));
  assert.ok(leftExpanded.some((l) => l.includes('Detailed body text here')));

  // Index 1 has cardSide === 1 (right)
  tui.expandedIndex = 1;
  const rightExpanded = tui.buildVirtualLines(140).map((l) => stripAnsi(l.text));
  const rightBoxLine = rightExpanded.find((l) => l.includes('Commit Details'));
  assert.ok(rightBoxLine, 'Should render Commit Details box on right');
  assert.ok(rightBoxLine.indexOf('Commit Details') > rightBoxLine.indexOf('╭') - 5);
  assert.ok(rightExpanded.some((l) => l.includes('Bob <bob@example.com>')));
});

test('resolveCopiedText resolves full 40-char hash when swiping short hash', () => {
  const fullHash = '7af7a046f0ac4ace9f32660e54123a88b3d8f3ef';
  const commits = [
    { hash: fullHash, parents: [], author: 'Dev', email: '', date: 1700000000, message: 'Test commit', heads: ['main'], remotes: [], tags: [], stash: null }
  ];
  const tui = new GraphTui(process.cwd(), { headHash: fullHash, headBranch: 'main', commits, moreAvailable: false });
  const vLines = tui.buildVirtualLines(120);
  const metaLineIdx = 1;
  const plainMeta = stripAnsi(vLines[metaLineIdx].text);
  const hashCol = plainMeta.indexOf('7af7a04');
  assert.ok(hashCol >= 0);

  const resolved = resolveCopiedText(vLines, commits, { lineIdx: metaLineIdx, col: hashCol }, { lineIdx: metaLineIdx, col: hashCol + 6 });
  assert.deepEqual(resolved, { text: fullHash, isHash: true });

  const wider = resolveCopiedText(vLines, commits, { lineIdx: metaLineIdx, col: hashCol }, { lineIdx: metaLineIdx, col: hashCol + 12 });
  assert.deepEqual(wider, { text: '7af7a04 · Dev', isHash: false });
});

test('applySelectionHighlight injects muted branch background without altering plain text', () => {
  const input = '  \x1b[38;2;229;29;54m7af7a04\x1b[0m · Dev';
  const highlighted = applySelectionHighlight(input, 2, 8, '#E51D36');
  assert.ok(highlighted.includes('\x1b[48;2;'), 'Should include muted TrueColor background');
  assert.equal(stripAnsi(highlighted), stripAnsi(input));
});

test('buildTopRightNotification formats proportional 4-line card sized to terminal width', () => {
  const banner = buildTopRightNotification('7af7a046f0ac4ace9f32660e54123a88b3d8f3ef', '#E51D36', 120);
  assert.equal(banner.lines.length, 4);
  assert.ok(banner.width >= 44 && banner.width <= 52);
  const topPlain = stripAnsi(banner.lines[0]);
  const hdrPlain = stripAnsi(banner.lines[1]);
  const bodyPlain = stripAnsi(banner.lines[2]);
  assert.ok(topPlain.startsWith('▪') && topPlain.endsWith('▪'));
  assert.ok(hdrPlain.includes('✓ Copied to clipboard'));
  assert.ok(bodyPlain.includes('7af7a046f0ac4ace9f32660e54123a88b3d8f3ef'));

  const narrow = buildTopRightNotification('7af7a046f0ac4ace9f32660e54123a88b3d8f3ef', '#159B68', 50);
  assert.ok(narrow.width <= 24);
});

test('git-loader resolves current repo and loads commits', async () => {
  const root = await resolveRepoRoot(path.resolve(__dirname, '../..'));
  assert.ok(root.length > 0);
  const page = await loadCommitsPage(root, { maxCommits: 5, skip: 0 });
  assert.ok(page.commits.length > 0);
  assert.ok(page.commits[0].hash);
});
