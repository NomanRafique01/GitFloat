/* Deterministic Two-Sided Commit Badge Layout & Collision Avoidance */

type BadgeSide = -1 | 1;

interface CommitNodeLayout {
	readonly index: number;
	readonly x: number;
	readonly y: number;
	readonly side: BadgeSide;
	readonly colour: string;
	readonly minPathX: number;
	readonly maxPathX: number;
	readonly estimatedWidth: number;
	readonly height: number;
}

interface PlacedBadge {
	readonly index: number;
	readonly side: BadgeSide;
	readonly lane: number;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly colour: string;
	readonly nodeX: number;
	readonly nodeY: number;
	readonly stemPath: string;
	readonly isFallbackSingleSide: boolean;
}

interface BadgeLayoutOptions {
	readonly workspaceWidth: number;
	readonly centerX: number;
	readonly nodes: ReadonlyArray<CommitNodeLayout>;
	readonly edgeMargin?: number;
	readonly stemGap?: number;
	readonly badgeGapX?: number;
	readonly badgeGapY?: number;
	readonly minBadgeWidth?: number;
	readonly maxBadgeWidth?: number;
	readonly lockSide?: boolean;
}

interface RectBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

function rectsOverlap(a: RectBox, b: RectBox, gapX: number, gapY: number): boolean {
	return !(
		a.x + a.width + gapX <= b.x ||
		b.x + b.width + gapX <= a.x ||
		a.y + a.height + gapY <= b.y ||
		b.y + b.height + gapY <= a.y
	);
}

function buildStemPath(nodeX: number, nodeY: number, badgeX: number, badgeY: number, badgeWidth: number, badgeHeight: number, side: BadgeSide): string {
	const endX = side === -1 ? badgeX + badgeWidth : badgeX;
	const endY = badgeY + badgeHeight / 2;
	if (Math.abs(endY - nodeY) < 0.75) {
		return 'M' + nodeX.toFixed(1) + ',' + nodeY.toFixed(1) + 'L' + endX.toFixed(1) + ',' + endY.toFixed(1);
	}
	const elbowOffset = Math.min(12, Math.max(6, Math.abs(endX - nodeX) * 0.45));
	const elbowX = nodeX + side * elbowOffset;
	return 'M' + nodeX.toFixed(1) + ',' + nodeY.toFixed(1) +
		'L' + elbowX.toFixed(1) + ',' + nodeY.toFixed(1) +
		'L' + elbowX.toFixed(1) + ',' + endY.toFixed(1) +
		'L' + endX.toFixed(1) + ',' + endY.toFixed(1);
}

function computeBadgeLayout(options: BadgeLayoutOptions): PlacedBadge[] {
	const edgeMargin = options.edgeMargin !== undefined ? options.edgeMargin : 12;
	const stemGap = options.stemGap !== undefined ? options.stemGap : 18;
	const badgeGapX = options.badgeGapX !== undefined ? options.badgeGapX : 8;
	const badgeGapY = options.badgeGapY !== undefined ? options.badgeGapY : 3;
	const minBadgeWidth = options.minBadgeWidth !== undefined ? options.minBadgeWidth : 64;
	const maxBadgeWidth = options.maxBadgeWidth !== undefined ? options.maxBadgeWidth : 380;
	const workspaceWidth = Math.max(240, options.workspaceWidth);

	const placed: PlacedBadge[] = [];
	const placedRects: RectBox[] = [];
	const BUCKET_SIZE = 64;
	const rectBuckets = new Map<number, RectBox[]>();

	const addRectToBuckets = (rect: RectBox) => {
		placedRects.push(rect);
		const startB = Math.floor(rect.y / BUCKET_SIZE);
		const endB = Math.floor((rect.y + rect.height + badgeGapY) / BUCKET_SIZE);
		for (let b = startB; b <= endB; b++) {
			let list = rectBuckets.get(b);
			if (list === undefined) {
				list = [];
				rectBuckets.set(b, list);
			}
			list.push(rect);
		}
	};

	let nodesSortedByY = true;
	for (let i = 1; i < options.nodes.length; i++) {
		if (options.nodes[i].y < options.nodes[i - 1].y) {
			nodesSortedByY = false;
			break;
		}
	}

	const getGraphBoundsNearY = (y: number, height: number): { minX: number; maxX: number } => {
		let minX = options.centerX - 8;
		let maxX = options.centerX + 8;
		const rangeTop = y - 16;
		const rangeBottom = y + height + 16;
		const nodes = options.nodes;
		if (nodesSortedByY && nodes.length > 16) {
			let lo = 0;
			let hi = nodes.length - 1;
			let start = nodes.length;
			while (lo <= hi) {
				const mid = (lo + hi) >> 1;
				if (nodes[mid].y >= rangeTop) {
					start = mid;
					hi = mid - 1;
				} else {
					lo = mid + 1;
				}
			}
			for (let i = start; i < nodes.length; i++) {
				const n = nodes[i];
				if (n.y > rangeBottom) break;
				if (n.minPathX < minX) minX = n.minPathX;
				if (n.maxPathX > maxX) maxX = n.maxPathX;
			}
		} else {
			for (let i = 0; i < nodes.length; i++) {
				const n = nodes[i];
				if (n.y >= rangeTop && n.y <= rangeBottom) {
					if (n.minPathX < minX) minX = n.minPathX;
					if (n.maxPathX > maxX) maxX = n.maxPathX;
				}
			}
		}
		return { minX, maxX };
	};

	const collidesWithPlacedOrGraph = (candidate: RectBox, node: CommitNodeLayout): boolean => {
		const startB = Math.floor((candidate.y - badgeGapY) / BUCKET_SIZE);
		const endB = Math.floor((candidate.y + candidate.height + badgeGapY) / BUCKET_SIZE);
		for (let b = startB; b <= endB; b++) {
			const bucket = rectBuckets.get(b);
			if (bucket === undefined) continue;
			for (let i = 0; i < bucket.length; i++) {
				if (rectsOverlap(candidate, bucket[i], badgeGapX, badgeGapY)) {
					return true;
				}
			}
		}
		const bounds = getGraphBoundsNearY(candidate.y, candidate.height);
		const graphBox: RectBox = {
			x: bounds.minX - 4,
			y: candidate.y,
			width: (bounds.maxX - bounds.minX) + 8,
			height: candidate.height
		};
		if (rectsOverlap(candidate, graphBox, 2, 0)) {
			return true;
		}
		// Protect the node's own circle
		const nodeBox: RectBox = {
			x: node.x - 6,
			y: node.y - 6,
			width: 12,
			height: 12
		};
		return rectsOverlap(candidate, nodeBox, 2, 2);
	};

	for (let i = 0; i < options.nodes.length; i++) {
		const node = options.nodes[i];
		const baseY = Math.max(2, node.y - node.height / 2);
		const bounds = getGraphBoundsNearY(baseY, node.height);

		let side: BadgeSide = node.side;
		let isFallbackSingleSide = false;

		const leftAvail = Math.floor(bounds.minX - stemGap - edgeMargin);
		const rightAvail = Math.floor(workspaceWidth - edgeMargin - (bounds.maxX + stemGap));

		// Narrow-viewport fallback only if the assigned side cannot fit even a minimal badge
		if (!options.lockSide) {
			if (side === -1 && leftAvail < minBadgeWidth && rightAvail >= minBadgeWidth) {
				side = 1;
				isFallbackSingleSide = true;
			} else if (side === 1 && rightAvail < minBadgeWidth && leftAvail >= minBadgeWidth) {
				side = -1;
				isFallbackSingleSide = true;
			}
		}

		const sideAvail = side === -1 ? leftAvail : rightAvail;
		const effectiveMaxWidth = Math.min(maxBadgeWidth, Math.max(minBadgeWidth, sideAvail));
		const width = Math.max(48, Math.min(node.estimatedWidth, effectiveMaxWidth));
		const height = node.height;

		let chosenRect: RectBox | null = null;
		let chosenLane = 0;

		// Try aligned & small controlled vertical offsets across lanes
		const verticalOffsets = [0, 6, -6, 12, -12, 18, -18, 24, -24, 30, 36, 48, 60];
		const maxLanes = sideAvail >= width * 2 + badgeGapX ? 3 : (sideAvail >= width + 40 ? 2 : 1);
		const laneStep = Math.max(48, Math.min(width + badgeGapX, Math.floor((sideAvail - width) / Math.max(1, maxLanes - 1))));

		for (let dyIdx = 0; dyIdx < verticalOffsets.length && chosenRect === null; dyIdx++) {
			const dy = verticalOffsets[dyIdx];
			const candY = Math.max(2, baseY + dy);
			for (let lane = 0; lane < maxLanes; lane++) {
				const laneOffset = lane * laneStep;
				const candX = side === -1
					? (bounds.minX - stemGap - laneOffset - width)
					: (bounds.maxX + stemGap + laneOffset);

				if (candX < edgeMargin || candX + width > workspaceWidth - edgeMargin) {
					continue;
				}
				const cand: RectBox = { x: candX, y: candY, width, height };
				if (!collidesWithPlacedOrGraph(cand, node)) {
					chosenRect = cand;
					chosenLane = lane;
					break;
				}
			}
		}

		// Guaranteed collision-free fallback: stack below the lowest overlapping badge on this side
		if (chosenRect === null) {
			const fallbackX = side === -1
				? Math.max(edgeMargin, bounds.minX - stemGap - width)
				: Math.min(workspaceWidth - edgeMargin - width, bounds.maxX + stemGap);
			let fallbackY = baseY;
			for (let p = 0; p < placedRects.length; p++) {
				const pr = placedRects[p];
				if (!(fallbackX + width + badgeGapX <= pr.x || pr.x + pr.width + badgeGapX <= fallbackX)) {
					if (fallbackY < pr.y + pr.height + badgeGapY) {
						fallbackY = pr.y + pr.height + badgeGapY;
					}
				}
			}
			chosenRect = { x: fallbackX, y: fallbackY, width, height };
			chosenLane = 0;
		}

		addRectToBuckets(chosenRect);
		placed.push({
			index: node.index,
			side,
			lane: chosenLane,
			x: chosenRect.x,
			y: chosenRect.y,
			width: chosenRect.width,
			height: chosenRect.height,
			colour: node.colour,
			nodeX: node.x,
			nodeY: node.y,
			stemPath: buildStemPath(node.x, node.y, chosenRect.x, chosenRect.y, chosenRect.width, chosenRect.height, side),
			isFallbackSingleSide
		});
	}

	return placed;
}
