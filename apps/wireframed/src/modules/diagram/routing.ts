import { orthogonalPath, portAnchor } from '@/modules/engine';
import { nodeBounds } from './geometry';
import type { DiagramDoc, DiagramWire, Point, Rect } from './types';
import rules from './wire-rules.json';

export function findPort(doc: DiagramDoc, nodeId: string, portId: string) {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	const port = node?.ports.find((candidate) => candidate.id === portId);
	return node && port ? { node, port } : null;
}

/** The drawn path of a wire: its stored route, between where its ports are now. */
export function wirePath(doc: DiagramDoc, wire: DiagramWire): Point[] | null {
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	if (!source || !target) return null;
	return orthogonalPath([
		portAnchor(source.node, source.port).point,
		...wire.midpoints,
		portAnchor(target.node, target.port).point
	]);
}

/** Wires between the same pair of terminals, or tied together as a group, share this key. */
export function parallelKey(wire: DiagramWire): string {
	if (wire.parallelGroupId != null) return `gid:${wire.parallelGroupId}`;
	const source = `${wire.sourceNodeId}.${wire.sourcePortId}`;
	const target = `${wire.targetNodeId}.${wire.targetPortId}`;
	return source < target ? `ep:${source}__${target}` : `ep:${target}__${source}`;
}

export interface ParallelLane {
	laneIndex: number;
	size: number;
	/** Runs the other way to the group's first wire, so its sideways offset flips. */
	reversed: boolean;
}

/** Where each parallel conductor sits, side by side along their shared route. */
export function parallelLanes(wires: DiagramWire[]): Map<string, ParallelLane> {
	const groups = new Map<string, DiagramWire[]>();
	for (const wire of wires) {
		const key = parallelKey(wire);
		groups.set(key, [...(groups.get(key) ?? []), wire]);
	}
	const lanes = new Map<string, ParallelLane>();
	for (const group of groups.values()) {
		if (group.length < 2) continue;
		const ordered = [...group].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
		const first = ordered[0] as DiagramWire;
		ordered.forEach((wire, laneIndex) => {
			const reversed = !(wire.sourceNodeId === first.sourceNodeId && wire.sourcePortId === first.sourcePortId);
			lanes.set(wire.id, { laneIndex, size: ordered.length, reversed });
		});
	}
	return lanes;
}

const BREAKOUT_MAX = 24;

/** A route moved sideways, leaving each end at its port by a short jog out of the way. */
export function offsetPolyline(points: Point[], offset: number): Point[] {
	if (points.length < 2 || Math.abs(offset) < 1e-6) return points;
	const segments = points.slice(0, -1).map((point, index) => {
		const next = points[index + 1] as Point;
		const dx = next.x - point.x;
		const dy = next.y - point.y;
		const direction = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx || 1), y: 0 } : { x: 0, y: Math.sign(dy || 1) };
		return { direction, normal: { x: -direction.y, y: direction.x }, length: Math.hypot(dx, dy) };
	});
	const breakout = (length: number): number => (length <= 1 ? 0 : Math.min(BREAKOUT_MAX, Math.max(0, length / 2 - 2)));
	const first = points[0] as Point;
	const last = points[points.length - 1] as Point;
	const head = segments[0] as (typeof segments)[number];
	const tail = segments[segments.length - 1] as (typeof segments)[number];
	const out = { x: first.x + head.direction.x * breakout(head.length), y: first.y + head.direction.y * breakout(head.length) };
	const into = { x: last.x - tail.direction.x * breakout(tail.length), y: last.y - tail.direction.y * breakout(tail.length) };
	const result: Point[] = [first, out, { x: out.x + offset * head.normal.x, y: out.y + offset * head.normal.y }];
	for (let index = 0; index + 1 < segments.length; index++) {
		const corner = points[index + 1] as Point;
		const before = (segments[index] as (typeof segments)[number]).normal;
		const after = (segments[index + 1] as (typeof segments)[number]).normal;
		result.push({ x: corner.x + offset * (before.x + after.x), y: corner.y + offset * (before.y + after.y) });
	}
	result.push({ x: into.x + offset * tail.normal.x, y: into.y + offset * tail.normal.y }, into, last);
	return result;
}

const LANE_GAP = 6;

interface PathSegment {
	wireId: string;
	/** Index of the segment's first vertex. */
	index: number;
	isHorizontal: boolean;
	/** The fixed coordinate: y for a horizontal segment, x for a vertical one. */
	at: number;
	from: number;
	to: number;
	/** Whether the segment can shift sideways. Ends on a port and pinned wires can't. */
	isMovable: boolean;
}

function laneOffset(lane: number): number {
	return lane === 0 ? 0 : (lane % 2 === 1 ? 1 : -1) * Math.ceil(lane / 2) * LANE_GAP;
}

/**
 * The engine routes wires independently, so two can share a channel and hide each other.
 * This spreads overlapping stretches of different wires into parallel lanes. Pinned wires
 * stay where they were put.
 */
export function separateOverlaps(paths: Map<string, Point[]>, pinned: Set<string> = new Set()): Map<string, Point[]> {
	const groups = new Map<string, PathSegment[]>();
	for (const [wireId, path] of paths) {
		for (let index = 0; index + 1 < path.length; index++) {
			const start = path[index];
			const end = path[index + 1];
			if (!start || !end) continue;
			const isHorizontal = start.y === end.y;
			const at = isHorizontal ? start.y : start.x;
			const key = `${isHorizontal ? 'h' : 'v'}:${at}`;
			const segment: PathSegment = {
				wireId,
				index,
				isHorizontal,
				at,
				from: isHorizontal ? Math.min(start.x, end.x) : Math.min(start.y, end.y),
				to: isHorizontal ? Math.max(start.x, end.x) : Math.max(start.y, end.y),
				isMovable: index > 0 && index + 2 < path.length && !pinned.has(wireId)
			};
			groups.set(key, [...(groups.get(key) ?? []), segment]);
		}
	}

	const result = new Map([...paths].map(([wireId, path]) => [wireId, path.map((point) => ({ ...point }))]));
	for (const segments of groups.values()) {
		// Segments that can't move claim the channel's centre line first.
		const ordered = [...segments].sort((a, b) => Number(a.isMovable) - Number(b.isMovable) || a.from - b.from);
		const placed: { segment: PathSegment; lane: number }[] = [];
		for (const segment of ordered) {
			const taken = new Set(
				placed
					.filter(
						({ segment: other }) =>
							other.wireId !== segment.wireId && other.from < segment.to && segment.from < other.to
					)
					.map(({ lane }) => lane)
			);
			let lane = 0;
			if (segment.isMovable) while (taken.has(lane)) lane++;
			placed.push({ segment, lane });
			const offset = laneOffset(lane);
			const path = result.get(segment.wireId);
			const start = path?.[segment.index];
			const end = path?.[segment.index + 1];
			if (!offset || !start || !end) continue;
			if (segment.isHorizontal) {
				start.y = segment.at + offset;
				end.y = segment.at + offset;
			} else {
				start.x = segment.at + offset;
				end.x = segment.at + offset;
			}
		}
	}
	return result;
}

/**
 * Every wire's drawn path. Parallel conductors stand side by side in lanes, and other overlapping
 * wires are pulled apart. Bundled and hand-routed wires hold their place.
 */
export function wirePaths(doc: DiagramDoc): Map<string, Point[]> {
	const lanes = parallelLanes(doc.wires);
	const paths = new Map<string, Point[]>();
	const pinned = new Set<string>();
	for (const wire of doc.wires) {
		const path = wirePath(doc, wire);
		if (!path) continue;
		paths.set(wire.id, path);
		if (wire.bundleId || wire.routingMode === 'manual' || lanes.has(wire.id)) pinned.add(wire.id);
	}
	const separated = separateOverlaps(paths, pinned);
	for (const [wireId, lane] of lanes) {
		const path = separated.get(wireId);
		if (!path) continue;
		const offset = (lane.laneIndex - (lane.size - 1) / 2) * rules.drawing.laneSpacing;
		if (offset === 0) continue;
		// Built in the group's direction, so every conductor's offset lands on its own side.
		separated.set(wireId, lane.reversed ? offsetPolyline([...path].reverse(), offset).reverse() : offsetPolyline(path, offset));
	}
	return separated;
}

export function diagramBounds(doc: DiagramDoc): Rect | null {
	if (doc.nodes.length === 0) return null;
	const boxes = doc.nodes.map(nodeBounds);
	const points = [...wirePaths(doc).values()].flat();
	const left = Math.min(...boxes.map((box) => box.x), ...points.map((point) => point.x));
	const top = Math.min(...boxes.map((box) => box.y), ...points.map((point) => point.y));
	const right = Math.max(...boxes.map((box) => box.x + box.width), ...points.map((point) => point.x));
	const bottom = Math.max(...boxes.map((box) => box.y + box.height), ...points.map((point) => point.y));
	return { x: left, y: top, width: right - left, height: bottom - top };
}
