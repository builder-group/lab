import type { TCore } from '@/environment/core';
import type { TBox, TPoint } from './camera';
import { routeLength } from './routes';
import { boxOfPlacement, pressBox, type TScene, type TSceneRun } from './scene';

const SEVERITY_ORDER: TCore.Severity[] = ['error', 'warning', 'not-verified', 'info'];

/** How much room a mark takes on screen, in pixels */
const MARK_PIXELS = 12;
/** Marks closer than this on screen collapse into one, and further apart when a board is read like a map */
const CLUSTER_PIXELS = 22;
const CLUSTER_PIXELS_FAR = 34;
const CLUSTER_FAR_ZOOM = 0.35;

/** Along a connection, the middle first, then outward, so a mark stays where it was as long as it can */
export const ALONG_ROUTE = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];

/** One thing on the canvas with checks on it, worst first */
export interface TPinThing {
	key: string;
	ref: { kind: 'placement' | 'run'; id: string };
	findings: TCore.Finding[];
	worst: TCore.Severity;
	/** Everything worst here follows from a fault marked elsewhere, so this mark stays quieter than that one */
	isConsequence?: boolean;
}

/** What a mark on the canvas stands for: one thing, or several close together on screen */
export interface TPinMark {
	key: string;
	x: number;
	y: number;
	worst: TCore.Severity;
	things: TPinThing[];
}

export function severityRank(severity: TCore.Severity): number {
	return SEVERITY_ORDER.indexOf(severity);
}

/** Every thing a finding concerns gets it, so one that gathers many connections shows on each of them */
export function pinThings(scene: TScene, findings: TCore.Finding[]): TPinThing[] {
	const byKey = new Map<string, TPinThing>();
	const add = (kind: 'placement' | 'run', id: string, finding: TCore.Finding): void => {
		const key = `${kind === 'placement' ? 'p' : 'r'}:${id}`;
		const thing = byKey.get(key);
		if (thing != null) {
			thing.findings.push(finding);
		} else {
			byKey.set(key, { key, ref: { kind, id }, findings: [finding], worst: finding.severity });
		}
	};
	for (const finding of findings) {
		if (finding.isDismissed || finding.severity === 'info') {
			continue;
		}
		for (const id of finding.placementIds) {
			if (scene.placementById.has(id)) {
				add('placement', id, finding);
			}
		}
		for (const id of finding.runIds) {
			if (scene.runById.has(id)) {
				add('run', id, finding);
			}
		}
	}
	const things = [...byKey.values()];
	const open = new Set(findings.filter((finding) => !finding.isDismissed).map((finding) => finding.instanceKey));
	const follows = (finding: TCore.Finding): boolean => finding.consequenceOf != null && finding.consequenceOf !== finding.instanceKey && open.has(finding.consequenceOf);
	for (const thing of things) {
		// Within a severity, where to start speaks first
		thing.findings.sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || Number(follows(a)) - Number(follows(b)));
		const [first] = thing.findings;
		thing.worst = (first as TCore.Finding).severity;
		thing.isConsequence = thing.worst !== 'not-verified' && first != null && follows(first);
	}
	return things;
}

/**
 * Where a thing's mark sits, in millimetres: on a part's own edge, so it reads as that part's, or on a stretch of a connection
 * that no part covers. The canvas is the loudest thing on screen, so a mark looks for a spot that hides no text or other part,
 * and a part's mark keeps off the lines that pass it, so it can't be read as theirs.
 */
export function pinSpot(scene: TScene, thing: TPinThing, zoom: number, boxes: TBox[]): TPoint | null {
	const half = MARK_PIXELS / 2 / zoom;
	const isClear = (point: TPoint, own: TBox | null): boolean =>
		boxes.every((box) => (own != null && box.x === own.x && box.y === own.y && box.width === own.width && box.height === own.height) || point.x + half < box.x || point.x - half > box.x + box.width || point.y + half < box.y || point.y - half > box.y + box.height);

	if (thing.ref.kind === 'placement') {
		const item = scene.placementById.get(thing.ref.id);
		if (item == null) {
			return null;
		}
		const body = boxOfPlacement(scene, item);
		const own = pressBox(body, zoom);
		const right = own.x + own.width;
		const bottom = own.y + own.height;
		// Its corners, then along its sides, all on its edge
		const spots = [
			{ x: right, y: own.y },
			{ x: own.x, y: own.y },
			{ x: right, y: bottom },
			{ x: own.x, y: bottom },
			{ x: right, y: own.y + own.height / 2 },
			{ x: own.x, y: own.y + own.height / 2 },
			{ x: own.x + own.width / 2, y: own.y },
			{ x: own.x + own.width / 2, y: bottom },
			{ x: right, y: own.y + own.height / 4 },
			{ x: right, y: own.y + (own.height * 3) / 4 },
			{ x: own.x, y: own.y + own.height / 4 },
			{ x: own.x, y: own.y + (own.height * 3) / 4 }
		];
		const clear = spots.filter((spot) => isClear(spot, body));
		return clear.find((spot) => !isOnALine(scene, spot, half)) ?? clear[0] ?? (spots[0] as TPoint);
	}

	const run = scene.runById.get(thing.ref.id);
	if (run == null) {
		return null;
	}
	const length = routeLength(run.drawn);
	const spots = ALONG_ROUTE.map((fraction) => pointAlong(run.drawn, length * fraction));
	return spots.find((spot) => isClear(spot, null)) ?? (spots[0] as TPoint);
}

function isOnALine(scene: TScene, point: TPoint, reach: number): boolean {
	return scene.runs.some((run) => {
		for (let index = 0; index < run.drawn.length - 1; index++) {
			const from = run.drawn[index] as TPoint;
			const to = run.drawn[index + 1] as TPoint;
			if (point.x + reach >= Math.min(from.x, to.x) && point.x - reach <= Math.max(from.x, to.x) && point.y + reach >= Math.min(from.y, to.y) && point.y - reach <= Math.max(from.y, to.y)) {
				return true;
			}
		}
		return false;
	});
}

export function pointAlong(route: TSceneRun['route'], distance: number): TPoint {
	let left = distance;
	for (let index = 0; index < route.length - 1; index++) {
		const from = route[index] as TPoint;
		const to = route[index + 1] as TPoint;
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		if (left <= length && length > 0) {
			return { x: from.x + ((to.x - from.x) * left) / length, y: from.y + ((to.y - from.y) * left) / length };
		}
		left -= length;
	}
	return route[0] ?? { x: 0, y: 0 };
}

/**
 * Marks close together on screen become one, worst first, so zooming out thins them instead of piling them up. Whatever
 * `standAlone` names keeps its own mark, as it's what the person is looking at.
 */
export function pinMarks(scene: TScene, things: TPinThing[], zoom: number, standAlone: ReadonlySet<string> = new Set(), text: TBox[] = []): TPinMark[] {
	const boxes = [...scene.placements.map((item) => boxOfPlacement(scene, item)), ...text];
	const sorted = [...things].sort((a, b) => severityRank(a.worst) - severityRank(b.worst) || (a.key < b.key ? -1 : 1));
	const reach = (zoom < CLUSTER_FAR_ZOOM ? CLUSTER_PIXELS_FAR : CLUSTER_PIXELS) / zoom;
	const cells = new Map<string, TPinMark[]>();
	const marks: TPinMark[] = [];

	for (const thing of sorted) {
		const spot = pinSpot(scene, thing, zoom, boxes);
		if (spot == null) {
			continue;
		}
		const cellX = Math.floor(spot.x / reach);
		const cellY = Math.floor(spot.y / reach);
		let joined: TPinMark | null = null;
		if (!standAlone.has(thing.key)) {
			for (let dx = -1; dx <= 1 && joined == null; dx++) {
				for (let dy = -1; dy <= 1 && joined == null; dy++) {
					joined = cells.get(`${String(cellX + dx)}:${String(cellY + dy)}`)?.find((mark) => Math.hypot(mark.x - spot.x, mark.y - spot.y) <= reach) ?? null;
				}
			}
		}
		if (joined != null) {
			joined.things.push(thing);
			continue;
		}
		const mark: TPinMark = { key: thing.key, x: spot.x, y: spot.y, worst: thing.worst, things: [thing] };
		marks.push(mark);
		if (!standAlone.has(thing.key)) {
			const cell = `${String(cellX)}:${String(cellY)}`;
			cells.set(cell, [...(cells.get(cell) ?? []), mark]);
		}
	}
	return marks;
}
