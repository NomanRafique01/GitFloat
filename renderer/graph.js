(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const NULL_VERTEX_ID = -1;
  const LANE_COLOURS = ['#6cc8ff', '#d28cff', '#78d7a4', '#f2bb75', '#f184a8'];

  class GraphBranch {
    constructor(colour) {
      this.colour = colour;
      this.end = 0;
      this.lines = [];
    }

    addLine(p1, p2, lockedFirst) {
      this.lines.push({ p1, p2, lockedFirst });
    }

    getColour() {
      return this.colour;
    }

    setEnd(end) {
      this.end = end;
    }

    draw(svg, config) {
      const colour = config.colours[this.colour % config.colours.length];
      const d = config.grid.y * 0.72;
      const placed = [];

      for (let i = 0; i < this.lines.length; i += 1) {
        const line = this.lines[i];
        const x1 = line.p1.x * config.grid.x + config.grid.offsetX;
        const y1 = line.p1.y * config.grid.y + config.grid.offsetY;
        const x2 = line.p2.x * config.grid.x + config.grid.offsetX;
        const y2 = line.p2.y * config.grid.y + config.grid.offsetY;
        placed.push({ p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, lockedFirst: line.lockedFirst });
      }

      let i = 0;
      while (i < placed.length - 1) {
        const cur = placed[i];
        const next = placed[i + 1];
        if (
          cur.p1.x === cur.p2.x &&
          cur.p2.x === next.p1.x &&
          next.p1.x === next.p2.x &&
          cur.p2.y === next.p1.y
        ) {
          cur.p2.y = next.p2.y;
          placed.splice(i + 1, 1);
        } else {
          i += 1;
        }
      }

      let pathData = '';
      for (let j = 0; j < placed.length; j += 1) {
        const cur = placed[j];
        const x1 = cur.p1.x;
        const y1 = cur.p1.y;
        const x2 = cur.p2.x;
        const y2 = cur.p2.y;

        if (pathData === '' || (j > 0 && (x1 !== placed[j - 1].p2.x || y1 !== placed[j - 1].p2.y))) {
          pathData += `M${x1.toFixed(0)},${y1.toFixed(1)}`;
        }
        if (x1 === x2) {
          pathData += `L${x2.toFixed(0)},${y2.toFixed(1)}`;
        } else {
          pathData += `C${x1.toFixed(0)},${(y1 + d).toFixed(1)} ${x2.toFixed(0)},${(y2 - d).toFixed(1)} ${x2.toFixed(0)},${y2.toFixed(1)}`;
        }
      }

      if (pathData !== '') {
        const shadow = document.createElementNS(SVG_NS, 'path');
        shadow.setAttribute('class', 'graph-shadow');
        shadow.setAttribute('d', pathData);
        svg.appendChild(shadow);

        const line = document.createElementNS(SVG_NS, 'path');
        line.setAttribute('class', 'graph-line');
        line.setAttribute('d', pathData);
        line.setAttribute('stroke', colour);
        svg.appendChild(line);
      }
    }
  }

  class GraphVertex {
    constructor(id, isStash) {
      this.id = id;
      this.isStash = isStash;
      this.x = 0;
      this.children = [];
      this.parents = [];
      this.nextParent = 0;
      this.onBranch = null;
      this.isCurrent = false;
      this.nextX = 0;
      this.connections = [];
    }

    addChild(vertex) {
      this.children.push(vertex);
    }

    addParent(vertex) {
      this.parents.push(vertex);
    }

    getNextParent() {
      return this.nextParent < this.parents.length ? this.parents[this.nextParent] : null;
    }

    registerParentProcessed() {
      this.nextParent += 1;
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

    getNextPoint() {
      return { x: this.nextX, y: this.id };
    }

    getPointConnectingTo(vertex, onBranch) {
      for (let i = 0; i < this.connections.length; i += 1) {
        if (this.connections[i].connectsTo === vertex && this.connections[i].onBranch === onBranch) {
          return { x: i, y: this.id };
        }
      }
      return null;
    }

    registerUnavailablePoint(x, connectsToVertex, onBranch) {
      if (x === this.nextX) {
        this.nextX = x + 1;
        this.connections[x] = { connectsTo: connectsToVertex, onBranch };
      }
    }

    getColour() {
      return this.onBranch !== null ? this.onBranch.getColour() : 0;
    }

    setCurrent() {
      this.isCurrent = true;
    }

    draw(svg, config) {
      if (this.onBranch === null) return;
      const colour = config.colours[this.onBranch.getColour() % config.colours.length];
      const cx = (this.x * config.grid.x + config.grid.offsetX).toFixed(1);
      const cy = (this.id * config.grid.y + config.grid.offsetY).toFixed(1);

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.dataset.id = String(this.id);
      circle.setAttribute('cx', cx);
      circle.setAttribute('cy', cy);
      circle.setAttribute('r', this.isCurrent ? '4.5' : '4');
      if (this.isCurrent) {
        circle.setAttribute('class', 'graph-node graph-node-current');
        circle.setAttribute('stroke', colour);
      } else if (this.isStash) {
        circle.setAttribute('class', 'graph-node graph-node-stash');
        circle.setAttribute('stroke', colour);
      } else {
        circle.setAttribute('class', 'graph-node');
        circle.setAttribute('fill', colour);
      }
      svg.appendChild(circle);
    }
  }

  class CommitGraph {
    constructor(containerElem, options = {}) {
      this.containerElem = containerElem;
      this.config = {
        colours: options.colours || LANE_COLOURS,
        grid: {
          x: options.gridX || 16,
          y: options.gridY || 32,
          offsetX: options.offsetX || 14,
          offsetY: options.offsetY || 16
        }
      };
      this.vertices = [];
      this.branches = [];
      this.availableColours = [];
      this.svg = document.createElementNS(SVG_NS, 'svg');
      this.svg.setAttribute('class', 'commit-graph-svg');
      this.svg.setAttribute('aria-hidden', 'true');
      this.group = null;
      this.containerElem.replaceChildren(this.svg);
    }

    loadCommits(commits, commitHead, stashSet) {
      this.vertices = [];
      this.branches = [];
      this.availableColours = [];
      if (!Array.isArray(commits) || commits.length === 0) return;

      const lookup = Object.create(null);
      for (let i = 0; i < commits.length; i += 1) {
        lookup[commits[i].hash] = i;
        this.vertices.push(new GraphVertex(i, Boolean(stashSet && stashSet.has(commits[i].hash))));
      }

      const nullVertex = new GraphVertex(NULL_VERTEX_ID, false);
      for (let i = 0; i < commits.length; i += 1) {
        const parents = commits[i].parents || [];
        for (let j = 0; j < parents.length; j += 1) {
          const parentIdx = lookup[parents[j]];
          if (typeof parentIdx === 'number') {
            this.vertices[i].addParent(this.vertices[parentIdx]);
            this.vertices[parentIdx].addChild(this.vertices[i]);
          } else {
            this.vertices[i].addParent(nullVertex);
          }
        }
      }

      if (commitHead && typeof lookup[commitHead] === 'number') {
        this.vertices[lookup[commitHead]].setCurrent();
      }

      let index = 0;
      while (index < this.vertices.length) {
        if (this.vertices[index].getNextParent() !== null || this.vertices[index].isNotOnBranch()) {
          this.determinePath(index);
        } else {
          index += 1;
        }
      }
    }

    render() {
      const group = document.createElementNS(SVG_NS, 'g');
      for (let i = 0; i < this.branches.length; i += 1) {
        this.branches[i].draw(group, this.config);
      }
      for (let i = 0; i < this.vertices.length; i += 1) {
        this.vertices[i].draw(group, this.config);
      }

      if (this.group) this.svg.removeChild(this.group);
      this.svg.appendChild(group);
      this.group = group;

      const width = Math.max(36, this.getContentWidth());
      const height = Math.max(0, this.vertices.length * this.config.grid.y);
      this.svg.setAttribute('width', String(width));
      this.svg.setAttribute('height', String(height));
      return width;
    }

    getContentWidth() {
      let maxLanes = 1;
      for (let i = 0; i < this.vertices.length; i += 1) {
        const p = this.vertices[i].getNextPoint();
        if (p.x > maxLanes) maxLanes = p.x;
      }
      return this.config.grid.offsetX * 2 + Math.max(0, maxLanes - 1) * this.config.grid.x;
    }

    getRowLaneWidth(index) {
      if (!this.vertices[index]) return 28;
      return this.config.grid.offsetX + this.vertices[index].getNextPoint().x * this.config.grid.x + 6;
    }

    getLaneIndex(index) {
      return this.vertices[index] ? this.vertices[index].getColour() % this.config.colours.length : 0;
    }

    determinePath(startAt) {
      let i = startAt;
      let vertex = this.vertices[i];
      let parentVertex = vertex.getNextParent();
      let lastPoint = vertex.isNotOnBranch() ? vertex.getNextPoint() : vertex.getPoint();

      if (parentVertex !== null && parentVertex.id !== NULL_VERTEX_ID && vertex.isMerge() && !vertex.isNotOnBranch() && !parentVertex.isNotOnBranch()) {
        let foundPointToParent = false;
        const parentBranch = parentVertex.getBranch();
        for (i = startAt + 1; i < this.vertices.length; i += 1) {
          const curVertex = this.vertices[i];
          let curPoint = curVertex.getPointConnectingTo(parentVertex, parentBranch);
          if (curPoint !== null) {
            foundPointToParent = true;
          } else {
            curPoint = curVertex.getNextPoint();
          }
          parentBranch.addLine(lastPoint, curPoint, !foundPointToParent && curVertex !== parentVertex ? lastPoint.x < curPoint.x : true);
          curVertex.registerUnavailablePoint(curPoint.x, parentVertex, parentBranch);
          lastPoint = curPoint;
          if (foundPointToParent) {
            vertex.registerParentProcessed();
            break;
          }
        }
      } else {
        const branch = new GraphBranch(this.getAvailableColour(startAt));
        vertex.addToBranch(branch, lastPoint.x);
        vertex.registerUnavailablePoint(lastPoint.x, vertex, branch);
        for (i = startAt + 1; i < this.vertices.length; i += 1) {
          const curVertex = this.vertices[i];
          const curPoint = parentVertex === curVertex && !parentVertex.isNotOnBranch() ? curVertex.getPoint() : curVertex.getNextPoint();
          branch.addLine(lastPoint, curPoint, lastPoint.x < curPoint.x);
          curVertex.registerUnavailablePoint(curPoint.x, parentVertex, branch);
          lastPoint = curPoint;

          if (parentVertex === curVertex) {
            vertex.registerParentProcessed();
            const parentOnBranch = !parentVertex.isNotOnBranch();
            parentVertex.addToBranch(branch, curPoint.x);
            vertex = parentVertex;
            parentVertex = vertex.getNextParent();
            if (parentVertex === null || parentOnBranch) break;
          }
        }
        if (i === this.vertices.length && parentVertex !== null && parentVertex.id === NULL_VERTEX_ID) {
          vertex.registerParentProcessed();
        }
        branch.setEnd(i);
        this.branches.push(branch);
        this.availableColours[branch.getColour()] = i;
      }
    }

    getAvailableColour(startAt) {
      for (let i = 0; i < this.availableColours.length; i += 1) {
        if (startAt > this.availableColours[i]) return i;
      }
      this.availableColours.push(0);
      return this.availableColours.length - 1;
    }
  }

  global.CommitGraph = CommitGraph;
}(window));
