import type { TCore } from '@/environment/core';
import { portKindsConnect } from '@/modules/project';
import { boxContains, boxInside, boxesTouch, unionBox, type TBox, type TPoint } from './camera';
import { partShape, placementBox, placementPoint, shapeScale, sideOfPort, type TPartShape, type TShapePort } from './geometry';
import { kindLook, materialLook, materialWidth, type TLineLook } from './looks';
import { PORT_REACH_PIXELS, portLayout, TINY_PART_PIXELS, type TPortLayout } from './ports';
import { plainLanes, workOutLanes } from './lanes';
import { NOTE_EXCERPT_CHARACTER, NOTE_EXCERPT_HEIGHT, NOTE_EXCERPT_LEAD, NOTE_LEAST_EXCERPT, NOTE_MARK_PIXELS, NOTE_SHORT_LENGTH, NOTE_WORDS_ZOOM, noteExcerpt, noteScale, type TNoteForm } from './notes';
import { routeBetween, type TRouteEnd } from './route-around';
import { autoRoute, fitRoute, nearestOnRoute, routeBox, type TAnchor } from './routes';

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
	/** The route itself, in millimetres */
	route: TCore.Point[];
	/** The line as drawn at this zoom, stepped aside from those it runs along with */
	drawn: TPoint[];
	/** The route's own points as drawn, one for one */
	bends: TPoint[];
	/** Which of the route's segments each drawn segment belongs to */
	segmentOf: number[];
	box: TBox;
	look: TLineLook;
	isUndecided: boolean;
	/** The real outer width in millimetres, when the pack gives it */
	width: number | null;
	/** Its ends follow a dashed box, so the route depends on the zoom */
	touchesDashed: boolean;
	/** Which way things flow along its route, when its ports say: 1 from start to end, -1 back, 0 not known */
	flow: 1 | -1 | 0;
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
	/** The zoom the lines as drawn were last worked out at */
	lanesZoom: number;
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
		connectedPorts: new Set(),
		lanesZoom: zoom
	};

	scene.frames = Object.entries(project.frames)
		.filter(([, frame]) => frame.canvasId === canvasId)
		.map(([id, frame]) => ({ id, frame, depth: frameDepth(project, frame) }))
		.sort((a, b) => a.depth - b.depth);

	scene.notes = Object.entries(project.notes)
		.filter(([, note]) => note.canvasId === canvasId)
		.map(([id, note]) => ({ id, note }));

	// In a set order, as which lane a line takes follows it, and a project read from a file can list them any way
	for (const [id, run] of Object.entries(project.runs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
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
	layOutRuns(scene);
	return scene;
}

/** Works out each connection's line as drawn at the scene's zoom. Returns those that changed, which the drawing needs told. */
export function layOutRuns(scene: TScene): TSceneRun[] {
	scene.lanesZoom = scene.zoom;
	const lanes = workOutLanes(scene.runs.map((run) => run.route), scene.runs.map((run) => run.width), scene.zoom);
	const changed: TSceneRun[] = [];
	scene.runs.forEach((run, index) => {
		const lane = lanes[index];
		if (lane != null) {
			if (lane.drawn !== run.drawn) {
				changed.push(run);
			}
			run.drawn = lane.drawn;
			run.bends = lane.bends;
			run.segmentOf = lane.segmentOf;
			run.box = routeBox(lane.drawn);
		}
	});
	return changed;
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

/** Where a part's name goes first: above it, unless all its ports face up, where its connections leave. So wires rarely meet it. */
export function nameGoesBelowPart(item: TScenePlacement): boolean {
	const sides = item.shape.ports.map((port) => sideOfPort(item.placement, item.shape, port));
	return sides.includes('top') && !sides.includes('bottom');
}

/** The room a part's name takes beside it on screen, at a zoom a route is usually looked at from */
const NAME_LINE_PIXELS = 18;
const NAME_CHARACTER_PIXELS = 6.4;
const NAME_MOST_PIXELS = 180;
const NAME_ZOOM_LEAST = 0.5;

const routeBoxes = new WeakMap<TScene, { zoom: number; parts: TBox[]; names: TBox[] }>();

/** What routes keep off, once per scene and zoom, as many routes ask: each part then each note, and apart from those, each part's name. A dashed box's size follows the zoom. */
function boxesForRoutes(scene: TScene): { parts: TBox[]; names: TBox[] } {
	const known = routeBoxes.get(scene);
	if (known != null && known.zoom === scene.zoom) {
		return known;
	}
	const zoom = Math.max(scene.zoom, NAME_ZOOM_LEAST);
	const bodies = scene.placements.map((item) => boxOfPlacement(scene, item));
	const names = scene.placements.map((item, index) => {
		const box = bodies[index] as TBox;
		const text = item.placement.label ?? item.definition.name;
		const width = Math.max(box.width, Math.min(text.length * NAME_CHARACTER_PIXELS + 10, NAME_MOST_PIXELS) / zoom);
		const height = NAME_LINE_PIXELS / zoom;
		return { x: box.x + box.width / 2 - width / 2, y: nameGoesBelowPart(item) ? box.y + box.height : box.y - height, width, height };
	});
	const found = { zoom: scene.zoom, parts: [...bodies, ...scene.notes.map(({ note }) => fullNoteBox(note, Math.min(scene.zoom, 1)))], names };
	routeBoxes.set(scene, found);
	return found;
}

/** A route end with the part it's on, in the same box a route around that part sees */
export function routeEndOf(scene: TScene, ref: TCore.PortRef, anchor: TAnchor): TRouteEnd {
	const index = scene.placements.findIndex((item) => item.id === ref.placementId);
	const { parts, names } = boxesForRoutes(scene);
	return { ...anchor, own: parts[index] ?? null, name: names[index] ?? null };
}

/** A route around the parts between two ports */
export function routeBetweenPorts(scene: TScene, refA: TCore.PortRef, a: TAnchor, refB: TCore.PortRef, b: TAnchor): TPoint[] {
	const { parts, names } = boxesForRoutes(scene);
	return routeBetween(routeEndOf(scene, refA, a), routeEndOf(scene, refB, b), parts, names);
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
		...plainLanes(route),
		box: routeBox(route),
		look,
		isUndecided: run.materialId == null,
		width: materialWidth(material),
		touchesDashed: run.conductors.some(
			(one) => scene.placementById.get(one.a.placementId)?.shape.isTrueScale === false || scene.placementById.get(one.b.placementId)?.shape.isTrueScale === false
		),
		flow: flowAlong(port?.port, portOf(scene, conductor.b)?.port)
	};
}

/** What the ports at each end say about which way things go. If they disagree, nothing is said. */
function flowAlong(a: TCore.Port | undefined, b: TCore.Port | undefined): 1 | -1 | 0 {
	const from = a?.facts?.['flowDirection']?.value;
	const to = b?.facts?.['flowDirection']?.value;
	const forward = from === 'out' || to === 'in';
	const back = from === 'in' || to === 'out';
	return forward === back ? 0 : forward ? 1 : -1;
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

const NOTE_CHARACTER_PIXELS = 7.2;
const NOTE_WIDTH_PIXELS = 320;
/** Words don't fill a line to its end */
const NOTE_WRAP_PIXELS = 280;

/** All of a note's words, in pixels at true size. It wraps at 320 px of its own text, however large it's drawn. */
function fullNoteSize(note: TCore.Note): { width: number; height: number } {
	const lineWidths = note.text.split('\n').map((line) => Math.max(line.length, 4) * NOTE_CHARACTER_PIXELS);
	const width = Math.min(Math.max(...lineWidths), NOTE_WIDTH_PIXELS);
	const lines = lineWidths.reduce((total, lineWidth) => total + Math.ceil(lineWidth / NOTE_WRAP_PIXELS), 0);
	return { width: width + 12, height: lines * 16 + 8 };
}

/** All of a note's words as drawn at this zoom, in millimetres */
function fullNoteBox(note: TCore.Note, zoom: number): TBox {
	const { width, height } = fullNoteSize(note);
	const scale = noteScale(zoom) / zoom;
	return { x: note.x, y: note.y, width: width * scale, height: height * scale };
}

const noteFormsOf = new WeakMap<TScene, { zoom: number; forms: Map<TCore.Note, TNoteForm>; room: Map<TCore.Note, number> }>();

/**
 * How each note shows at this zoom. Its words show where they don't cover parts or another note: at true size that's up to
 * how they were placed. So a note is readable at the zoom a person works at, and it's a matter of parts, never of connections.
 */
export function noteForm(scene: TScene, note: TCore.Note): TNoteForm {
	return noteFormsAt(scene).forms.get(note) ?? 'full';
}

/** The first words of a note as far as it has room for them */
export function noteWords(scene: TScene, note: TCore.Note): string {
	return noteExcerpt(note.text, noteFormsAt(scene).room.get(note));
}

function noteFormsAt(scene: TScene): { zoom: number; forms: Map<TCore.Note, TNoteForm>; room: Map<TCore.Note, number> } {
	const { zoom } = scene;
	let known = noteFormsOf.get(scene);
	if (known?.zoom !== zoom) {
		const forms = new Map<TCore.Note, TNoteForm>();
		const parts = zoom < NOTE_TRUE_ZOOM ? scene.placements.map((item) => boxOfPlacement(scene, item)) : [];
		const shown: TBox[] = [];
		for (const { note: one } of scene.notes) {
			const isShort = one.text.length <= NOTE_SHORT_LENGTH;
			if (zoom < NOTE_WORDS_ZOOM) {
				forms.set(one, isShort ? 'none' : 'mark');
				continue;
			}
			const box = fullNoteBox(one, zoom);
			const isCrowded = zoom < NOTE_TRUE_ZOOM && (parts.some((part) => boxesTouch(part, box)) || shown.some((other) => boxesTouch(other, box)));
			if (isCrowded) {
				forms.set(one, isShort ? 'mark' : 'excerpt');
			} else {
				forms.set(one, 'full');
				shown.push(box);
			}
		}
		// An excerpt ends where the next note or part begins along its line, or it's just the mark
		const room = new Map<TCore.Note, number>();
		for (const { note: one } of scene.notes) {
			if (forms.get(one) !== 'excerpt') {
				continue;
			}
			const height = NOTE_EXCERPT_HEIGHT / zoom;
			const ahead = [...parts, ...scene.notes.filter(({ note: other }) => other !== one && forms.get(other) !== 'none').map(({ note: other }) => ({ x: other.x, y: other.y, width: 0, height }))];
			const nearest = ahead.reduce((least, box) => (box.x > one.x && box.y < one.y + height && box.y + box.height > one.y ? Math.min(least, box.x - one.x) : least), Infinity);
			const characters = Math.floor((nearest * zoom - NOTE_EXCERPT_LEAD) / NOTE_EXCERPT_CHARACTER);
			if (characters < NOTE_LEAST_EXCERPT) {
				forms.set(one, 'mark');
			} else {
				room.set(one, characters);
			}
		}
		known = { zoom, forms, room };
		noteFormsOf.set(scene, known);
	}
	return known;
}

/** From this zoom a note's words take about their own place on the canvas, so where they lie is what the person chose */
const NOTE_TRUE_ZOOM = 0.84;

/** What a note takes on the canvas as it shows now, in millimetres. A note showing nothing keeps its true size. */
export function boxOfNote(scene: TScene, note: TCore.Note): TBox {
	const { zoom } = scene;
	switch (noteForm(scene, note)) {
		case 'full':
			return fullNoteBox(note, zoom);
		case 'excerpt':
			return { x: note.x, y: note.y, width: (noteWords(scene, note).length * NOTE_EXCERPT_CHARACTER + NOTE_EXCERPT_LEAD) / zoom, height: NOTE_EXCERPT_HEIGHT / zoom };
		case 'mark':
			return { x: note.x, y: note.y, width: NOTE_MARK_PIXELS / zoom, height: NOTE_MARK_PIXELS / zoom };
		case 'none': {
			const { width, height } = fullNoteSize(note);
			return { x: note.x, y: note.y, width, height };
		}
	}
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

const RUN_HIT_PIXELS = 5;
const JOINT_HIT_PIXELS = 6;
const JOINT_HIT_OVER_PART_PIXELS = 3;
export { TINY_PART_PIXELS };

function portLayoutOf(scene: TScene, item: TScenePlacement): TPortLayout {
	return portLayout(item.shape, item.placement.rotation, scene.zoom);
}

/** A part's rings, where they're drawn, in millimetres */
export function portRings(scene: TScene, item: TScenePlacement): { ref: TCore.PortRef; x: number; y: number; realX: number; realY: number; isMoved: boolean; side: TShapePort['side'] }[] {
	const { zoom } = scene;
	return portLayoutOf(scene, item).spots.map((spot) => ({
		ref: { placementId: item.id, portId: spot.shapePort.port.id },
		x: item.placement.x + spot.x / zoom,
		y: item.placement.y + spot.y / zoom,
		realX: item.placement.x + spot.realX / zoom,
		realY: item.placement.y + spot.realY / zoom,
		isMoved: spot.isMoved,
		side: spot.side
	}));
}

/** Whether a part could have a ring under the pointer, without working out its rings */
function isWithinPortRange(item: TScenePlacement, box: TBox, world: TPoint, zoom: number): boolean {
	const reach = (item.shape.ports.length * 7 + 40) / zoom;
	return world.x >= box.x - reach && world.x <= box.x + box.width + reach && world.y >= box.y - reach && world.y <= box.y + box.height + reach;
}

/**
 * The port a press takes, at any zoom and with no hover before it. A ring on its port takes a press within its reach, which
 * the layout keeps small enough that most of the part stays free to move, and on the port itself. A ring stepped outside its
 * part takes a press there, unless another part is under the pointer: at a low zoom those rings stand over neighbours, and
 * what's visibly there comes first. `showing` is the part whose rings are on screen, as those can be pressed wherever they are.
 */
export function hitPort(scene: TScene, world: TPoint, showing: string | null = null): TCore.PortRef | null {
	const { zoom } = scene;
	let best: TCore.PortRef | null = null;
	let bestDistance = Infinity;
	let bodies: { id: string; box: TBox }[] | null = null;
	for (const item of scene.placements) {
		if (item.shape.ports.length === 0) {
			continue;
		}
		const box = boxOfPlacement(scene, item);
		if (!isWithinPortRange(item, box, world, zoom)) {
			continue;
		}
		const layout = portLayoutOf(scene, item);
		for (const spot of layout.spots) {
			const ringDistance = Math.hypot(item.placement.x + spot.x / zoom - world.x, item.placement.y + spot.y / zoom - world.y) * zoom;
			const distance = layout.isStepped ? ringDistance : Math.min(ringDistance, Math.hypot(item.placement.x + spot.realX / zoom - world.x, item.placement.y + spot.realY / zoom - world.y) * zoom + 1);
			if (distance > layout.reach || distance >= bestDistance) {
				continue;
			}
			if (layout.isStepped && item.id !== showing) {
				bodies ??= scene.placements.map((other) => ({ id: other.id, box: pressBox(boxOfPlacement(scene, other), zoom) }));
				if (bodies.some((other) => other.id !== item.id && boxContains(other.box, world))) {
					continue;
				}
			}
			best = { placementId: item.id, portId: spot.shapePort.port.id };
			bestDistance = distance;
		}
	}
	return best;
}

/**
 * The port a connection in the air is aiming at, among those `accept` allows. Near a port or its ring it takes that port.
 * Anywhere else over a part takes that part's nearest allowed port, so a connection can land on a part without precision.
 * `from` is the part it left, which has to be aimed at exactly, as the pointer starts out over it.
 */
export function aimPort(scene: TScene, world: TPoint, options: { reach?: number; accept?: (ref: TCore.PortRef) => boolean; from?: string; takesBody?: boolean } = {}): TCore.PortRef | null {
	const { zoom } = scene;
	const { reach = PORT_REACH_PIXELS, accept, from, takesBody = true } = options;
	let best: TCore.PortRef | null = null;
	let bestDistance = reach;
	let body: TCore.PortRef | null = null;
	let bodyDistance = Infinity;
	for (const item of scene.placements) {
		if (item.shape.ports.length === 0) {
			continue;
		}
		const box = boxOfPlacement(scene, item);
		if (!isWithinPortRange(item, box, world, zoom)) {
			continue;
		}
		const isOver = takesBody && item.id !== from && boxContains(pressBox(box, zoom), world);
		let isOnOther = false;
		let itemBody: TCore.PortRef | null = null;
		let itemBodyDistance = Infinity;
		for (const ring of portRings(scene, item)) {
			const distance = Math.min(Math.hypot(ring.x - world.x, ring.y - world.y), Math.hypot(ring.realX - world.x, ring.realY - world.y)) * zoom;
			if (accept != null && !accept(ring.ref)) {
				isOnOther ||= distance <= reach;
				continue;
			}
			if (distance <= bestDistance) {
				best = ring.ref;
				bestDistance = distance;
			}
			if (isOver && distance < itemBodyDistance) {
				itemBody = ring.ref;
				itemBodyDistance = distance;
			}
		}
		// Right on a port it can't take, that's what's meant, and not another port of the same part
		if (itemBody != null && !isOnOther && itemBodyDistance < bodyDistance) {
			body = itemBody;
			bodyDistance = itemBodyDistance;
		}
	}
	return best ?? body;
}

/** The nearest real port within reach, wherever its ring is drawn: what two parts touch with */
export function nearestPort(scene: TScene, world: TPoint, reachPixels: number, accept: (ref: TCore.PortRef) => boolean): TCore.PortRef | null {
	const reach = reachPixels / scene.zoom;
	let best: TCore.PortRef | null = null;
	let bestDistance = reach;
	for (const item of scene.placements) {
		const box = boxOfPlacement(scene, item);
		if (world.x < box.x - reach || world.x > box.x + box.width + reach || world.y < box.y - reach || world.y > box.y + box.height + reach) {
			continue;
		}
		for (const port of item.shape.ports) {
			const point = placementPoint(item.placement, item.shape, scene.zoom, port);
			const distance = Math.hypot(point.x - world.x, point.y - world.y);
			const ref = { placementId: item.id, portId: port.port.id };
			if (distance <= bestDistance && accept(ref)) {
				best = ref;
				bestDistance = distance;
			}
		}
	}
	return best;
}

function runEndsOn(run: TSceneRun, placementId: string): boolean {
	return run.run.conductors.some((one) => one.a.placementId === placementId || one.b.placementId === placementId);
}

/** How many connections and joints already end on a port. A port takes several. */
export function connectionsOnPort(scene: TScene, ref: TCore.PortRef): number {
	const isThere = (end: TCore.PortRef): boolean => end.placementId === ref.placementId && end.portId === ref.portId;
	return scene.runs.filter((item) => item.run.conductors.some((one) => isThere(one.a) || isThere(one.b))).length + scene.joints.filter(({ joint }) => isThere(joint.a) || isThere(joint.b)).length;
}

/** `skipEndsOn` leaves out connections ending on that part: on its body they mustn't take a press from it */
export function hitRun(scene: TScene, world: TPoint, reachPixels = RUN_HIT_PIXELS, skipEndsOn: string | null = null): Extract<THit, { kind: 'run' }> | null {
	const reach = reachPixels / scene.zoom;
	let best: Extract<THit, { kind: 'run' }> | null = null;
	let bestDistance = reach;
	for (const item of scene.runs) {
		const { box } = item;
		if (skipEndsOn != null && runEndsOn(item, skipEndsOn)) {
			continue;
		}
		if (world.x < box.x - reach || world.x > box.x + box.width + reach || world.y < box.y - reach || world.y > box.y + box.height + reach) {
			continue;
		}
		const nearest = nearestOnRoute(item.drawn, world);
		if (nearest != null && nearest.distance <= bestDistance) {
			best = { kind: 'run', id: item.id, segment: item.segmentOf[nearest.segment] ?? 0, point: nearest.point };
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

/** The joint under the pointer, at its dot or along the line between two parts drawn apart */
function hitJoint(scene: TScene, world: TPoint, isOverPart: boolean): string | null {
	const reach = (isOverPart ? JOINT_HIT_OVER_PART_PIXELS : JOINT_HIT_PIXELS) / scene.zoom;
	for (const { id, joint } of scene.joints) {
		const a = anchorOf(scene, joint.a);
		const b = anchorOf(scene, joint.b);
		if (a == null || b == null) {
			continue;
		}
		if (Math.hypot(a.x - world.x, a.y - world.y) <= reach) {
			return id;
		}
		if (!isOverPart && Math.hypot(a.x - b.x, a.y - b.y) > 1) {
			const nearest = nearestOnRoute(autoRoute(a, b), world);
			if (nearest != null && nearest.distance <= RUN_HIT_PIXELS / scene.zoom) {
				return id;
			}
		}
	}
	return null;
}

/** Rings first, then what's drawn on top: connections, parts and notes, then frames with the innermost first */
export function hitTest(scene: TScene, world: TPoint, showing: string | null = null): THit | null {
	const port = hitPort(scene, world, showing);
	if (port != null) {
		return { kind: 'port', ...port };
	}
	const tiny = hitTinyPlacement(scene, world);
	if (tiny != null) {
		return { kind: 'placement', id: tiny };
	}
	// Over a part, what ends on it is the part's, as its body moves it: only a press right on a joint's dot takes that.
	const placementUnder = hitPlacement(scene, world);
	const jointHit = hitJoint(scene, world, placementUnder != null);
	if (jointHit != null) {
		return { kind: 'joint', id: jointHit };
	}
	// And only a direct hit on a connection passing over it counts.
	const run = hitRun(scene, world, placementUnder != null ? 2 : RUN_HIT_PIXELS, placementUnder);
	if (run != null) {
		return run;
	}
	for (let index = scene.notes.length - 1; index >= 0; index--) {
		const { id, note } = scene.notes[index] as { id: string; note: TCore.Note };
		if (noteForm(scene, note) !== 'none' && boxContains(boxOfNote(scene, note), world)) {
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
		if (noteForm(scene, note) !== 'none' && boxesTouch(boxOfNote(scene, note), box)) {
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

/** How far the one outline around several selected things stands off them, in pixels */
const OUTLINE_PAD_PIXELS = 6;

/**
 * The outline that makes a selection one thing, in millimetres, where pressing inside it moves it: around several things, or
 * one frame. Null for one part or note, whose own body already says that, and for connections, which have no inside.
 */
export function selectionOutline(scene: TScene, selection: TItemRef[]): TBox | null {
	const [only] = selection;
	if (selection.length === 1 && only?.kind === 'frame') {
		return boxOfItem(scene, only);
	}
	const boxes = selection.length > 1 ? selection.flatMap((ref) => (ref.kind === 'run' || ref.kind === 'joint' ? [] : (boxOfItem(scene, ref) ?? []))) : [];
	const box = unionBox(boxes);
	if (box == null || boxes.length < 2) {
		return null;
	}
	const pad = OUTLINE_PAD_PIXELS / scene.zoom;
	return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

/** Millimetres per pixel of a shape, for anything that must stay one size on screen */
export function scaleOf(scene: TScene, item: TScenePlacement): number {
	return shapeScale(item.shape, scene.zoom);
}
