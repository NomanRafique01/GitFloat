'use strict';

/**
 * Pure bidirectional commit graph layout engine for the Git Alpha CLI.
 * Mirrors the lane, branch-side, and color-assignment algorithm in
 * src/webview/graph.ts and the 12-color palette in electron/backend/bootstrap.ts.
 */

const NULL_VERTEX_ID = -1;
const UNCOMMITTED = '*';

const GRAPH_COLOURS = [
  '#E51D36', // 0 - Main Ruby Red
  '#D04479', // 1 - Berry
  '#159B68', // 2 - Jade
  '#D58A27', // 3 - Tangerine
  '#9454D0', // 4 - Purple
  '#397FD0', // 5 - Cobalt
  '#C4513E', // 6 - Rust
  '#83A936', // 7 - Chartreuse
  '#BA438E', // 8 - Magenta
  '#159C9C', // 9 - Teal
  '#C4A02B', // 10 - Mustard
  '#697EDB'  // 11 - Blue Iris
];

class Branch {
  constructor(colour, side) {
    this.colour = colour;
    this.side = side; // -1 | 0 | 1
    this.end = 0;
    this.lines = [];
    this.numUncommitted = 0;
  }

  getSide() {
    return this.side;
  }

  addLine(p1, p2, isCommitted, lockedFirst) {
    this.lines.push({ p1, p2, isCommitted, lockedFirst });
    if (isCommitted) {
      if (p2.x === 0 && p2.y < this.numUncommitted) {
        this.numUncommitted = p2.y;
      }
    } else {
      this.numUncommitted++;
    }
  }

  getColour() {
    return this.colour;
  }

  getEnd() {
    return this.end;
  }

  setEnd(end) {
    this.end = end;
  }
}

class Vertex {
  constructor(id, isStash) {
    this.id = id;
    this.isStash = Boolean(isStash);
    this.parents = [];
    this.children = [];
    this.onBranch = null;
    this.x = 0;
    this.nextParent = 0;
    this.isCommitted = true;
    this.isCurrent = false;
    this.connections = new Map();
  }

  addParent(vertex) {
    this.parents.push(vertex);
  }

  getParents() {
    return this.parents;
  }

  getNextParent() {
    return this.nextParent < this.parents.length ? this.parents[this.nextParent] : null;
  }

  registerParentProcessed() {
    this.nextParent++;
  }

  addChild(vertex) {
    this.children.push(vertex);
  }

  getChildren() {
    return this.children;
  }

  isMerge() {
    return this.parents.length > 1;
  }

  addToBranch(branch, x) {
    if (this.onBranch === null) {
      this.onBranch = branch;
      this.x = x;
    }
  }

  isNotOnBranch() {
    return this.onBranch === null;
  }

  getBranch() {
    return this.onBranch;
  }

  getPoint() {
    return { x: this.x, y: this.id };
  }

  getNextPoint(preferredSide = 0, sideConstraint = 0) {
    if (preferredSide === 0) {
      if (!this.connections.has(0)) return { x: 0, y: this.id };
      if (sideConstraint !== 0) {
        const step = sideConstraint > 0 ? 1 : -1;
        for (let lane = step; ; lane += step) {
          if (!this.connections.has(lane)) return { x: lane, y: this.id };
        }
      }
      for (let dist = 1; ; dist++) {
        if (!this.connections.has(dist)) return { x: dist, y: this.id };
        if (!this.connections.has(-dist)) return { x: -dist, y: this.id };
      }
    }
    const step = preferredSide > 0 ? 1 : -1;
    for (let lane = step; ; lane += step) {
      if (!this.connections.has(lane)) return { x: lane, y: this.id };
    }
  }

  getMinMaxX() {
    let min = this.x;
    let max = this.x;
    for (const laneX of this.connections.keys()) {
      if (laneX < min) min = laneX;
      if (laneX > max) max = laneX;
    }
    return { min, max };
  }

  getPointConnectingTo(vertex, onBranch) {
    for (const [laneX, info] of this.connections.entries()) {
      if (info.connectsTo === vertex && info.onBranch === onBranch) {
        return { x: laneX, y: this.id };
      }
    }
    return null;
  }

  registerUnavailablePoint(x, connectsToVertex, onBranch) {
    if (!this.connections.has(x)) {
      this.connections.set(x, { connectsTo: connectsToVertex, onBranch });
    }
  }

  getColour() {
    return this.onBranch !== null ? this.onBranch.getColour() : 0;
  }

  setNotCommitted() {
    this.isCommitted = false;
  }

  setCurrent() {
    this.isCurrent = true;
  }
}

function getAvailableColour(availableColours, startAt) {
  for (let i = 0; i < availableColours.length; i++) {
    if (startAt > availableColours[i]) return i;
  }
  availableColours.push(0);
  return availableColours.length - 1;
}

function resolveBranchSide(vertices, branches, startAt, consumeNextSide, state) {
  if (branches.length === 0) return 0;

  const startVertex = vertices[startAt];
  const startBranch = startVertex.getBranch();
  if (startBranch !== null && startBranch.getSide() !== 0) {
    return startBranch.getSide();
  }

  const visited = new Set([startAt]);
  let cur = startVertex.getNextParent();
  while (cur !== null && cur.id !== NULL_VERTEX_ID && !visited.has(cur.id)) {
    visited.add(cur.id);
    const ancestorBranch = cur.getBranch();
    if (ancestorBranch !== null) {
      const ancestorSide = ancestorBranch.getSide();
      if (ancestorSide !== 0) return ancestorSide;
      break;
    }
    const parents = cur.getParents();
    cur = parents.length > 0 ? parents[0] : null;
  }

  const assigned = state.nextBranchSide >= 0 ? 1 : -1;
  if (consumeNextSide) {
    state.nextBranchSide = -state.nextBranchSide;
  }
  return assigned;
}

function determinePath(vertices, branches, availableColours, startAt, state) {
  let i = startAt;
  let vertex = vertices[i];
  let parentVertex = vertex.getNextParent();
  const isFirstBranch = branches.length === 0;
  const isMergeBetweenBranches =
    parentVertex !== null &&
    parentVertex.id !== NULL_VERTEX_ID &&
    vertex.isMerge() &&
    !vertex.isNotOnBranch() &&
    !parentVertex.isNotOnBranch();

  const side = resolveBranchSide(vertices, branches, startAt, !isMergeBetweenBranches, state);
  let lastPoint = vertex.isNotOnBranch()
    ? vertex.getNextPoint(isFirstBranch ? 0 : side, 0)
    : vertex.getPoint();

  if (isMergeBetweenBranches && parentVertex !== null) {
    let foundPointToParent = false;
    const parentBranch = parentVertex.getBranch();
    const vertexSide = vertex.getBranch().getSide();
    const parentSide = parentBranch.getSide();
    const mergeSide = vertexSide !== 0 ? vertexSide : (parentSide !== 0 ? parentSide : side);

    for (i = startAt + 1; i < vertices.length; i++) {
      const curVertex = vertices[i];
      let curPoint = curVertex.getPointConnectingTo(parentVertex, parentBranch);
      if (curPoint !== null) {
        foundPointToParent = true;
      } else {
        curPoint = curVertex.getNextPoint(mergeSide, 0);
      }
      parentBranch.addLine(
        lastPoint,
        curPoint,
        vertex.isCommitted,
        !foundPointToParent && curVertex !== parentVertex ? Math.abs(lastPoint.x) < Math.abs(curPoint.x) : true
      );
      curVertex.registerUnavailablePoint(curPoint.x, parentVertex, parentBranch);
      lastPoint = curPoint;

      if (foundPointToParent) {
        vertex.registerParentProcessed();
        break;
      }
    }
    return;
  }

  const branch = new Branch(getAvailableColour(availableColours, startAt), side);
  vertex.addToBranch(branch, lastPoint.x);
  vertex.registerUnavailablePoint(lastPoint.x, vertex, branch);

  for (i = startAt + 1; i < vertices.length; i++) {
    const curVertex = vertices[i];
    const curPoint =
      parentVertex === curVertex && !parentVertex.isNotOnBranch()
        ? curVertex.getPoint()
        : curVertex.getNextPoint(side, 0);
    branch.addLine(lastPoint, curPoint, vertex.isCommitted, Math.abs(lastPoint.x) < Math.abs(curPoint.x));
    curVertex.registerUnavailablePoint(curPoint.x, parentVertex, branch);
    lastPoint = curPoint;

    if (parentVertex === curVertex) {
      vertex.registerParentProcessed();
      const parentVertexOnBranch = !parentVertex.isNotOnBranch();
      parentVertex.addToBranch(branch, curPoint.x);
      vertex = parentVertex;
      parentVertex = vertex.getNextParent();
      if (parentVertex === null || parentVertexOnBranch) {
        break;
      }
    }
  }

  if (i === vertices.length && parentVertex !== null && parentVertex.id === NULL_VERTEX_ID) {
    vertex.registerParentProcessed();
  }
  branch.setEnd(i);
  branches.push(branch);
  availableColours[branch.getColour()] = i;
}

/**
 * Compute the bidirectional centered graph layout for an ordered list of commits.
 * @param {Array<object>} commits
 * @param {string|null} commitHead
 * @param {object} [options]
 */
function computeGraphLayout(commits, commitHead = null, options = {}) {
  const colours = Array.isArray(options.colours) && options.colours.length > 0 ? options.colours : GRAPH_COLOURS;
  const onlyFollowFirstParent = Boolean(options.onlyFollowFirstParent);

  if (!Array.isArray(commits) || commits.length === 0) {
    return {
      vertices: [],
      branches: [],
      halfLanes: 0,
      minLane: 0,
      maxLane: 0,
      colours
    };
  }

  const commitLookup = Object.create(null);
  for (let i = 0; i < commits.length; i++) {
    commitLookup[commits[i].hash] = i;
  }

  const nullVertex = new Vertex(NULL_VERTEX_ID, false);
  const vertices = [];
  for (let i = 0; i < commits.length; i++) {
    vertices.push(new Vertex(i, Boolean(commits[i].stash)));
  }

  for (let i = 0; i < commits.length; i++) {
    const parents = Array.isArray(commits[i].parents) ? commits[i].parents : [];
    for (let j = 0; j < parents.length; j++) {
      const parentHash = parents[j];
      if (typeof commitLookup[parentHash] === 'number') {
        const parentIdx = commitLookup[parentHash];
        vertices[i].addParent(vertices[parentIdx]);
        vertices[parentIdx].addChild(vertices[i]);
      } else if (!onlyFollowFirstParent || j === 0) {
        vertices[i].addParent(nullVertex);
      }
    }
  }

  if (commits[0].hash === UNCOMMITTED) {
    vertices[0].setNotCommitted();
    vertices[0].setCurrent();
  } else if (commitHead && typeof commitLookup[commitHead] === 'number') {
    vertices[commitLookup[commitHead]].setCurrent();
  }

  const branches = [];
  const availableColours = [];
  const state = { nextBranchSide: 1 };

  let i = 0;
  while (i < vertices.length) {
    if (vertices[i].getNextParent() !== null || vertices[i].isNotOnBranch()) {
      determinePath(vertices, branches, availableColours, i, state);
    } else {
      i++;
    }
  }

  let halfLanes = 0;
  let minLane = 0;
  let maxLane = 0;
  let trunkToggle = 0;

  const layoutVertices = vertices.map((v, idx) => {
    const range = v.getMinMaxX();
    if (range.min < minLane) minLane = range.min;
    if (range.max > maxLane) maxLane = range.max;
    if (-range.min > halfLanes) halfLanes = -range.min;
    if (range.max > halfLanes) halfLanes = range.max;

    const branch = v.getBranch();
    const branchSide = branch ? branch.getSide() : 0;
    let cardSide;
    if (branchSide !== 0) {
      cardSide = branchSide;
    } else {
      cardSide = trunkToggle % 2 === 0 ? -1 : 1;
      trunkToggle++;
    }

    const colourIndex = v.getColour() % colours.length;
    const colourHex = v.isCommitted ? colours[colourIndex] : '#808080';

    return {
      id: idx,
      x: v.x,
      y: idx,
      colourIndex,
      colourHex,
      isCommitted: v.isCommitted,
      isCurrent: v.isCurrent,
      isStash: v.isStash,
      minLane: range.min,
      maxLane: range.max,
      cardSide
    };
  });

  const layoutBranches = branches.map((b) => ({
    colourIndex: b.colour % colours.length,
    colourHex: colours[b.colour % colours.length],
    side: b.side,
    lines: b.lines
  }));

  return {
    vertices: layoutVertices,
    branches: layoutBranches,
    halfLanes,
    minLane,
    maxLane,
    colours
  };
}

module.exports = {
  GRAPH_COLOURS,
  UNCOMMITTED,
  computeGraphLayout
};
