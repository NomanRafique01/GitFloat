const CLASS_GRAPH_VERTEX_ACTIVE = 'graphVertexActive';
const NULL_VERTEX_ID = -1;
const getDpr = () => (typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
const snap = (v: number) => {
	const dpr = getDpr();
	return Math.round(v * dpr) / dpr;
};


/* Types */

interface Point {
	readonly x: number;
	readonly y: number;
}
interface Line {
	readonly p1: Point;
	readonly p2: Point;
	readonly lockedFirst: boolean; // TRUE => The line is locked to p1, FALSE => The line is locked to p2
}

interface Pixel {
	x: number;
	y: number;
}
interface PlacedLine {
	readonly p1: Pixel;
	readonly p2: Pixel;
	readonly isCommitted: boolean;
	readonly lockedFirst: boolean; // TRUE => The line is locked to p1, FALSE => The line is locked to p2
}

interface UnavailablePoint {
	readonly connectsTo: VertexOrNull;
	readonly onBranch: Branch;
}

type VertexOrNull = Vertex | null;
type BranchSide = -1 | 0 | 1;


/* Branch Class */

class Branch {
	private readonly colour: number;
	private readonly side: BranchSide;
	private end: number = 0;
	private lines: Line[] = [];
	private numUncommitted: number = 0;

	constructor(colour: number, side: BranchSide) {
		this.colour = colour;
		this.side = side;
	}

	public getSide(): BranchSide {
		return this.side;
	}

	public addLine(p1: Point, p2: Point, isCommitted: boolean, lockedFirst: boolean) {
		this.lines.push({ p1: p1, p2: p2, lockedFirst: lockedFirst });
		if (isCommitted) {
			if (p2.x === 0 && p2.y < this.numUncommitted) this.numUncommitted = p2.y;
		} else {
			this.numUncommitted++;
		}
	}


	/* Get / Set */

	public getColour() {
		return this.colour;
	}

	public getEnd() {
		return this.end;
	}

	public setEnd(end: number) {
		this.end = end;
	}


	/* Rendering */

	public draw(svg: SVGElement, config: GG.GraphConfig, expandAt: number, centerX: number, gridX: number) {
		let colour = config.colours[this.colour % config.colours.length], i, x1, y1, x2, y2, lines: PlacedLine[] = [], d = config.grid.y * (config.style === GG.GraphStyle.Angular ? 0.38 : 0.8), line, nextLine;

		// Convert branch lines into pixel coordinates, respecting expanded commit extensions
		for (i = 0; i < this.lines.length; i++) {
			line = this.lines[i];
			x1 = line.p1.x * gridX + centerX; y1 = line.p1.y * config.grid.y + config.grid.offsetY;
			x2 = line.p2.x * gridX + centerX; y2 = line.p2.y * config.grid.y + config.grid.offsetY;

			// If a commit is expanded, we need to stretch the graph for the height of the commit details view
			if (expandAt > -1) {
				if (line.p1.y > expandAt) { // If the line starts after the expansion, move the whole line lower
					y1 += config.grid.expandY;
					y2 += config.grid.expandY;
				} else if (line.p2.y > expandAt) { // If the line crosses the expansion
					if (x1 === x2) { // The line is vertical, extend the endpoint past the expansion
						y2 += config.grid.expandY;
					} else if (line.lockedFirst) { // If the line is locked to the first point, the transition stays in its normal position
						lines.push({ p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, isCommitted: i >= this.numUncommitted, lockedFirst: line.lockedFirst }); // Display the normal transition
						lines.push({ p1: { x: x2, y: y1 + config.grid.y }, p2: { x: x2, y: y2 + config.grid.expandY }, isCommitted: i >= this.numUncommitted, lockedFirst: line.lockedFirst }); // Extend the line over the expansion from the transition end point
						continue;
					} else { // If the line is locked to the second point, the transition moves to after the expansion
						lines.push({ p1: { x: x1, y: y1 }, p2: { x: x1, y: y2 - config.grid.y + config.grid.expandY }, isCommitted: i >= this.numUncommitted, lockedFirst: line.lockedFirst }); // Extend the line over the expansion to the new transition start point
						y1 += config.grid.expandY; y2 += config.grid.expandY;
					}
				}
			}
			lines.push({ p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, isCommitted: i >= this.numUncommitted, lockedFirst: line.lockedFirst });
		}

		// Simplify consecutive lines that are straight by removing the 'middle' point
		i = 0;
		while (i < lines.length - 1) {
			line = lines[i];
			nextLine = lines[i + 1];
			if (line.p1.x === line.p2.x && line.p2.x === nextLine.p1.x && nextLine.p1.x === nextLine.p2.x && line.p2.y === nextLine.p1.y && line.isCommitted === nextLine.isCommitted) {
				line.p2.y = nextLine.p2.y;
				lines.splice(i + 1, 1);
			} else {
				i++;
			}
		}

		// Separate straight vertical segments (crispEdges) from curved/bent transitions (geometricPrecision)
		let straightPath = '', curvePath = '';
		let straightPrevX = NaN, straightPrevY = NaN, straightPrevCommitted = false;
		let curvePrevX = NaN, curvePrevY = NaN, curvePrevCommitted = false;

		for (i = 0; i < lines.length; i++) {
			line = lines[i];
			x1 = line.p1.x; y1 = line.p1.y;
			x2 = line.p2.x; y2 = line.p2.y;

			if (x1 === x2) {
				if (straightPath !== '' && line.isCommitted !== straightPrevCommitted) {
					Branch.drawPath(svg, straightPath, straightPrevCommitted, colour, config.uncommittedChanges, false);
					straightPath = '';
				}
				if (straightPath === '' || x1 !== straightPrevX || y1 !== straightPrevY) {
					straightPath += 'M' + snap(x1).toFixed(3) + ',' + snap(y1).toFixed(3);
				}
				straightPath += 'L' + snap(x2).toFixed(3) + ',' + snap(y2).toFixed(3);
				straightPrevX = x2; straightPrevY = y2; straightPrevCommitted = line.isCommitted;
			} else {
				if (curvePath !== '' && line.isCommitted !== curvePrevCommitted) {
					Branch.drawPath(svg, curvePath, curvePrevCommitted, colour, config.uncommittedChanges, true);
					curvePath = '';
				}
				if (curvePath === '' || x1 !== curvePrevX || y1 !== curvePrevY) {
					curvePath += 'M' + snap(x1).toFixed(3) + ',' + snap(y1).toFixed(3);
				}
				if (config.style === GG.GraphStyle.Angular) {
					curvePath += 'L' + (line.lockedFirst ? (snap(x2).toFixed(3) + ',' + snap(y2 - d).toFixed(3)) : (snap(x1).toFixed(3) + ',' + snap(y1 + d).toFixed(3))) + 'L' + snap(x2).toFixed(3) + ',' + snap(y2).toFixed(3);
				} else {
					curvePath += 'C' + snap(x1).toFixed(3) + ',' + snap(y1 + d).toFixed(3) + ' ' + snap(x2).toFixed(3) + ',' + snap(y2 - d).toFixed(3) + ' ' + snap(x2).toFixed(3) + ',' + snap(y2).toFixed(3);
				}
				curvePrevX = x2; curvePrevY = y2; curvePrevCommitted = line.isCommitted;
			}
		}

		if (straightPath !== '') {
			Branch.drawPath(svg, straightPath, straightPrevCommitted, colour, config.uncommittedChanges, false);
		}
		if (curvePath !== '') {
			Branch.drawPath(svg, curvePath, curvePrevCommitted, colour, config.uncommittedChanges, true);
		}
	}

	private static drawPath(svg: SVGElement, path: string, isCommitted: boolean, colour: string, uncommittedChanges: GG.GraphUncommittedChangesStyle, isCurve: boolean = false) {
		const line = svg.appendChild(document.createElementNS(SVG_NAMESPACE, 'path'));
		const dpr = getDpr();
		line.setAttribute('class', isCurve ? 'line curve' : 'line');
		line.setAttribute('d', path);
		line.setAttribute('stroke', isCommitted ? colour : '#808080');
		line.setAttribute('stroke-width', (Math.max(1, Math.round(2 * dpr)) / dpr).toString());
		if (!isCommitted && uncommittedChanges === GG.GraphUncommittedChangesStyle.OpenCircleAtTheCheckedOutCommit) {
			line.setAttribute('stroke-dasharray', '2px');
		}
	}
}


/* Vertex Class */

class Vertex {
	public readonly id: number;
	public readonly isStash: boolean;

	private x: number = 0;
	private children: Vertex[] = [];
	private parents: Vertex[] = [];
	private nextParent: number = 0;
	private onBranch: Branch | null = null;
	private isCommitted: boolean = true;
	private isCurrent: boolean = false;
	private connections: Map<number, UnavailablePoint> = new Map();

	constructor(id: number, isStash: boolean) {
		this.id = id;
		this.isStash = isStash;
	}


	/* Children */

	public addChild(vertex: Vertex) {
		this.children.push(vertex);
	}

	public getChildren(): ReadonlyArray<Vertex> {
		return this.children;
	}


	/* Parents */

	public addParent(vertex: Vertex) {
		this.parents.push(vertex);
	}

	public getParents(): ReadonlyArray<Vertex> {
		return this.parents;
	}

	public hasParents() {
		return this.parents.length > 0;
	}

	public getNextParent(): Vertex | null {
		if (this.nextParent < this.parents.length) return this.parents[this.nextParent];
		return null;
	}

	public getLastParent(): Vertex | null {
		if (this.nextParent < 1) return null;
		return this.parents[this.nextParent - 1];
	}

	public registerParentProcessed() {
		this.nextParent++;
	}

	public isMerge() {
		return this.parents.length > 1;
	}


	/* Branch */

	public addToBranch(branch: Branch, x: number) {
		if (this.onBranch === null) {
			this.onBranch = branch;
			this.x = x;
		}
	}

	public isNotOnBranch() {
		return this.onBranch === null;
	}

	public isOnThisBranch(branch: Branch) {
		return this.onBranch === branch;
	}

	public getBranch() {
		return this.onBranch;
	}


	/* Point */

	public getPoint(): Point {
		return { x: this.x, y: this.id };
	}

	public getNextPoint(preferredSide: number = 0, sideConstraint: -1 | 0 | 1 = 0): Point {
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

	public getMinMaxX(): { min: number; max: number } {
		let min = this.x, max = this.x;
		for (const laneX of this.connections.keys()) {
			if (laneX < min) min = laneX;
			if (laneX > max) max = laneX;
		}
		return { min, max };
	}

	public getPointConnectingTo(vertex: VertexOrNull, onBranch: Branch) {
		for (const [laneX, info] of this.connections.entries()) {
			if (info.connectsTo === vertex && info.onBranch === onBranch) {
				return { x: laneX, y: this.id };
			}
		}
		return null;
	}
	public registerUnavailablePoint(x: number, connectsToVertex: VertexOrNull, onBranch: Branch) {
		if (!this.connections.has(x)) {
			this.connections.set(x, { connectsTo: connectsToVertex, onBranch: onBranch });
		}
	}


	/* Get / Set State */

	public getColour() {
		return this.onBranch !== null ? this.onBranch.getColour() : 0;
	}

	public getIsCommitted() {
		return this.isCommitted;
	}

	public setNotCommitted() {
		this.isCommitted = false;
	}

	public setCurrent() {
		this.isCurrent = true;
	}


	/* Rendering */

	public draw(svg: SVGElement, config: GG.GraphConfig, expandOffset: boolean, overListener: (event: MouseEvent) => void, outListener: (event: MouseEvent) => void, centerX: number, gridX: number) {
		if (this.onBranch === null) return;

		const colour = this.isCommitted ? config.colours[this.onBranch.getColour() % config.colours.length] : '#808080';
		const cx = snap(this.x * gridX + centerX).toFixed(3);
		const cy = snap(this.id * config.grid.y + config.grid.offsetY + (expandOffset ? config.grid.expandY : 0)).toFixed(3);

		const circle = document.createElementNS(SVG_NAMESPACE, 'circle');
		circle.dataset.id = this.id.toString();
		circle.setAttribute('cx', cx);
		circle.setAttribute('cy', cy);
		circle.setAttribute('r', '4');
		if (this.isCurrent) {
			circle.setAttribute('class', 'current');
			circle.setAttribute('stroke', colour);
		} else {
			circle.setAttribute('fill', colour);
		}
		svg.appendChild(circle);

		if (this.isStash && !this.isCurrent) {
			circle.setAttribute('r', '4.5');
			circle.setAttribute('class', 'stashOuter');
			const innerCircle = document.createElementNS(SVG_NAMESPACE, 'circle');
			innerCircle.setAttribute('cx', cx);
			innerCircle.setAttribute('cy', cy);
			innerCircle.setAttribute('r', '2');
			innerCircle.setAttribute('class', 'stashInner');
			svg.appendChild(innerCircle);
		}

		circle.addEventListener('mouseover', overListener);
		circle.addEventListener('mouseout', outListener);
	}
}


/* Graph Class */

class Graph {
	private readonly config: GG.GraphConfig;
	private readonly muteConfig: GG.MuteCommitsConfig;
	private vertices: Vertex[] = [];
	private branches: Branch[] = [];
	private availableColours: number[] = [];
	private maxWidth: number = -1;
	private nextBranchSide: number = 1;
	private centerX: number = 16;
	private effectiveGridX: number = 16;
	private lastExpandedCommit: ExpandedCommit | null = null;

	private commits: ReadonlyArray<GG.GitCommit> = [];
	private commitHead: string | null = null;
	private commitLookup: { [hash: string]: number } = {};
	private onlyFollowFirstParent: boolean = false;
	private expandedCommitIndex: number = -1;

	private readonly scrollElem: HTMLElement;
	private readonly contentElem: HTMLElement;
	private readonly svg: SVGElement;
	private readonly maskRect: SVGRectElement;
	private readonly gradientStop1: SVGStopElement;
	private readonly gradientStop2: SVGStopElement;
	private group: SVGGElement | null = null;
	private stemGroup: SVGGElement | null = null;
	private lastSvgWidth: number = 0;

	private tooltipId: number = -1;
	private tooltipElem: HTMLElement | null = null;
	private tooltipTimeout: NodeJS.Timer | null = null;
	private tooltipVertex: HTMLElement | null = null;

	constructor(id: string, scrollElem: HTMLElement, config: GG.GraphConfig, muteConfig: GG.MuteCommitsConfig) {
		this.scrollElem = scrollElem;
		this.config = config;
		this.muteConfig = muteConfig;

		const elem = document.getElementById(id)!;
		this.contentElem = elem.parentElement!;
		this.svg = document.createElementNS(SVG_NAMESPACE, 'svg');
		let defs = this.svg.appendChild(document.createElementNS(SVG_NAMESPACE, 'defs'));

		let linearGradient = defs.appendChild(document.createElementNS(SVG_NAMESPACE, 'linearGradient'));
		linearGradient.setAttribute('id', 'GraphGradient');
		this.gradientStop1 = linearGradient.appendChild(document.createElementNS(SVG_NAMESPACE, 'stop'));
		this.gradientStop1.setAttribute('stop-color', 'white');
		this.gradientStop2 = linearGradient.appendChild(document.createElementNS(SVG_NAMESPACE, 'stop'));
		this.gradientStop2.setAttribute('stop-color', 'black');

		let mask = defs.appendChild(document.createElementNS(SVG_NAMESPACE, 'mask'));
		mask.setAttribute('id', 'GraphMask');
		this.maskRect = mask.appendChild(document.createElementNS(SVG_NAMESPACE, 'rect'));
		this.maskRect.setAttribute('fill', 'url(#GraphGradient)');

		this.setDimensions(0, 0);
		elem.appendChild(this.svg);
	}


	/* Graph Operations */

	public loadCommits(commits: ReadonlyArray<GG.GitCommit>, commitHead: string | null, commitLookup: { [hash: string]: number }, onlyFollowFirstParent: boolean) {
		this.commits = commits;
		this.commitHead = commitHead;
		this.commitLookup = commitLookup;
		this.onlyFollowFirstParent = onlyFollowFirstParent;
		this.vertices = [];
		this.branches = [];
		this.availableColours = [];
		this.nextBranchSide = 1;
		if (commits.length === 0) return;

		const nullVertex = new Vertex(NULL_VERTEX_ID, false);
		let i: number, j: number;
		for (i = 0; i < commits.length; i++) {
			this.vertices.push(new Vertex(i, commits[i].stash !== null));
		}
		for (i = 0; i < commits.length; i++) {
			for (j = 0; j < commits[i].parents.length; j++) {
				let parentHash = commits[i].parents[j];
				if (typeof commitLookup[parentHash] === 'number') {
					// Parent is the <commitLookup[parentHash]>th vertex
					this.vertices[i].addParent(this.vertices[commitLookup[parentHash]]);
					this.vertices[commitLookup[parentHash]].addChild(this.vertices[i]);
				} else if (!this.onlyFollowFirstParent || j === 0) {
					// Parent is not one of the vertices of the graph, and the parent isn't being hidden by the onlyFollowFirstParent condition.
					this.vertices[i].addParent(nullVertex);
				}
			}
		}

		if (commits[0].hash === UNCOMMITTED) {
			this.vertices[0].setNotCommitted();
		}

		if (commits[0].hash === UNCOMMITTED && this.config.uncommittedChanges === GG.GraphUncommittedChangesStyle.OpenCircleAtTheUncommittedChanges) {
			this.vertices[0].setCurrent();
		} else if (commitHead !== null && typeof commitLookup[commitHead] === 'number') {
			this.vertices[commitLookup[commitHead]].setCurrent();
		}

		i = 0;
		while (i < this.vertices.length) {
			if (this.vertices[i].getNextParent() !== null || this.vertices[i].isNotOnBranch()) {
				this.determinePath(i);
			} else {
				i++;
			}
		}
	}

	public render(expandedCommit: ExpandedCommit | null) {
		this.lastExpandedCommit = expandedCommit;
		this.expandedCommitIndex = expandedCommit !== null ? expandedCommit.index : -1;
		let group = document.createElementNS(SVG_NAMESPACE, 'g'), i, contentWidth = this.getContentWidth();
		const svgWidth = this.computeLayoutMetrics(contentWidth);
		if (this.maxWidth > -1) group.setAttribute('mask', 'url(#GraphMask)');

		for (i = 0; i < this.branches.length; i++) {
			this.branches[i].draw(group, this.config, this.expandedCommitIndex, this.centerX, this.effectiveGridX);
		}

		const overListener = (e: MouseEvent) => this.vertexOver(e), outListener = (e: MouseEvent) => this.vertexOut(e);
		for (i = 0; i < this.vertices.length; i++) {
			this.vertices[i].draw(group, this.config, expandedCommit !== null && i > expandedCommit.index, overListener, outListener, this.centerX, this.effectiveGridX);
		}

		if (this.stemGroup !== null) {
			this.svg.removeChild(this.stemGroup);
			this.stemGroup = null;
		}
		if (this.group !== null) this.svg.removeChild(this.group);
		this.svg.appendChild(group);
		this.group = group;
		this.lastSvgWidth = svgWidth;
		this.setDimensions(svgWidth, this.getHeight(expandedCommit));
		this.applyMaxWidth(svgWidth);
		this.closeTooltip();
	}

	public getCenterX(): number {
		return this.centerX;
	}

	public getWorkspaceWidth(): number {
		return this.lastSvgWidth;
	}

	public getCommitNodeLayouts(commits: ReadonlyArray<GG.GitCommit>, estimateWidth: (commit: GG.GitCommit, index: number) => number, badgeHeight: number = 26): CommitNodeLayout[] {
		const layouts: CommitNodeLayout[] = [];
		const expandIndex = this.expandedCommitIndex;
		const singleSideRight = this.isSingleSideRight();
		let trunkToggle = 0;

		for (let i = 0; i < this.vertices.length && i < commits.length; i++) {
			const v = this.vertices[i];
			const branch = v.getBranch();
			if (branch === null) continue;

			const point = v.getPoint();
			const range = v.getMinMaxX();
			const branchSide = branch.getSide();
			let side: BadgeSide;
			if (singleSideRight) {
				side = 1;
			} else if (branchSide !== 0) {
				side = branchSide;
			} else {
				side = (trunkToggle % 2 === 0 ? -1 : 1);
				trunkToggle++;
			}

			const colour = v.getIsCommitted()
				? this.config.colours[v.getColour() % this.config.colours.length]
				: '#808080';
			const x = point.x * this.effectiveGridX + this.centerX;
			const y = i * this.config.grid.y + this.config.grid.offsetY + (expandIndex > -1 && i > expandIndex ? this.config.grid.expandY : 0);

			layouts.push({
				index: i,
				x,
				y,
				side,
				colour,
				minPathX: range.min * this.effectiveGridX + this.centerX - 6,
				maxPathX: range.max * this.effectiveGridX + this.centerX + 6,
				estimatedWidth: estimateWidth(commits[i], i),
				height: badgeHeight
			});
		}
		return layouts;
	}

	public renderBadgeStems(badges: ReadonlyArray<PlacedBadge>) {
		if (this.stemGroup !== null) {
			this.svg.removeChild(this.stemGroup);
			this.stemGroup = null;
		}
		if (badges.length === 0) return;

		const stemGroup = document.createElementNS(SVG_NAMESPACE, 'g');
		stemGroup.setAttribute('class', 'badgeStems');
		for (let i = 0; i < badges.length; i++) {
			const b = badges[i];
			const path = document.createElementNS(SVG_NAMESPACE, 'path');
			path.setAttribute('class', 'badgeStem');
			path.setAttribute('d', b.stemPath.replace(/-?\d+(?:\.\d+)?/g, coordinate => snap(Number(coordinate)).toFixed(3)));
			path.setAttribute('stroke', b.colour);
			stemGroup.appendChild(path);
		}
		if (this.group !== null) {
			this.svg.insertBefore(stemGroup, this.group);
		} else {
			this.svg.appendChild(stemGroup);
		}
		this.stemGroup = stemGroup;
	}


	/* Get */

	private getHalfLaneExtent() {
		let halfLanes = 0;
		for (let i = 0; i < this.vertices.length; i++) {
			const range = this.vertices[i].getMinMaxX();
			if (-range.min > halfLanes) halfLanes = -range.min;
			if (range.max > halfLanes) halfLanes = range.max;
		}
		return halfLanes;
	}

	private computeLayoutMetrics(contentWidth: number) {
		const workspaceWidth = this.contentElem.clientWidth > 0
			? this.contentElem.clientWidth
			: (this.scrollElem.clientWidth > 0 ? this.scrollElem.clientWidth : contentWidth);
		if (this.svg.parentElement !== null) {
			this.svg.parentElement.style.left = '0px';
		}
		let svgWidth = Math.max(contentWidth, workspaceWidth);
		if (this.maxWidth > -1) svgWidth = Math.min(svgWidth, this.maxWidth);
		if (svgWidth <= 0) svgWidth = contentWidth;

		const halfLanes = this.getHalfLaneExtent();
		let gridX = this.config.grid.x;
		if (halfLanes > 0 && 2 * (halfLanes * gridX + this.config.grid.offsetX) > svgWidth) {
			const availablePerLane = (svgWidth - 2 * this.config.grid.offsetX) / (2 * halfLanes);
			gridX = Math.max(8, Math.floor(availablePerLane / 2) * 2);
		}

		this.effectiveGridX = snap(gridX);
		this.centerX = snap(svgWidth / 2);
		return svgWidth;
	}

	public getContentWidth() {
		return 2 * (this.getHalfLaneExtent() * this.config.grid.x + this.config.grid.offsetX);
	}

	public getHeight(expandedCommit: ExpandedCommit | null) {
		return this.vertices.length * this.config.grid.y + this.config.grid.offsetY - this.config.grid.y / 2 + (expandedCommit !== null ? this.config.grid.expandY : 0);
	}

	public getVertexColours() {
		let colours = [], i;
		for (i = 0; i < this.vertices.length; i++) {
			colours[i] = this.vertices[i].getColour() % this.config.colours.length;
		}
		return colours;
	}

	public getWidthsAtVertices() {
		let widths = [], i;
		for (i = 0; i < this.vertices.length; i++) {
			const range = this.vertices[i].getMinMaxX();
			widths[i] = this.centerX + (range.max + 1) * this.effectiveGridX - 2;
		}
		return widths;
	}


	/* Graph Queries */

	/**
	 * Determine whether a commit can be dropped.
	 * @param i Index of the commit to test.
	 * @returns TRUE => Commit can be dropped, FALSE => Commit can't be dropped
	 */
	public dropCommitPossible(i: number) {
		if (!this.vertices[i].hasParents()) {
			return false; // No parents
		}

		const isPossible = (v: Vertex): boolean | null => {
			if (v.isMerge()) {
				// Commit is a merge - fails topological test
				return null;
			}

			let children = v.getChildren();
			if (children.length > 1) {
				// Commit has multiple children - fails topological test
				return null;
			} else if (children.length === 1) {
				const recursivelyPossible = isPossible(children[0]);
				if (recursivelyPossible !== false) {
					// Topological tests failed (recursivelyPossible === NULL), or the HEAD has already been found (recursivelyPossible === TRUE)
					return recursivelyPossible;
				}
			}

			// Check if the current vertex is the HEAD if it has no children, or the HEAD has not been found in its recursive children.
			return this.commits[v.id].hash === this.commitHead;
		};

		return isPossible(this.vertices[i]) || false;
	}

	private getAllChildren(i: number) {
		let visited: { [id: string]: number } = {};
		const rec = (vertex: Vertex) => {
			const idStr = vertex.id.toString();
			if (typeof visited[idStr] !== 'undefined') return;

			visited[idStr] = vertex.id;
			let children = vertex.getChildren();
			for (let i = 0; i < children.length; i++) rec(children[i]);
		};
		rec(this.vertices[i]);
		return Object.keys(visited).map((key) => visited[key]).sort((a, b) => a - b);
	}

	public getMutedCommits(currentHash: string | null) {
		const muted = [];
		for (let i = 0; i < this.commits.length; i++) {
			muted[i] = false;
		}

		// Mute any merge commits if the Extension Setting is enabled
		if (this.muteConfig.mergeCommits) {
			for (let i = 0; i < this.commits.length; i++) {
				if (this.vertices[i].isMerge() && this.commits[i].stash === null) {
					// The commit is a merge, and is not a stash
					muted[i] = true;
				}
			}
		}

		// Mute any commits that are not ancestors of the commit head if the Extension Setting is enabled, and the head commit is in the graph
		if (this.muteConfig.commitsNotAncestorsOfHead && currentHash !== null && typeof this.commitLookup[currentHash] === 'number') {
			let ancestor: boolean[] = [];
			for (let i = 0; i < this.commits.length; i++) {
				ancestor[i] = false;
			}

			// Recursively discover ancestors of commit head
			const rec = (vertex: Vertex) => {
				if (vertex.id === NULL_VERTEX_ID || ancestor[vertex.id]) return;
				ancestor[vertex.id] = true;

				let parents = vertex.getParents();
				for (let i = 0; i < parents.length; i++) rec(parents[i]);
			};
			rec(this.vertices[this.commitLookup[currentHash]]);

			for (let i = 0; i < this.commits.length; i++) {
				if (!ancestor[i] && (this.commits[i].stash === null || typeof this.commitLookup[this.commits[i].stash!.baseHash] !== 'number' || !ancestor[this.commitLookup[this.commits[i].stash!.baseHash]])) {
					// Commit i is not an ancestor of currentHash, or a stash based on an ancestor of currentHash
					muted[i] = true;
				}
			}
		}

		return muted;
	}


	/**
	 * Get the index of the first parent of the commit at the specified index.
	 * @param i The index of the commit.
	 * @returns The index of the first parent, or -1 if there is no parent.
	 */
	public getFirstParentIndex(i: number) {
		const parents = this.vertices[i].getParents();
		return parents.length > 0
			? parents[0].id
			: -1;
	}

	/**
	 * Get the index of the alternative parent of the commit at the specified index.
	 * @param i The index of the commit.
	 * @returns The index of the alternative parent, or -1 if there is no parent.
	 */
	public getAlternativeParentIndex(i: number) {
		const parents = this.vertices[i].getParents();
		return parents.length > 1
			? parents[1].id
			: parents.length === 1
				? parents[0].id
				: -1;
	}

	/**
	 * Get the index of the first child of the commit at the specified index.
	 * @param i The index of the commit.
	 * @returns The index of the first child, or -1 if there is no child.
	 */
	public getFirstChildIndex(i: number) {
		const children = this.vertices[i].getChildren();
		if (children.length > 1) {
			// The vertex has multiple children
			const branch = this.vertices[i].getBranch();
			let childOnSameBranch: Vertex | undefined;
			if (branch !== null && (childOnSameBranch = children.find((child) => child.isOnThisBranch(branch)))) {
				// If a child could be found on the same branch as the vertex
				return childOnSameBranch.id;
			} else {
				// No child could be found on the same branch as the vertex
				return Math.max(...children.map((child) => child.id));
			}
		} else if (children.length === 1) {
			// The vertex has a single child
			return children[0].id;
		} else {
			// The vertex has no children
			return -1;
		}
	}

	/**
	 * Get the index of the alternative child of the commit at the specified index.
	 * @param i The index of the commit.
	 * @returns The index of the alternative child, or -1 if there is no child.
	 */
	public getAlternativeChildIndex(i: number) {
		const children = this.vertices[i].getChildren();
		if (children.length > 1) {
			// The vertex has multiple children
			const branch = this.vertices[i].getBranch();
			let childOnSameBranch: Vertex | undefined;
			if (branch !== null && (childOnSameBranch = children.find((child) => child.isOnThisBranch(branch)))) {
				// If a child could be found on the same branch as the vertex
				return Math.max(...children.filter(child => child !== childOnSameBranch).map((child) => child.id));
			} else {
				// No child could be found on the same branch as the vertex
				const childIndexes = children.map((child) => child.id).sort();
				return childIndexes[childIndexes.length - 2];
			}
		} else if (children.length === 1) {
			// The vertex has a single child
			return children[0].id;
		} else {
			// The vertex has no children
			return -1;
		}
	}


	/* Width Adjustment Methods */

	public limitMaxWidth(maxWidth: number) {
		this.maxWidth = maxWidth;
		if (this.group !== null && this.vertices.length > 0) {
			this.render(this.lastExpandedCommit);
		} else {
			this.applyMaxWidth(this.getContentWidth());
		}
	}

	private setDimensions(contentWidth: number, height: number) {
		this.setSvgWidth(contentWidth);
		this.svg.setAttribute('height', height.toString());
		this.maskRect.setAttribute('width', contentWidth.toString());
		this.maskRect.setAttribute('height', height.toString());
	}

	private applyMaxWidth(contentWidth: number) {
		this.setSvgWidth(contentWidth);
		let offset1 = this.maxWidth > -1 ? (this.maxWidth - 12) / contentWidth : 1;
		let offset2 = this.maxWidth > -1 ? this.maxWidth / contentWidth : 1;
		this.gradientStop1.setAttribute('offset', offset1.toString());
		this.gradientStop2.setAttribute('offset', offset2.toString());
	}

	private setSvgWidth(contentWidth: number) {
		let width = this.maxWidth > -1 ? Math.min(contentWidth, this.maxWidth) : contentWidth;
		this.svg.setAttribute('width', width.toString());
	}


	/* Graph Layout Methods */

	private isSingleSideRight(): boolean {
		if (typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.mode === 'overlay') {
			return true;
		}
		if (typeof window !== 'undefined' && window.location && typeof window.location.search === 'string') {
			return new URLSearchParams(window.location.search).get('mode') === 'overlay';
		}
		return false;
	}

	private resolveBranchSide(startAt: number, consumeNextSide: boolean): BranchSide {
		if (this.branches.length === 0) return 0;
		if (this.isSingleSideRight()) return 1;

		const startVertex = this.vertices[startAt];
		const startBranch = startVertex.getBranch();
		if (startBranch !== null && startBranch.getSide() !== 0) {
			return startBranch.getSide();
		}

		// Trace along first-parent ancestry to inherit side from any non-trunk parent branch family
		const visited = new Set<number>([startAt]);
		let cur: Vertex | null = startVertex.getNextParent();
		while (cur !== null && cur.id !== NULL_VERTEX_ID && !visited.has(cur.id)) {
			visited.add(cur.id);
			const ancestorBranch = cur.getBranch();
			if (ancestorBranch !== null) {
				const ancestorSide = ancestorBranch.getSide();
				if (ancestorSide !== 0) {
					return ancestorSide;
				}
				break;
			}
			const parents = cur.getParents();
			cur = parents.length > 0 ? parents[0] : null;
		}

		const assigned: BranchSide = this.nextBranchSide >= 0 ? 1 : -1;
		if (consumeNextSide) {
			this.nextBranchSide = -this.nextBranchSide;
		}
		return assigned;
	}

	private determinePath(startAt: number) {
		let i = startAt;
		let vertex = this.vertices[i], parentVertex = this.vertices[i].getNextParent(), curVertex;
		const sideConstraint: -1 | 0 | 1 = this.isSingleSideRight() ? 1 : 0;
		const isFirstBranch = this.branches.length === 0;
		const isMergeBetweenBranches = parentVertex !== null && parentVertex.id !== NULL_VERTEX_ID && vertex.isMerge() && !vertex.isNotOnBranch() && !parentVertex.isNotOnBranch();
		const side = this.resolveBranchSide(startAt, !isMergeBetweenBranches);
		let lastPoint = vertex.isNotOnBranch() ? vertex.getNextPoint(isFirstBranch ? 0 : side, sideConstraint) : vertex.getPoint(), curPoint;

		if (isMergeBetweenBranches && parentVertex !== null) {
			// Branch is a merge between two vertices already on branches
			let foundPointToParent = false, parentBranch = parentVertex.getBranch()!;
			const vertexSide = vertex.getBranch()!.getSide();
			const parentSide = parentBranch.getSide();
			const mergeSide: BranchSide = vertexSide !== 0
				? vertexSide
				: (parentSide !== 0 ? parentSide : side);
			for (i = startAt + 1; i < this.vertices.length; i++) {
				curVertex = this.vertices[i];
				curPoint = curVertex.getPointConnectingTo(parentVertex, parentBranch); // Check if there is already a point connecting the ith vertex to the required parent
				if (curPoint !== null) {
					foundPointToParent = true; // Parent was found
				} else {
					curPoint = curVertex.getNextPoint(mergeSide, sideConstraint); // Parent couldn't be found, choose the next available point for the vertex
				}
				parentBranch.addLine(lastPoint, curPoint, vertex.getIsCommitted(), !foundPointToParent && curVertex !== parentVertex ? Math.abs(lastPoint.x) < Math.abs(curPoint.x) : true);
				curVertex.registerUnavailablePoint(curPoint.x, parentVertex, parentBranch);
				lastPoint = curPoint;

				if (foundPointToParent) {
					vertex.registerParentProcessed();
					break;
				}
			}
		} else {
			// Branch is normal
			let branch = new Branch(this.getAvailableColour(startAt), side);
			vertex.addToBranch(branch, lastPoint.x);
			vertex.registerUnavailablePoint(lastPoint.x, vertex, branch);
			for (i = startAt + 1; i < this.vertices.length; i++) {
				curVertex = this.vertices[i];
				curPoint = parentVertex === curVertex && !parentVertex.isNotOnBranch() ? curVertex.getPoint() : curVertex.getNextPoint(side, sideConstraint);
				branch.addLine(lastPoint, curPoint, vertex.getIsCommitted(), Math.abs(lastPoint.x) < Math.abs(curPoint.x));
				curVertex.registerUnavailablePoint(curPoint.x, parentVertex, branch);
				lastPoint = curPoint;

				if (parentVertex === curVertex) {
					// The parent of <vertex> has been reached, progress <vertex> and <parentVertex> to continue building the branch
					vertex.registerParentProcessed();
					let parentVertexOnBranch = !parentVertex.isNotOnBranch();
					parentVertex.addToBranch(branch, curPoint.x);
					vertex = parentVertex;
					parentVertex = vertex.getNextParent();
					if (parentVertex === null || parentVertexOnBranch) {
						// There are no more parent vertices, or the parent was already on a branch
						break;
					}
				}
			}
			if (i === this.vertices.length && parentVertex !== null && parentVertex.id === NULL_VERTEX_ID) {
				// Vertex is the last in the graph, so no more branch can be formed to the parent
				vertex.registerParentProcessed();
			}
			branch.setEnd(i);
			this.branches.push(branch);
			this.availableColours[branch.getColour()] = i;
		}
	}

	private getAvailableColour(startAt: number) {
		for (let i = 0; i < this.availableColours.length; i++) {
			if (startAt > this.availableColours[i]) {
				return i;
			}
		}
		this.availableColours.push(0);
		return this.availableColours.length - 1;
	}


	/* Vertex Info */

	private vertexOver(event: MouseEvent) {
		if (this.isSingleSideRight() && typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.graphActive === 'false') {
			return;
		}
		if (event.target === null) return;
		this.closeTooltip();

		const vertexElem = <HTMLElement>event.target;
		const id = parseInt(vertexElem.dataset.id!);
		this.tooltipId = id;
		const commitElem = findCommitElemWithId(getCommitElems(), id);
		if (commitElem !== null) commitElem.classList.add(CLASS_GRAPH_VERTEX_ACTIVE);

		if (id < this.commits.length && this.commits[id].hash !== UNCOMMITTED) { // Only show tooltip for commits (not the uncommitted changes)
			this.tooltipTimeout = setTimeout(() => {
				this.tooltipTimeout = null;
				let vertexScreenY = vertexElem.getBoundingClientRect().top - this.scrollElem.getBoundingClientRect().top + 4; // Get center of the circle
				if (vertexScreenY >= 5 && vertexScreenY <= this.scrollElem.clientHeight - 5) {
					// Vertex is completely visible on the screen (not partially off)
					this.tooltipVertex = vertexElem;
					closeDialogAndContextMenu();
					this.showTooltip(id, vertexScreenY);
				}
			}, 100);
		}
	}

	private vertexOut(event: MouseEvent) {
		if (event.target === null) return;
		this.closeTooltip();
	}

	private showTooltip(id: number, vertexScreenY: number) {
		if (this.tooltipVertex !== null) {
			this.tooltipVertex.setAttribute('r', this.tooltipVertex.classList.contains('stashOuter') ? '5.5' : '5');
		}

		const children = this.getAllChildren(id);
		let heads: string[] = [], remotes: GG.GitCommitRemote[] = [], stashes: string[] = [], tags: string[] = [], childrenIncludesHead = false;
		for (let i = 0; i < children.length; i++) {
			let commit = this.commits[children[i]];
			for (let j = 0; j < commit.heads.length; j++) heads.push(commit.heads[j]);
			for (let j = 0; j < commit.remotes.length; j++) remotes.push(commit.remotes[j]);
			for (let j = 0; j < commit.tags.length; j++) tags.push(commit.tags[j].name);
			if (commit.stash !== null) stashes.push(commit.stash.selector.substring(5));
			if (commit.hash === this.commitHead) childrenIncludesHead = true;
		}

		const getLimitedRefs = (htmlRefs: string[]) => {
			if (htmlRefs.length > 10) htmlRefs.splice(5, htmlRefs.length - 10, ' ' + ELLIPSIS + ' ');
			return htmlRefs.join('');
		};

		const commit = this.commits[id];
		const hasHead = this.commitHead !== null && typeof this.commitLookup[this.commitHead] === 'number';
		let html = '<div class="graphTooltipHeader">' +
			'<span class="graphTooltipDot"></span>' +
			'<code class="graphTooltipHash">' + abbrevCommit(commit.hash) + '</code>' +
			(hasHead ? '<span class="graphTooltipHeadBadge' + (childrenIncludesHead ? ' is-in-head' : '') + '">' + (childrenIncludesHead ? 'In HEAD' : 'Not in HEAD') + '</span>' : '') +
			'</div>' +
			'<div class="graphTooltipSubject">' + escapeHtml(commit.message) + '</div>';
		if (heads.length > 0 || remotes.length > 0) {
			let branchLabels = getBranchLabels(heads, remotes), htmlRefs: string[] = [];
			branchLabels.heads.forEach((head) => {
				let html = head.remotes.reduce((prev, remote) => prev + '<span class="graphTooltipCombinedRef">' + escapeHtml(remote) + '</span>', '');
				htmlRefs.push('<span class="graphTooltipRef">' + escapeHtml(head.name) + html + '</span>');
			});
			branchLabels.remotes.forEach((remote) => htmlRefs.push('<span class="graphTooltipRef">' + escapeHtml(remote.name) + '</span>'));
			html += '<div class="graphTooltipSection"><span class="graphTooltipLabel">Branches</span><span class="graphTooltipRefs">' + getLimitedRefs(htmlRefs) + '</span></div>';
		}
		if (tags.length > 0) {
			let htmlRefs = tags.map((tag) => '<span class="graphTooltipRef">' + escapeHtml(tag) + '</span>');
			html += '<div class="graphTooltipSection"><span class="graphTooltipLabel">Tags</span><span class="graphTooltipRefs">' + getLimitedRefs(htmlRefs) + '</span></div>';
		}
		if (stashes.length > 0) {
			let htmlRefs = stashes.map((stash) => '<span class="graphTooltipRef">' + escapeHtml(stash) + '</span>');
			html += '<div class="graphTooltipSection"><span class="graphTooltipLabel">Stashes</span><span class="graphTooltipRefs">' + getLimitedRefs(htmlRefs) + '</span></div>';
		}

		const point = this.vertices[id].getPoint();
		const color = this.vertices[id].getIsCommitted()
			? this.config.colours[this.vertices[id].getColour() % this.config.colours.length]
			: '#808080';
		const anchor = document.createElement('div'), pointer = document.createElement('div'), content = document.createElement('div'), shadow = document.createElement('div');
		const graphLeft = this.svg.parentElement !== null ? this.svg.parentElement.offsetLeft : 0;
		const pixel: Pixel = {
			x: graphLeft + point.x * this.effectiveGridX + this.centerX,
			y: point.y * this.config.grid.y + this.config.grid.offsetY + (this.expandedCommitIndex > -1 && id > this.expandedCommitIndex ? this.config.grid.expandY : 0)
		};

		anchor.setAttribute('id', 'graphTooltip');
		anchor.style.opacity = '0';
		anchor.style.setProperty('--tooltip-branch-colour', color);
		pointer.setAttribute('id', 'graphTooltipPointer');
		pointer.style.backgroundColor = color;
		content.setAttribute('id', 'graphTooltipContent');
		content.innerHTML = html;
		content.style.maxWidth = Math.max(180, Math.min(this.contentElem.getBoundingClientRect().width - pixel.x - 35, 360)) + 'px';
		shadow.setAttribute('id', 'graphTooltipShadow');
		anchor.appendChild(shadow);
		anchor.appendChild(pointer);
		anchor.appendChild(content);
		anchor.style.left = pixel.x + 'px';
		anchor.style.top = pixel.y + 'px';
		this.contentElem.appendChild(anchor);
		this.tooltipElem = anchor;

		let tooltipRect = content.getBoundingClientRect();
		let relativeOffset = -tooltipRect.height / 2; // Center the tooltip vertically on the vertex
		if (vertexScreenY + relativeOffset + tooltipRect.height > this.scrollElem.clientHeight - 4) {
			// Not enough height below the vertex to fit the vertex, shift it up.
			relativeOffset = (this.scrollElem.clientHeight - vertexScreenY - 4) - tooltipRect.height;
		}
		if (vertexScreenY + relativeOffset < 4) {
			// Not enough height above the vertex to fit the tooltip, shift it down.
			relativeOffset = -vertexScreenY + 4;
		}
		pointer.style.top = (-relativeOffset) + 'px';
		anchor.style.top = (pixel.y + relativeOffset) + 'px';
		shadow.style.width = tooltipRect.width + 'px';
		shadow.style.height = tooltipRect.height + 'px';
		anchor.style.opacity = '1';
	}

	private closeTooltip() {
		if (this.tooltipId > -1) {
			const commitElem = findCommitElemWithId(getCommitElems(), this.tooltipId);
			if (commitElem !== null) commitElem.classList.remove(CLASS_GRAPH_VERTEX_ACTIVE);
			this.tooltipId = -1;
		}

		if (this.tooltipElem !== null) {
			this.tooltipElem.remove();
			this.tooltipElem = null;
		}

		if (this.tooltipTimeout !== null) {
			clearTimeout(this.tooltipTimeout);
			this.tooltipTimeout = null;
		}

		if (this.tooltipVertex !== null) {
			this.tooltipVertex.setAttribute('r', this.tooltipVertex.classList.contains('stashOuter') ? '4.5' : '4');
			this.tooltipVertex = null;
		}
	}
}
