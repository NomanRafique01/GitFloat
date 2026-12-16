'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { computeGraphLayout, GRAPH_COLOURS, UNCOMMITTED } = require('../../electron/cli/graph-layout.cjs');
const { GraphTui, renderGraphRowCells } = require('../../electron/cli/graph-tui.cjs');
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

test('git-loader resolves current repo and loads commits', async () => {
  const root = await resolveRepoRoot(path.resolve(__dirname, '../..'));
  assert.ok(root.length > 0);
  const page = await loadCommitsPage(root, { maxCommits: 5, skip: 0 });
  assert.ok(page.commits.length > 0);
  assert.ok(page.commits[0].hash);
});
