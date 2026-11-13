import type { TBox, TPoint } from './camera';

/** A straight line showing what a moved thing aligned to, in millimetres */
export interface TGuide {
	axis: 'x' | 'y';
	at: number;
	from: number;
	to: number;
}

/** Two equal spaces, shown as small brackets with their size */
export interface TGapMark {
	axis: 'x' | 'y';
	from: number;
	to: number;
	at: number;
	size: number;
}

export interface TSnapInput {
	/** Where the moved things would be with no snapping */
	box: TBox;
	/** Boxes to align to: what is visible and isn't moving */
	others: TBox[];
	/** Extra lines of the moved things, such as their ports, and the lines they align to, such as the far ends of wires */
	movingLines?: { x: number[]; y: number[] };
	targetLines?: { x: number[]; y: number[] };
	/** How close a line must be to catch, in millimetres */
	threshold: number;
	/** The grid to fall back to, in millimetres */
	grid: number;
}

export interface TSnapResult {
	dx: number;
	dy: number;
	guides: TGuide[];
	gaps: TGapMark[];
}

/** Guides beat equal spacing, which beats the grid. Each axis decides for itself, as in Figma. */
export function snapBox(input: TSnapInput): TSnapResult {
	const { box, others, threshold, grid } = input;
	const x = snapAxis('x', box, others, input.movingLines?.x ?? [], input.targetLines?.x ?? [], threshold, grid);
	const y = snapAxis('y', box, others, input.movingLines?.y ?? [], input.targetLines?.y ?? [], threshold, grid);
	const snapped: TBox = { ...box, x: box.x + x.delta, y: box.y + y.delta };
	return {
		dx: x.delta,
		dy: y.delta,
		guides: [...guidesFor('x', snapped, others, x.isAligned), ...guidesFor('y', snapped, others, y.isAligned)],
		gaps: [...x.gaps(snapped), ...y.gaps(snapped)]
	};
}

interface TAxisResult {
	delta: number;
	isAligned: boolean;
	gaps: (snapped: TBox) => TGapMark[];
}

function snapAxis(axis: 'x' | 'y', box: TBox, others: TBox[], movingExtra: number[], targetExtra: number[], threshold: number, grid: number): TAxisResult {
	const moving = [...linesOf(axis, box), ...movingExtra];
	let best: number | null = null;
	const consider = (delta: number): void => {
		if (Math.abs(delta) <= threshold && (best == null || Math.abs(delta) < Math.abs(best))) {
			best = delta;
		}
	};
	for (const other of others) {
		for (const target of linesOf(axis, other)) {
			for (const line of linesOf(axis, box)) {
				consider(target - line);
			}
		}
	}
	const onOther: number | null = best;
	for (const target of targetExtra) {
		for (const line of moving) {
			consider(target - line);
		}
	}
	if (best != null) {
		// Lining up with another thing lands on a whole millimetre, as a position in the panel should read. A wire's far end stays exact, so the wire stays straight.
		const start = axis === 'x' ? box.x : box.y;
		return { delta: best === onOther ? Math.round(start + best) - start : best, isAligned: true, gaps: () => [] };
	}

	const spaced = equalSpacing(axis, box, others, threshold);
	if (spaced != null) {
		return { delta: spaced.delta, isAligned: false, gaps: spaced.marks };
	}

	const start = axis === 'x' ? box.x : box.y;
	return { delta: Math.round(start / grid) * grid - start, isAligned: false, gaps: () => [] };
}

function linesOf(axis: 'x' | 'y', box: TBox): number[] {
	return axis === 'x' ? [box.x, box.x + box.width / 2, box.x + box.width] : [box.y, box.y + box.height / 2, box.y + box.height];
}

function spanOf(axis: 'x' | 'y', box: TBox): [number, number] {
	return axis === 'x' ? [box.x, box.x + box.width] : [box.y, box.y + box.height];
}

/** Neighbours on the same row or column, sorted along the axis */
function neighbours(axis: 'x' | 'y', box: TBox, others: TBox[]): TBox[] {
	const across: 'x' | 'y' = axis === 'x' ? 'y' : 'x';
	const [start, end] = spanOf(across, box);
	return others
		.filter((other) => {
			const [otherStart, otherEnd] = spanOf(across, other);
			return otherStart < end && start < otherEnd;
		})
		.sort((a, b) => spanOf(axis, a)[0] - spanOf(axis, b)[0]);
}

/** Centred between two neighbours, or the same space as a pair beside it */
function equalSpacing(axis: 'x' | 'y', box: TBox, others: TBox[], threshold: number): { delta: number; marks: (snapped: TBox) => TGapMark[] } | null {
	const row = neighbours(axis, box, others);
	const [start, end] = spanOf(axis, box);
	const size = end - start;
	const before = row.filter((other) => spanOf(axis, other)[1] <= start + threshold);
	const after = row.filter((other) => spanOf(axis, other)[0] >= end - threshold);
	const left = before.at(-1);
	const right = after[0];
	const across = (boxes: TBox[]): number => {
		const opposite: 'x' | 'y' = axis === 'x' ? 'y' : 'x';
		const lines = boxes.map((one) => spanOf(opposite, one));
		return Math.max(...lines.map((line) => line[0]));
	};

	const marks = (pairs: [TBox, TBox][], gap: number): TGapMark[] =>
		pairs.map(([a, b]) => ({ axis, from: spanOf(axis, a)[1], to: spanOf(axis, b)[0], at: across([a, b]) - 6, size: gap }));

	if (left != null && right != null) {
		const room = spanOf(axis, right)[0] - spanOf(axis, left)[1];
		if (room > size) {
			const gap = (room - size) / 2;
			const delta = spanOf(axis, left)[1] + gap - start;
			if (Math.abs(delta) <= threshold) {
				return {
					delta,
					marks: (snapped) => marks([[left, snapped], [snapped, right]], gap)
				};
			}
		}
	}
	const leftPair = before.at(-2);
	if (left != null && leftPair != null) {
		const gap = spanOf(axis, left)[0] - spanOf(axis, leftPair)[1];
		const delta = spanOf(axis, left)[1] + gap - start;
		if (gap > 0 && Math.abs(delta) <= threshold) {
			return { delta, marks: (snapped) => marks([[leftPair, left], [left, snapped]], gap) };
		}
	}
	const rightPair = after[1];
	if (right != null && rightPair != null) {
		const gap = spanOf(axis, rightPair)[0] - spanOf(axis, right)[1];
		const delta = spanOf(axis, right)[0] - gap - end;
		if (gap > 0 && Math.abs(delta) <= threshold) {
			return { delta, marks: (snapped) => marks([[snapped, right], [right, rightPair]], gap) };
		}
	}
	return null;
}

function guidesFor(axis: 'x' | 'y', box: TBox, others: TBox[], isAligned: boolean): TGuide[] {
	if (!isAligned) {
		return [];
	}
	const across: 'x' | 'y' = axis === 'x' ? 'y' : 'x';
	const guides = new Map<number, TGuide>();
	const [boxFrom, boxTo] = spanOf(across, box);
	for (const line of linesOf(axis, box)) {
		for (const other of others) {
			const isOnLine = linesOf(axis, other).some((target) => Math.abs(target - line) <= 0.5);
			if (!isOnLine) {
				continue;
			}
			const [from, to] = spanOf(across, other);
			const key = Math.round(line * 100);
			const guide = guides.get(key);
			guides.set(key, {
				axis,
				at: line,
				from: Math.min(guide?.from ?? boxFrom, from),
				to: Math.max(guide?.to ?? boxTo, to)
			});
		}
	}
	return [...guides.values()];
}

/** A coordinate pulled onto the nearest of `lines` when close enough, otherwise onto the grid */
export function snapCoordinate(value: number, lines: number[], threshold: number, grid: number): number {
	let best: number | null = null;
	for (const line of lines) {
		if (Math.abs(line - value) <= threshold && (best == null || Math.abs(line - value) < Math.abs(best - value))) {
			best = line;
		}
	}
	return best ?? Math.round(value / grid) * grid;
}

export function snapPoint(point: TPoint, grid: number): TPoint {
	return { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid };
}
