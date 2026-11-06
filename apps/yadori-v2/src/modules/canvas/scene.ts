import type { TCore } from '@/environment/core';
import { portKindsConnect } from '@/modules/project';
import { boxContains, boxInside, boxesTouch, type TBox, type TPoint } from './camera';
import { partShape, placementBox, placementPoint, shapeScale, sideOfPort, type TPartShape, type TShapePort } from './geometry';
import { kindLook, materialLook, materialWidth, type TLineLook } from './looks';
import { routeBetween, type TRouteEnd } from './route-around';
import { fitRoute, nearestOnRoute, routeBox, type TAnchor } from './routes';

/** A thing on a canvas that can be selected */
export type TItemKind = 'placement' | 'frame' | 'run' | 'joint' | 'note';

export interface TItemRef {
	kind: TItemKind;
	id: string;
}

export interface TScenePlacement {
	id: string;
	placement: TCore.Placement;
	definition: TCore.PartDefinition;
	shape: TPartShape;
	ports: Map<string, TShapePort>;
}

export interface TSceneRun {
	id: string;
	run: TCore.Run;
	route: TCore.Point[];
	box: TBox;
	look: TLineLook;
	isUndecided: boolean;
	/** The real outer width in millimetres, when the pack gives it */
	width: number | null;
	/** Its ends follow a dashed box, so the route depends on the zoom */
	touchesDashed: boolean;
}

export interface TSceneFrame {
	id: string;
	frame: TCore.Frame;
	depth: number;
}

export interface TScene {
	canvasId: string;
	zoom: number;
	project: TCore.Project;
	kinds: Map<string, TCore.PortKind>;
	runFacts: TRunFacts;
	placements: TScenePlacement[];
	placementById: Map<string, TScenePlacement>;
	/** Outer frames first, so nested frames draw and hit on top */
	frames: TSceneFrame[];
	runs: TSceneRun[];
	runById: Map<string, TSceneRun>;
	joints: { id: string; joint: TCore.Joint }[];
	notes: { id: string; note: TCore.Note }[];
	/** `placementId:portId` of every port with something attached */
	connectedPorts: Set<string>;
}

export function portKey(ref: TCore.PortRef): string {
	return `${ref.placementId}:${ref.portId}`;
}

/** What's on one canvas, with everything worked out that drawing and hit testing need */
/** The text readings the analysis gives a connection, as `run:name`. One of them can decide its colour. */
export type TRunFacts = Map<string, string>;

export function runFactsOf(analysis: TCore.Analysis | null): TRunFacts {
	const facts: TRunFacts = new Map();
	for (const reading of analysis?.flows.runs ?? []) {
		if (typeof reading.value?.value === 'string') {
			facts.set(`${reading.runId}:${reading.name}`, reading.value.value);
		}
	}
	return facts;
}

export function buildScene(project: TCore.Project, canvasId: string, kinds: Map<string, TCore.PortKind>, zoom: number, runFacts: TRunFacts = new Map()): TScene {
	const placements: TScenePlacement[] = [];
	const placementById = new Map<string, TScenePlacement>();
	for (const [id, placement] of Object.entries(project.placements)) {
		const definition = project.parts[placement.partId]?.definition;
		if (placement.canvasId !== canvasId || definition == null) {
			continue;
		}
		const shape = partShape(definition);
		const item: TScenePlacement = { id, placement, definition, shape, ports: new Map(shape.ports.map((port) => [port.port.id, port])) };
		placements.push(item);
		placementById.set(id, item);
	}
	placements.sort((a, b) => (a.placement.order ?? 0) - (b.placement.order ?? 0));

	const scene: TScene = {
		canvasId,
		zoom,
		project,
		kinds,
		runFacts,
		placements,
		placementById,
		frames: [],
		runs: [],
		runById: new Map(),
		joints: [],
		notes: [],
		connectedPorts: new Set()
	};

	scene.frames = Object.entries(project.frames)
		.filter(([, frame]) => frame.canvasId === canvasId)
		.map(([id, frame]) => ({ id, frame, depth: frameDepth(project, frame) }))
		.sort((a, b) => a.depth - b.depth);

	for (const [id, run] of Object.entries(project.runs)) {
		if (run.canvasId !== canvasId) {
			continue;
		}
		const item = buildRun(scene, id, run);
		if (item != null) {
			scene.runs.push(item);
			scene.runById.set(id, item);
		}
		for (const conductor of run.conductors) {
			scene.connectedPorts.add(portKey(conductor.a));
			scene.connectedPorts.add(portKey(conductor.b));
		}
	}
	for (const [id, joint] of Object.entries(project.joints)) {
		if (placementById.has(joint.a.placementId) && placementById.has(joint.b.placementId)) {
			scene.joints.push({ id, joint });
			scene.connectedPorts.add(portKey(joint.a));
			scene.connectedPorts.add(portKey(joint.b));
		}
	}
	scene.notes = Object.entries(project.notes)
		.filter(([, note]) => note.canvasId === canvasId)
		.map(([id, note]) => ({ id, note }));
	return scene;
}

function frameDepth(project: TCore.Project, frame: TCore.Frame): number {
	let depth = 0;
	let parentId = frame.parentId ?? null;
	while (parentId != null && depth < 32) {
		depth += 1;
		parentId = project.frames[parentId]?.parentId ?? null;
	}
	return depth;
}

const partBoxes = new WeakMap<TScene, { zoom: number; boxes: TBox[] }>();

/** The boxes of the parts on a canvas, once per scene and zoom, as many routes ask. A dashed box's size follows the zoom. */
export function boxesOfParts(scene: TScene): TBox[] {
	const known = partBoxes.get(scene);
	if (known != null && known.zoom === scene.zoom) {
		return known.boxes;
	}
	const boxes = scene.placements.map((item) => boxOfPlacement(scene, item));
	partBoxes.set(scene, { zoom: scene.zoom, boxes });
	return boxes;
}

/** A route end with the part it's on, in the same box a route around that part sees */
export function routeEndOf(scene: TScene, ref: TCore.PortRef, anchor: TAnchor): TRouteEnd {
	const index = scene.placements.findIndex((item) => item.id === ref.placementId);
	return { ...anchor, own: boxesOfParts(scene)[index] ?? null };
}

/** A route around the parts between two ports */
export function routeBetweenPorts(scene: TScene, refA: TCore.PortRef, a: TAnchor, refB: TCore.PortRef, b: TAnchor): TPoint[] {
	return routeBetween(routeEndOf(scene, refA, a), routeEndOf(scene, refB, b), boxesOfParts(scene));
}

const freshRoutes = new WeakMap<TCore.Run, { key: string; route: TPoint[] }>();

/**
 * A connection with no route of its own, as an agent or a file can make one. It stays as first worked out for as long as its
 * ends don't move, so nothing shifts when other things do. Parts added later don't move it: Reroute does.
 */
function freshRoute(scene: TScene, run: TCore.Run, conductor: TCore.Conductor, a: TAnchor, b: TAnchor): TPoint[] {
	const key = `${String(a.x)},${String(a.y)},${String(a.side)},${String(b.x)},${String(b.y)},${String(b.side)}`;
	const known = freshRoutes.get(run);
	if (known?.key === key) {
		return known.route;
	}
	const route = routeBetweenPorts(scene, conductor.a, a, conductor.b, b);
	freshRoutes.set(run, { key, route });
	return route;
}

function buildRun(scene: TScene, id: string, run: TCore.Run): TSceneRun | null {
	const conductor = run.conductors[0];
	if (conductor == null) {
		return null;
	}
	const a = anchorOf(scene, conductor.a);
	const b = anchorOf(scene, conductor.b);
	if (a == null || b == null) {
		return null;
	}
	const route = run.route.length >= 2 ? fitRoute(run.route, a, b) : freshRoute(scene, run, conductor, a, b);
	const material = run.materialId != null ? (scene.project.parts[run.materialId]?.definition ?? null) : null;
	const port = portOf(scene, conductor.a);
	const kind = scene.kinds.get(port?.port.kind ?? '');
	const inherited = kind?.looksByFact != null ? (scene.runFacts.get(`${id}:${kind.looksByFact.fact}`) ?? null) : null;
	const look = materialLook(material, kindLook(port?.port, kind, inherited), scene.kinds);
	return {
		id,
		run,
		route,
		box: routeBox(route),
		look,
		isUndecided: run.materialId == null,
		width: materialWidth(material),
		touchesDashed: run.conductors.some(
			(one) => scene.placementById.get(one.a.placementId)?.shape.isTrueScale === false || scene.placementById.get(one.b.placementId)?.shape.isTrueScale === false
		)
	};
}

export function portOf(scene: TScene, ref: TCore.PortRef): TShapePort | null {
	return scene.placementById.get(ref.placementId)?.ports.get(ref.portId) ?? null;
}

/** Where a port is now, and the way a route leaves it */
export function anchorOf(scene: TScene, ref: TCore.PortRef, offset?: TPoint): TAnchor | null {
	const item = scene.placementById.get(ref.placementId);
	const port = item?.ports.get(ref.portId);
	if (item == null || port == null) {
		return null;
	}
	const point = placementPoint(item.placement, item.shape, scene.zoom, port);
	return { x: point.x + (offset?.x ?? 0), y: point.y + (offset?.y ?? 0), side: sideOfPort(item.placement, item.shape, port) };
}

export function boxOfPlacement(scene: TScene, item: TScenePlacement): TBox {
	return placementBox(item.placement, item.shape, scene.zoom);
}

export function boxOfFrame(frame: TCore.Frame): TBox {
	return { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
}

/** A note's rough size, in millimetres. It wraps at 320 px, and is that many millimetres until zooming in past true size. */
export function boxOfNote(scene: TScene, note: TCore.Note): TBox {
	const lineWidths = note.text.split('\n').map((line) => Math.max(line.length, 4) * 6.6);
	const width = Math.min(Math.max(...lineWidths), 320);
	const lines = lineWidths.reduce((total, lineWidth) => total + Math.ceil(lineWidth / 320), 0);
	const scale = 1 / Math.max(scene.zoom, 1);
	return { x: note.x, y: note.y, width: (width + 12) * scale, height: (lines * 16 + 8) * scale };
}

export function boxOfItem(scene: TScene, ref: TItemRef): TBox | null {
	switch (ref.kind) {
		case 'placement': {
			const item = scene.placementById.get(ref.id);
			return item != null ? boxOfPlacement(scene, item) : null;
		}
		case 'frame': {
			const frame = scene.project.frames[ref.id];
			return frame != null ? boxOfFrame(frame) : null;
		}
		case 'run':
			return scene.runById.get(ref.id)?.box ?? null;
		case 'joint': {
			const joint = scene.project.joints[ref.id];
			const anchor = joint != null ? anchorOf(scene, joint.a) : null;
			return anchor != null ? { x: anchor.x, y: anchor.y, width: 0, height: 0 } : null;
		}
		case 'note': {
			const note = scene.project.notes[ref.id];
			return note != null ? boxOfNote(scene, note) : null;
		}
	}
}

// MARK: - Connecting

/** Both kinds known: the pack decides. A kind no loaded pack knows can only be told apart by its name. */
export function kindsConnect(kinds: Map<string, TCore.PortKind>, a: string, b: string): boolean {
	const kindA = kinds.get(a);
	const kindB = kinds.get(b);
	return kindA != null && kindB != null ? portKindsConnect(kindA, kindB) : a === b;
}

// MARK: - Hit testing

export type THit =
	| { kind: 'port'; placementId: string; portId: string }
	| { kind: 'run'; id: string; segment: number; point: TPoint }
	| { kind: 'joint'; id: string }
	| { kind: 'placement'; id: string }
	| { kind: 'note'; id: string }
	| { kind: 'frame'; id: string; isEdge: boolean };

export const PORT_HIT_PIXELS = 9;
/** Below this many pixels a part is too small to aim at its ports, so pressing it moves it */
export const PORT_MIN_PART_PIXELS = 26;
const RUN_HIT_PIXELS = 5;
/** A part smaller than this on screen is still this easy to press, with its real size unchanged */
export const TINY_PART_PIXELS = 16;

/** The nearest port within reach. `all` also reaches ports on tiny parts, while drawing a connection. */
export function hitPort(scene: TScene, world: TPoint, options: { reach?: number; all?: boolean; accept?: (ref: TCore.PortRef) => boolean } = {}): TCore.PortRef | null {
	const reach = (options.reach ?? PORT_HIT_PIXELS) / scene.zoom;
	let best: TCore.PortRef | null = null;
	let bestDistance = reach;
	for (const item of scene.placements) {
		const box = boxOfPlacement(scene, item);
		const isNear = world.x >= box.x - reach && world.x <= box.x + box.width + reach && world.y >= box.y - reach && world.y <= box.y + box.height + reach;
		if (!isNear || (options.all !== true && Math.min(box.width, box.height) * scene.zoom < PORT_MIN_PART_PIXELS)) {
			continue;
		}
		for (const port of item.shape.ports) {
			const point = placementPoint(item.placement, item.shape, scene.zoom, port);
			const distance = Math.hypot(point.x - world.x, point.y - world.y);
			const ref = { placementId: item.id, portId: port.port.id };
			if (distance <= bestDistance && (options.accept == null || options.accept(ref))) {
				best = ref;
				bestDistance = distance;
			}
		}
	}
	return best;
}

export function hitRun(scene: TScene, world: TPoint, reachPixels = RUN_HIT_PIXELS): Extract<THit, { kind: 'run' }> | null {
	const reach = reachPixels / scene.zoom;
	let best: Extract<THit, { kind: 'run' }> | null = null;
	let bestDistance = reach;
	for (const item of scene.runs) {
		const { box } = item;
		if (world.x < box.x - reach || world.x > box.x + box.width + reach || world.y < box.y - reach || world.y > box.y + box.height + reach) {
			continue;
		}
		const nearest = nearestOnRoute(item.route, world);
		if (nearest != null && nearest.distance <= bestDistance) {
			best = { kind: 'run', id: item.id, segment: nearest.segment, point: nearest.point };
			bestDistance = nearest.distance;
		}
	}
	return best;
}

export function hitPlacement(scene: TScene, world: TPoint): string | null {
	for (let index = scene.placements.length - 1; index >= 0; index--) {
		const item = scene.placements[index] as TScenePlacement;
		if (boxContains(boxOfPlacement(scene, item), world)) {
			return item.id;
		}
	}
	return null;
}

/** The smallest box a part takes for the pointer and for its outline, in millimetres. Its drawing stays its real size. */
export function pressBox(box: TBox, zoom: number): TBox {
	const least = TINY_PART_PIXELS / zoom;
	const width = Math.max(box.width, least);
	const height = Math.max(box.height, least);
	return { x: box.x + box.width / 2 - width / 2, y: box.y + box.height / 2 - height / 2, width, height };
}

/** The tiny part nearest the pointer, within its press box. A part this small is hard to hit, and wires end right on it. */
export function hitTinyPlacement(scene: TScene, world: TPoint): string | null {
	const least = TINY_PART_PIXELS / scene.zoom;
	let best: string | null = null;
	let bestDistance = Infinity;
	for (const item of scene.placements) {
		const box = boxOfPlacement(scene, item);
		if (box.width >= least && box.height >= least) {
			continue;
		}
		if (boxContains(pressBox(box, scene.zoom), world)) {
			const distance = Math.hypot(box.x + box.width / 2 - world.x, box.y + box.height / 2 - world.y);
			if (distance < bestDistance) {
				best = item.id;
				bestDistance = distance;
			}
		}
	}
	return best;
}

/** Ports first, then what's drawn on top: connections, parts and notes, then frames with the innermost first */
export function hitTest(scene: TScene, world: TPoint): THit | null {
	const port = hitPort(scene, world);
	if (port != null) {
		return { kind: 'port', ...port };
	}
	const tiny = hitTinyPlacement(scene, world);
	if (tiny != null) {
		return { kind: 'placement', id: tiny };
	}
	for (const { id, joint } of scene.joints) {
		const anchor = anchorOf(scene, joint.a);
		if (anchor != null && Math.hypot(anchor.x - world.x, anchor.y - world.y) * scene.zoom <= 6) {
			return { kind: 'joint', id };
		}
	}
	// Over a part, only a direct hit on a connection counts, so nearby wires don't take the press from the part
	const placementUnder = hitPlacement(scene, world);
	const run = hitRun(scene, world, placementUnder != null ? 2 : RUN_HIT_PIXELS);
	if (run != null) {
		return run;
	}
	for (let index = scene.notes.length - 1; index >= 0; index--) {
		const { id, note } = scene.notes[index] as { id: string; note: TCore.Note };
		if (boxContains(boxOfNote(scene, note), world)) {
			return { kind: 'note', id };
		}
	}
	if (placementUnder != null) {
		return { kind: 'placement', id: placementUnder };
	}
	return hitFrame(scene, world);
}

export function hitFrame(scene: TScene, world: TPoint): Extract<THit, { kind: 'frame' }> | null {
	const edge = 4 / scene.zoom;
	for (let index = scene.frames.length - 1; index >= 0; index--) {
		const { id, frame } = scene.frames[index] as TSceneFrame;
		if (boxContains(boxOfFrame(frame), world)) {
			const isEdge = world.x - frame.x < edge || world.y - frame.y < edge || frame.x + frame.width - world.x < edge || frame.y + frame.height - world.y < edge;
			return { kind: 'frame', id, isEdge };
		}
	}
	return null;
}

/** What a marquee takes: parts and notes it touches, frames it fully holds, connections whose whole route it holds */
export function itemsInBox(scene: TScene, box: TBox): TItemRef[] {
	const refs: TItemRef[] = [];
	for (const item of scene.placements) {
		if (boxesTouch(boxOfPlacement(scene, item), box)) {
			refs.push({ kind: 'placement', id: item.id });
		}
	}
	for (const { id, note } of scene.notes) {
		if (boxesTouch(boxOfNote(scene, note), box)) {
			refs.push({ kind: 'note', id });
		}
	}
	for (const { id, frame } of scene.frames) {
		if (boxInside(boxOfFrame(frame), box)) {
			refs.push({ kind: 'frame', id });
		}
	}
	for (const run of scene.runs) {
		if (boxInside(run.box, box)) {
			refs.push({ kind: 'run', id: run.id });
		}
	}
	return refs;
}

/** A frame and all frames nested in it */
export function frameFamily(project: TCore.Project, frameIds: Iterable<string>): Set<string> {
	const family = new Set(frameIds);
	let isGrowing = true;
	while (isGrowing) {
		isGrowing = false;
		for (const [id, frame] of Object.entries(project.frames)) {
			if (frame.parentId != null && family.has(frame.parentId) && !family.has(id)) {
				family.add(id);
				isGrowing = true;
			}
		}
	}
	return family;
}

/** The innermost frame holding a point */
export function frameAt(scene: TScene, point: TPoint, exclude?: Set<string>): string | null {
	for (let index = scene.frames.length - 1; index >= 0; index--) {
		const { id, frame } = scene.frames[index] as TSceneFrame;
		if ((exclude == null || !exclude.has(id)) && boxContains(boxOfFrame(frame), point)) {
			return id;
		}
	}
	return null;
}

/** The innermost frame fully holding a box */
export function frameAround(scene: TScene, box: TBox, exclude?: Set<string>): string | null {
	for (let index = scene.frames.length - 1; index >= 0; index--) {
		const { id, frame } = scene.frames[index] as TSceneFrame;
		if ((exclude == null || !exclude.has(id)) && boxInside(box, boxOfFrame(frame))) {
			return id;
		}
	}
	return null;
}

// MARK: - Groups

/** The outermost group a thing belongs to */
export function topGroup(project: TCore.Project, groupId: string | null | undefined): string | null {
	let current = groupId ?? null;
	let parent = current != null ? (project.groups[current]?.parentId ?? null) : null;
	while (parent != null) {
		current = parent;
		parent = project.groups[current]?.parentId ?? null;
	}
	return current;
}

/** A group and all groups nested in it */
export function groupFamily(project: TCore.Project, groupId: string): Set<string> {
	const family = new Set([groupId]);
	let isGrowing = true;
	while (isGrowing) {
		isGrowing = false;
		for (const [id, group] of Object.entries(project.groups)) {
			if (group.parentId != null && family.has(group.parentId) && !family.has(id)) {
				family.add(id);
				isGrowing = true;
			}
		}
	}
	return family;
}

export function groupMembers(scene: TScene, groupId: string): TItemRef[] {
	const family = groupFamily(scene.project, groupId);
	const refs: TItemRef[] = [];
	for (const item of scene.placements) {
		if (item.placement.groupId != null && family.has(item.placement.groupId)) {
			refs.push({ kind: 'placement', id: item.id });
		}
	}
	for (const { id, frame } of scene.frames) {
		if (frame.groupId != null && family.has(frame.groupId)) {
			refs.push({ kind: 'frame', id });
		}
	}
	return refs;
}

export function groupOfItem(scene: TScene, ref: TItemRef): string | null {
	if (ref.kind === 'placement') {
		return scene.placementById.get(ref.id)?.placement.groupId ?? null;
	}
	if (ref.kind === 'frame') {
		return scene.project.frames[ref.id]?.groupId ?? null;
	}
	return null;
}

/** Millimetres per pixel of a shape, for anything that must stay one size on screen */
export function scaleOf(scene: TScene, item: TScenePlacement): number {
	return shapeScale(item.shape, scene.zoom);
}
