import { portToTake } from './add-parts';
import type { TCore } from '@/environment/core';
import { boxContains, boxesTouch, boxInside, screenToWorld, unionBox, type TBox, type TPoint } from './camera';
import type { CanvasCx, TGestureKind } from './CanvasCx';
import { clipOf, findSplice, moveCommands, moveSetIsEmpty, moveSetOf, movedRoute, newId, pasteCommands, spliceCommands, type TMoveSet, type TSplice } from './edits';
import { placementPoint } from './geometry';
import { materialPortKinds, portLook } from './looks';
import { formatMetres, rollLeftText, growsRoll, rollOut, type TRoll } from './rolls';
import { autoRoute, moveSegment, routeLength, segmentIsHorizontal, simplifyRoute, withMovableSegment, type TAnchor } from './routes';
import {
	aimPort,
	anchorOf,
	boxOfFrame,
	boxOfNote,
	boxOfPlacement,
	frameAround,
	frameAt,
	frameFamily,
	hitPlacement,
	hitPort,
	hitTest,
	hitTinyPlacement,
	itemsInBox,
	kindsConnect,
	nearestPort,
	portKey,
	portOf,
	routeBetweenPorts,
	selectionOutline,
	type THit,
	type TItemRef,
	type TScene,
	type TSceneRun
} from './scene';
import { snapBox, snapCoordinate } from './snap';

export interface TPointerInfo {
	screen: TPoint;
	world: TPoint;
	isShift: boolean;
	isAlt: boolean;
	isMeta: boolean;
}

/** A drag in progress. It updates only what moved until it ends, then commits as one Undo step. */
export interface TGesture {
	move: (pointer: TPointerInfo) => void;
	up: (pointer: TPointerInfo) => void;
	cancel: () => void;
}

const GRID = 10;
const DRAG_PIXELS = 3;
const SNAP_PIXELS = 6;
const PORT_SNAP_PIXELS = 12;

// MARK: - Handles on what's selected

export type THandle =
	| { kind: 'frame-resize'; id: string; edge: TEdge }
	| { kind: 'run-segment'; id: string; segment: number }
	| { kind: 'run-bend'; id: string; index: number }
	| { kind: 'run-end'; id: string; isStart: boolean };

export type TEdge = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const EDGE_CURSORS: Record<TEdge, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };

export function frameHandles(frame: TBox): { edge: TEdge; x: number; y: number }[] {
	const { x, y, width, height } = frame;
	return [
		{ edge: 'nw', x, y },
		{ edge: 'n', x: x + width / 2, y },
		{ edge: 'ne', x: x + width, y },
		{ edge: 'e', x: x + width, y: y + height / 2 },
		{ edge: 'se', x: x + width, y: y + height },
		{ edge: 's', x: x + width / 2, y: y + height },
		{ edge: 'sw', x, y: y + height },
		{ edge: 'w', x, y: y + height / 2 }
	];
}

function handleAt(cx: CanvasCx, world: TPoint): THandle | null {
	const scene = cx.scene;
	const selection = cx.$selection.value;
	if (scene == null || selection.length !== 1) {
		return null;
	}
	const [ref] = selection as [TItemRef];
	const reach = 6 / scene.zoom;
	const isNear = (x: number, y: number): boolean => Math.abs(x - world.x) <= reach && Math.abs(y - world.y) <= reach;
	if (ref.kind === 'frame') {
		const frame = scene.project.frames[ref.id];
		if (frame != null) {
			for (const handle of frameHandles(boxOfFrame(frame))) {
				if (isNear(handle.x, handle.y)) {
					return { kind: 'frame-resize', id: ref.id, edge: handle.edge };
				}
			}
			const { x, y, width, height } = frame;
			const edge = 4 / scene.zoom;
			const isInRange = (value: number, from: number, to: number): boolean => value > from && value < to;
			if (Math.abs(world.y - y) < edge && isInRange(world.x, x, x + width)) {
				return { kind: 'frame-resize', id: ref.id, edge: 'n' };
			}
			if (Math.abs(world.y - (y + height)) < edge && isInRange(world.x, x, x + width)) {
				return { kind: 'frame-resize', id: ref.id, edge: 's' };
			}
			if (Math.abs(world.x - x) < edge && isInRange(world.y, y, y + height)) {
				return { kind: 'frame-resize', id: ref.id, edge: 'w' };
			}
			if (Math.abs(world.x - (x + width)) < edge && isInRange(world.y, y, y + height)) {
				return { kind: 'frame-resize', id: ref.id, edge: 'e' };
			}
		}
	}
	if (ref.kind === 'run') {
		const run = scene.runById.get(ref.id);
		if (run != null) {
			const { bends } = run;
			const first = bends[0];
			const last = bends.at(-1);
			if (first != null && isNear(first.x, first.y)) {
				return { kind: 'run-end', id: ref.id, isStart: true };
			}
			if (last != null && isNear(last.x, last.y)) {
				return { kind: 'run-end', id: ref.id, isStart: false };
			}
			for (let index = 1; index < bends.length - 1; index++) {
				const bend = bends[index] as TPoint;
				if (isNear(bend.x, bend.y)) {
					return { kind: 'run-bend', id: ref.id, index };
				}
			}
		}
	}
	return null;
}

// MARK: - Pointer routing

export function createPointerRouter(cx: CanvasCx) {
	let pointerId: number | null = null;
	let lastDownAt = 0;
	let lastDownScreen: TPoint = { x: 0, y: 0 };
	let pressCount = 0;
	let selectionLeft: TItemRef[] | null = null;

	const infoFrom = (event: { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }): TPointerInfo => {
		const box = cx.dom.stage?.getBoundingClientRect();
		const screen = { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
		return { screen, world: screenToWorld(cx.$camera.value, screen), isShift: event.shiftKey, isAlt: event.altKey, isMeta: event.metaKey || event.ctrlKey };
	};

	const start = (gesture: TGesture, kind: TGestureKind): void => {
		cx.gesture = gesture;
		cx.$gesture.set(kind);
		if (kind !== 'pan') {
			cx.startEdgePan();
		}
	};

	const finish = (): void => {
		cx.gesture = null;
		cx.$gesture.set(null);
		cx.$guides.set({ guides: [], gaps: [] });
		cx.$frameTarget.set(null);
		cx.$jointSnap.set(null);
	};

	/** Pointer events don't count clicks, so a quick second press close by is a double-click */
	const countPress = (pointer: TPointerInfo): number => {
		const now = performance.now();
		const isDouble = now - lastDownAt < 350 && Math.hypot(pointer.screen.x - lastDownScreen.x, pointer.screen.y - lastDownScreen.y) < 5;
		pressCount = isDouble ? pressCount + 1 : 1;
		lastDownAt = now;
		lastDownScreen = pointer.screen;
		return pressCount;
	};

	const pressOn = (pointer: TPointerInfo, presses: number): void => {
		const scene = cx.scene;
		if (scene == null) {
			return;
		}
		const tool = cx.$tool.value;
		if (cx.$isSpaceHeld.value || tool === 'hand') {
			start(new PanGesture(cx, pointer), 'pan');
			return;
		}
		if (tool === 'frame') {
			start(new FrameDrawGesture(cx, pointer), 'frame-draw');
			return;
		}
		if (tool === 'note') {
			cx.$editing.set({ kind: 'new-note', x: pointer.world.x, y: pointer.world.y });
			cx.$tool.set('select');
			return;
		}

		const held = cx.heldRoll();
		if (held != null) {
			const port = aimPort(scene, pointer.world, { reach: PORT_SNAP_PIXELS, accept: (ref) => portFitsRoll(scene, ref, held), takesBody: false });
			if (port != null) {
				start(new ConnectGesture(cx, port, held, pointer), 'connect');
				return;
			}
			const refusal = heldRefusal(scene, pointer.world, held);
			if (refusal != null) {
				cx.holdRefusal({ x: pointer.world.x, y: pointer.world.y, text: refusal, route: null, color: null });
			}
			return;
		}

		const handle = handleAt(cx, pointer.world);
		if (handle?.kind === 'frame-resize') {
			start(new FrameResizeGesture(cx, handle.id, handle.edge, pointer), 'frame-resize');
			return;
		}
		if (handle?.kind === 'run-end') {
			start(new ReconnectGesture(cx, handle.id, handle.isStart, pointer), 'connect');
			return;
		}
		if (handle?.kind === 'run-bend') {
			start(new ReshapeGesture(cx, handle.id, { bend: handle.index }, pointer), 'reshape');
			return;
		}

		const hit = hitTest(scene, pointer.world, showingPorts(cx));
		if (hit?.kind === 'port') {
			start(new ConnectGesture(cx, { placementId: hit.placementId, portId: hit.portId }, null, pointer), 'connect');
			return;
		}
		// A double press on a free spot of a selection still goes in, though its first press left the selection
		if (presses >= 2 && !pointer.isShift && selectionLeft != null && (hit == null || (hit.kind === 'frame' && !hit.isEdge))) {
			cx.select(selectionLeft);
			cx.selectInAt(pointer.world);
			selectionLeft = null;
			return;
		}
		selectionLeft = null;
		if (
			!pointer.isShift &&
			pressInsideSelection(cx, scene, hit, pointer, presses, start, (selection) => {
				selectionLeft = selection;
			})
		) {
			return;
		}
		if (hit?.kind === 'run') {
			pressSelect(cx, { kind: 'run', id: hit.id }, pointer);
			start(new ReshapeGesture(cx, hit.id, { segment: hit.segment }, pointer), 'reshape');
			return;
		}
		if (hit?.kind === 'joint') {
			pressSelect(cx, { kind: 'joint', id: hit.id }, pointer);
			return;
		}
		if (hit?.kind === 'placement' || hit?.kind === 'note') {
			const ref: TItemRef = { kind: hit.kind, id: hit.id };
			if (presses >= 2 && hit.kind === 'note') {
				cx.$editing.set({ kind: 'note', id: hit.id });
				return;
			}
			// A second press reaches into a group, whether or not it's already selected
			if (presses >= 2 && !pointer.isShift) {
				cx.select([ref]);
				start(new MoveGesture(cx, pointer), 'move');
				return;
			}
			const wasSelected = pressSelect(cx, ref, pointer);
			start(new MoveGesture(cx, pointer, wasSelected ? (up) => cx.select(cx.expandToGroup(ref, up.isMeta)) : null), 'move');
			return;
		}
		if (hit?.kind === 'frame' && hit.isEdge) {
			const ref: TItemRef = { kind: 'frame', id: hit.id };
			const wasSelected = pressSelect(cx, ref, pointer);
			start(new MoveGesture(cx, pointer, wasSelected ? (up) => cx.select(cx.expandToGroup(ref, up.isMeta)) : null), 'move');
			return;
		}
		start(new MarqueeGesture(cx, pointer, hit?.kind === 'frame' ? hit.id : null), 'marquee');
	};

	return {
		pointerDown(event: PointerEvent, target: HTMLElement): void {
			const scene = cx.scene;
			if (scene == null || cx.gesture != null) {
				return;
			}
			cx.dom.stage?.focus({ preventScroll: true });
			cx.clearRefusal();
			if (cx.$editing.value != null) {
				return;
			}
			const pointer = infoFrom(event);
			cx.lastPointer = pointer;
			pointerId = event.pointerId;
			target.setPointerCapture(event.pointerId);
			const presses = countPress(pointer);
			if (event.button === 1) {
				start(new PanGesture(cx, pointer), 'pan');
				return;
			}
			// Ctrl+click is the Mac's right click, and the menu comes from its own event
			if (event.button !== 0 || (event.ctrlKey && !event.metaKey)) {
				return;
			}
			const frameLabel = (event.target as Element).closest?.('[data-frame-label]')?.getAttribute('data-frame-label');
			if (frameLabel != null && cx.$tool.value === 'select' && cx.$heldMaterial.value === undefined && hitPort(scene, pointer.world, showingPorts(cx)) == null) {
				if (presses >= 2) {
					cx.$editing.set({ kind: 'frame', id: frameLabel });
					return;
				}
				const ref: TItemRef = { kind: 'frame', id: frameLabel };
				const wasSelected = pressSelect(cx, ref, pointer);
				start(new MoveGesture(cx, pointer, wasSelected ? (up) => cx.select(cx.expandToGroup(ref, up.isMeta)) : null), 'move');
				return;
			}
			pressOn(pointer, presses);
		},

		pointerMove(event: PointerEvent): void {
			const pointer = infoFrom(event);
			cx.lastPointer = pointer;
			if (cx.gesture != null) {
				cx.gesture.move(pointer);
				return;
			}
			updateHover(cx, pointer);
		},

		pointerUp(event: PointerEvent, target: HTMLElement): void {
			if (pointerId !== event.pointerId) {
				return;
			}
			pointerId = null;
			if (target.hasPointerCapture(event.pointerId)) {
				target.releasePointerCapture(event.pointerId);
			}
			const pointer = infoFrom(event);
			cx.lastPointer = pointer;
			const gesture = cx.gesture;
			if (gesture != null) {
				gesture.up(pointer);
				finish();
			}
			updateHover(cx, pointer);
		},

		/** The system took the pointer away, so nothing was decided: what was under way goes back, as with Esc */
		pointerCancel(event: PointerEvent, target: HTMLElement): void {
			if (pointerId !== event.pointerId) {
				return;
			}
			pointerId = null;
			if (target.hasPointerCapture(event.pointerId)) {
				target.releasePointerCapture(event.pointerId);
			}
			const gesture = cx.gesture;
			if (gesture != null) {
				gesture.cancel();
				finish();
			}
			cx.lastPointer = null;
			cx.$hover.set(null);
		},

		pointerLeave(): void {
			if (cx.gesture == null) {
				cx.$hover.set(null);
				cx.lastPointer = null;
				cx.clearLiveRefusal();
			}
			cx.$pointer.set(null);
		},

		/** After the camera rests, what's under a pointer that didn't move */
		refreshHover(): void {
			if (cx.lastPointer != null) {
				updateHover(cx, cx.withWorld(cx.lastPointer));
			}
		},

		/** Esc in a gesture */
		cancelGesture(): boolean {
			const gesture = cx.gesture;
			if (gesture == null) {
				return false;
			}
			gesture.cancel();
			finish();
			pointerId = null;
			return true;
		}
	};
}

/**
 * A press inside what's selected and on nothing else of its own moves the selection, as the outline says it's one thing. A
 * click there does what it would have done without a selection, and a second press goes in. Answers whether it took the press.
 */
function pressInsideSelection(cx: CanvasCx, scene: TScene, hit: THit | null, pointer: TPointerInfo, presses: number, start: (gesture: TGesture, kind: TGestureKind) => void, onClickAway: (selection: TItemRef[]) => void): boolean {
	const selection = cx.$selection.value;
	const outline = selectionOutline(scene, selection);
	if (outline == null || !boxContains(outline, pointer.world)) {
		return false;
	}
	const isFreeSpot = hit == null || (hit.kind === 'frame' && !hit.isEdge) || (selection.length > 1 && hit.kind === 'run' && !cx.isSelected({ kind: 'run', id: hit.id }));
	if (!isFreeSpot) {
		return false;
	}
	if (presses >= 2) {
		cx.selectInAt(pointer.world);
		return true;
	}
	start(
		new MoveGesture(cx, pointer, (up) => {
			if (hit?.kind === 'run') {
				cx.select([{ kind: 'run', id: hit.id }]);
			} else if (hit?.kind === 'frame') {
				cx.select(cx.expandToGroup({ kind: 'frame', id: hit.id }, up.isMeta));
			} else {
				cx.select([]);
			}
			onClickAway(selection);
		}),
		'move'
	);
	return true;
}

/** Selects on press. Returns whether the thing was already selected, in which case a plain click later narrows to it. */
function pressSelect(cx: CanvasCx, ref: TItemRef, pointer: TPointerInfo): boolean {
	const wasSelected = cx.isSelected(ref);
	const expanded = cx.expandToGroup(ref, pointer.isMeta);
	if (pointer.isShift) {
		const current = cx.$selection.value;
		cx.select(
			wasSelected
				? current.filter((one) => !expanded.some((other) => other.kind === one.kind && other.id === one.id))
				: [...current, ...expanded.filter((other) => !current.some((one) => one.kind === other.kind && one.id === other.id))]
		);
		return false;
	}
	if (!wasSelected) {
		cx.select(expanded);
	}
	return wasSelected && cx.$selection.value.length > expanded.length;
}

function sameHit(a: THit | null, b: THit | null): boolean {
	if (a == null || b == null) {
		return a === b;
	}
	if (a.kind === 'port' && b.kind === 'port') {
		return a.placementId === b.placementId && a.portId === b.portId;
	}
	if (a.kind === 'run' && b.kind === 'run') {
		return a.id === b.id && a.segment === b.segment;
	}
	if (a.kind === 'frame' && b.kind === 'frame') {
		return a.id === b.id && a.isEdge === b.isEdge;
	}
	return a.kind === b.kind && (a as { id: string }).id === (b as { id: string }).id;
}

/** The part whose rings are on screen now */
function showingPorts(cx: CanvasCx): string | null {
	const hover = cx.$hover.value;
	return hover?.kind === 'port' ? hover.placementId : hover?.kind === 'placement' ? hover.id : null;
}

function updateHover(cx: CanvasCx, pointer: TPointerInfo): void {
	const scene = cx.scene;
	if (scene == null) {
		return;
	}
	const held = cx.heldRoll();
	if (held != null || cx.$heldMaterial.value !== undefined) {
		cx.$pointer.set(pointer.screen);
		const port = held != null ? aimPort(scene, pointer.world, { reach: PORT_SNAP_PIXELS, accept: (ref) => portFitsRoll(scene, ref, held), takesBody: false }) : null;
		const hit: THit | null = port != null ? { kind: 'port', ...port } : null;
		if (!sameHit(cx.$hover.value, hit)) {
			cx.$hover.set(hit);
		}
		const refusal = held != null && port == null ? heldRefusal(scene, pointer.world, held) : null;
		cx.showRefusal(refusal != null ? { x: pointer.world.x, y: pointer.world.y, text: refusal, route: null, color: null } : null);
		cx.dom.setCursor(refusal != null ? 'not-allowed' : 'crosshair');
		return;
	}
	const tool = cx.$tool.value;
	if (cx.$isSpaceHeld.value || tool === 'hand') {
		if (cx.$hover.value != null) {
			cx.$hover.set(null);
		}
		cx.dom.setCursor('grab');
		return;
	}
	if (tool === 'frame' || tool === 'note') {
		cx.dom.setCursor(tool === 'note' ? 'text' : 'crosshair');
		return;
	}
	const handle = handleAt(cx, pointer.world);
	const hit = handle == null ? hitTest(scene, pointer.world, showingPorts(cx)) : null;
	if (!sameHit(cx.$hover.value, hit)) {
		cx.$hover.set(hit);
	}
	cx.dom.setCursor(cursorFor(cx, handle, hit, scene));
}

function cursorFor(cx: CanvasCx, handle: THandle | null, hit: THit | null, scene: TScene): string {
	if (handle?.kind === 'frame-resize') {
		return EDGE_CURSORS[handle.edge];
	}
	if (handle?.kind === 'run-end' || handle?.kind === 'run-bend') {
		return 'move';
	}
	if (hit?.kind === 'port') {
		return 'crosshair';
	}
	if (hit?.kind === 'run' && cx.isSelected({ kind: 'run', id: hit.id })) {
		const run = scene.runById.get(hit.id);
		return run != null && segmentIsHorizontal(run.route, hit.segment) ? 'ns-resize' : 'ew-resize';
	}
	return 'default';
}

/** A kind by the name its pack gives it */
function kindName(scene: TScene, kind: string): string {
	return scene.kinds.get(kind)?.name ?? kind;
}

/** Why a roll in hand can't start from the port under the pointer */
function heldRefusal(scene: TScene, world: TPoint, roll: TRoll): string | null {
	const port = aimPort(scene, world, { reach: PORT_SNAP_PIXELS, takesBody: false });
	const shapePort = port != null ? portOf(scene, port) : null;
	return shapePort != null ? `${roll.name} doesn't carry ${kindName(scene, shapePort.port.kind)}.` : null;
}

/** What's under a connection in the air that it can't take, and why, in one line */
/** A label printed in capitals, such as `BATTERY`, reads as a word in a sentence. A short one like `USB` is an abbreviation and stays. */
function portWords(name: string): string {
	return name.replace(/\b[A-Z]{4,}\b/g, (word) => `${word.charAt(0)}${word.slice(1).toLowerCase()}`);
}

function refusalAt(scene: TScene, world: TPoint, from: TCore.PortRef, roll: TRoll | null): { port: TCore.PortRef | null; offered: TCore.PortRef | null; text: string } | null {
	const fromPort = portOf(scene, from);
	if (fromPort == null) {
		return null;
	}
	const port = aimPort(scene, world, { reach: PORT_SNAP_PIXELS, accept: (ref) => portKey(ref) !== portKey(from), from: from.placementId });
	const shapePort = port != null ? portOf(scene, port) : null;
	if (port != null && shapePort != null) {
		const kinds = materialPortKinds(roll?.definition ?? null);
		const fits = kinds == null || kinds.includes(shapePort.port.kind);
		const name = kindName(scene, shapePort.port.kind);
		const reason = !fits && roll != null ? `${roll.name} doesn't carry ${name}.` : `${kindName(scene, fromPort.port.kind)} doesn't connect to ${name}.`;
		// It says where it can go on this part, when somewhere can
		const item = scene.placementById.get(port.placementId);
		const other = item != null ? portToTake({ ...item.definition, ports: (item.definition.ports ?? []).filter((one) => (kinds == null || kinds.includes(one.kind)) && !(port.placementId === from.placementId && one.id === from.portId)) }, fromPort.port, scene.kinds, null) : null;
		return other != null ? { port, offered: { placementId: port.placementId, portId: other.id }, text: `${reason} Use ${portWords(other.name)}.` } : { port, offered: null, text: reason };
	}
	const underId = hitTinyPlacement(scene, world) ?? hitPlacement(scene, world);
	const under = underId != null && underId !== from.placementId ? scene.placementById.get(underId) : null;
	return under != null ? { port: null, offered: null, text: `${under.placement.label ?? under.definition.name} has nothing to connect to. Select it to say what it connects with.` } : null;
}

export function portFitsRoll(scene: TScene, ref: TCore.PortRef, roll: TRoll): boolean {
	const kinds = materialPortKinds(roll.definition);
	if (kinds == null) {
		return true;
	}
	const port = portOf(scene, ref);
	return port != null && kinds.includes(port.port.kind);
}

// MARK: - Pan

class PanGesture implements TGesture {
	private last: TPoint;

	constructor(
		private readonly cx: CanvasCx,
		pointer: TPointerInfo
	) {
		this.last = pointer.screen;
		cx.dom.setCursor('grabbing');
	}

	move(pointer: TPointerInfo): void {
		if (pointer.screen.x === this.last.x && pointer.screen.y === this.last.y) {
			return;
		}
		const dx = pointer.screen.x - this.last.x;
		const dy = pointer.screen.y - this.last.y;
		this.last = pointer.screen;
		this.cx.panBy(dx, dy);
	}

	up(): void {
		this.cx.dom.setCursor(this.cx.$isSpaceHeld.value || this.cx.$tool.value === 'hand' ? 'grab' : 'default');
	}

	cancel(): void {
		this.up();
	}
}

// MARK: - Marquee

class MarqueeGesture implements TGesture {
	private readonly start: TPoint;
	private readonly startScreen: TPoint;
	private readonly base: TItemRef[];
	private isDragging = false;

	constructor(
		private readonly cx: CanvasCx,
		pointer: TPointerInfo,
		private readonly frameUnder: string | null
	) {
		this.start = pointer.world;
		this.startScreen = pointer.screen;
		this.base = pointer.isShift ? cx.$selection.value : [];
	}

	move(pointer: TPointerInfo): void {
		const scene = this.cx.scene;
		if (scene == null) {
			return;
		}
		if (!this.isDragging && Math.hypot(pointer.screen.x - this.startScreen.x, pointer.screen.y - this.startScreen.y) < DRAG_PIXELS) {
			return;
		}
		this.isDragging = true;
		const box: TBox = {
			x: Math.min(this.start.x, pointer.world.x),
			y: Math.min(this.start.y, pointer.world.y),
			width: Math.abs(pointer.world.x - this.start.x),
			height: Math.abs(pointer.world.y - this.start.y)
		};
		this.cx.$marquee.set(box);
		const touched = itemsInBox(scene, box).flatMap((ref) => this.cx.expandToGroup(ref, false));
		const merged = [...this.base];
		for (const ref of touched) {
			if (!merged.some((one) => one.kind === ref.kind && one.id === ref.id)) {
				merged.push(ref);
			}
		}
		this.cx.select(merged);
	}

	up(pointer: TPointerInfo): void {
		this.cx.$marquee.set(null);
		if (this.isDragging) {
			return;
		}
		if (this.frameUnder != null) {
			if (pointer.isShift) {
				this.cx.select([...this.cx.$selection.value, { kind: 'frame', id: this.frameUnder }]);
			} else {
				this.cx.select(this.cx.expandToGroup({ kind: 'frame', id: this.frameUnder }, pointer.isMeta));
			}
		} else if (!pointer.isShift) {
			this.cx.select([]);
		}
	}

	cancel(): void {
		this.cx.$marquee.set(null);
	}
}

// MARK: - Move

class MoveGesture implements TGesture {
	private scene: TScene;
	private set: TMoveSet;
	private base: TBox;
	private others: TBox[] = [];
	private readonly startWorld: TPoint;
	private readonly startScreen: TPoint;
	private isDragging = false;
	private isDuplicate = false;
	private dx = 0;
	private dy = 0;
	private splice: TSplice | null = null;
	private originalScene: TScene | null = null;
	private originalSelection: TItemRef[] = [];
	private originalSet: TMoveSet | null = null;
	private jointPorts: { a: TCore.PortRef; b: TCore.PortRef } | null = null;

	constructor(
		private readonly cx: CanvasCx,
		pointer: TPointerInfo,
		/** What a press that doesn't travel does instead, such as narrowing to the one of several selected things it landed on */
		private readonly onClick: ((pointer: TPointerInfo) => void) | null = null
	) {
		this.scene = cx.scene as TScene;
		this.startWorld = pointer.world;
		this.startScreen = pointer.screen;
		this.set = moveSetOf(this.scene, cx.$selection.value);
		this.base = this.boxOfSet();
	}

	private boxOfSet(): TBox {
		const scene = this.scene;
		const boxes: TBox[] = [];
		for (const id of this.set.placements) {
			const item = scene.placementById.get(id);
			if (item != null) {
				boxes.push(boxOfPlacement(scene, item));
			}
		}
		for (const id of this.set.rootFrames) {
			const frame = scene.project.frames[id];
			if (frame != null) {
				boxes.push(boxOfFrame(frame));
			}
		}
		for (const id of this.set.notes) {
			const note = scene.project.notes[id];
			if (note != null) {
				boxes.push(boxOfNote(scene, note));
			}
		}
		return unionBox(boxes) ?? { x: this.startWorld.x, y: this.startWorld.y, width: 0, height: 0 };
	}

	private collectOthers(): void {
		const scene = this.scene;
		const view = this.cx.visibleWorldBox();
		this.others = [];
		for (const item of scene.placements) {
			if (!this.set.placements.has(item.id)) {
				const box = boxOfPlacement(scene, item);
				if (boxesTouch(box, view)) {
					this.others.push(box);
				}
			}
		}
		for (const { id, frame } of scene.frames) {
			if (!this.set.frames.has(id)) {
				const box = boxOfFrame(frame);
				if (boxesTouch(box, view)) {
					this.others.push(box);
				}
			}
		}
	}

	private begin(): void {
		this.isDragging = true;
		this.originalScene = this.scene;
		this.originalSelection = this.cx.$selection.value;
		this.originalSet = this.set;
		this.collectOthers();
	}

	/** Alt while dragging leaves the original and moves a copy, and letting go of Alt takes the copy back */
	private setDuplicating(isDuplicating: boolean): void {
		if (isDuplicating === this.isDuplicate) {
			return;
		}
		this.apply(0, 0);
		this.cx.previewSplice(null);
		this.isDuplicate = isDuplicating;
		if (isDuplicating) {
			const scene = this.originalScene as TScene;
			const clip = clipOf(scene, this.originalSet as TMoveSet, this.base);
			const { commands, refs } = pasteCommands(scene.project, clip, scene.canvasId, 0, 0);
			this.cx.project.beginGesture();
			this.cx.project.runAll(commands);
			this.cx.select(refs);
			this.scene = this.cx.scene as TScene;
			this.set = moveSetOf(this.scene, refs);
		} else {
			this.cx.project.cancelGesture();
			this.cx.select(this.originalSelection);
			this.scene = this.cx.scene as TScene;
			this.set = this.originalSet as TMoveSet;
		}
		this.base = this.boxOfSet();
		this.collectOthers();
	}

	move(pointer: TPointerInfo): void {
		if (moveSetIsEmpty(this.set)) {
			return;
		}
		if (!this.isDragging) {
			if (Math.hypot(pointer.screen.x - this.startScreen.x, pointer.screen.y - this.startScreen.y) < DRAG_PIXELS) {
				return;
			}
			this.begin();
		}
		this.setDuplicating(pointer.isAlt);
		const scene = this.scene;
		let dx = pointer.world.x - this.startWorld.x;
		let dy = pointer.world.y - this.startWorld.y;
		if (pointer.isShift) {
			if (Math.abs(dx) > Math.abs(dy)) {
				dy = 0;
			} else {
				dx = 0;
			}
		}

		let guides: { guides: ReturnType<typeof snapBox>['guides']; gaps: ReturnType<typeof snapBox>['gaps'] } = { guides: [], gaps: [] };
		const moved: TBox = { ...this.base, x: this.base.x + dx, y: this.base.y + dy };
		if (pointer.isMeta) {
			dx = Math.round(moved.x) - this.base.x;
			dy = Math.round(moved.y) - this.base.y;
		} else {
			const lines = this.portLines(dx, dy);
			const snap = snapBox({
				box: moved,
				others: this.others,
				movingLines: lines.moving,
				targetLines: lines.targets,
				threshold: SNAP_PIXELS / scene.zoom,
				grid: GRID
			});
			dx += snap.dx;
			dy += snap.dy;
			guides = { guides: snap.guides, gaps: snap.gaps };
		}
		if (pointer.isShift) {
			if (Math.abs(pointer.world.x - this.startWorld.x) > Math.abs(pointer.world.y - this.startWorld.y)) {
				dy = 0;
			} else {
				dx = 0;
			}
		}

		this.jointPorts = null;
		this.splice = null;
		const single = this.singleFreePlacement();
		const joint = this.findJoint(dx, dy);
		if (joint != null) {
			dx = joint.dx;
			dy = joint.dy;
			guides = { guides: [], gaps: [] };
			this.jointPorts = { a: joint.a, b: joint.b };
			this.cx.$jointSnap.set(joint.point);
		} else {
			this.cx.$jointSnap.set(null);
			if (single != null && !pointer.isMeta) {
				const box = boxOfPlacement(scene, single);
				const movedBox = { ...box, x: box.x + dx, y: box.y + dy };
				const splice = findSplice(scene, single.definition, movedBox, new Set());
				if (splice != null) {
					this.splice = splice;
					dx = splice.x - box.x;
					dy = splice.y - box.y;
					guides = { guides: [], gaps: [] };
					this.cx.previewSplice(splice, { ...box, x: splice.x, y: splice.y });
				}
			}
		}
		if (this.splice == null) {
			this.cx.previewSplice(null);
		}

		this.cx.$guides.set(guides);
		const center = { x: this.base.x + this.base.width / 2 + dx, y: this.base.y + this.base.height / 2 + dy };
		this.cx.$frameTarget.set(frameAt(scene, center, this.set.frames));
		this.apply(dx, dy);
	}

	/** A part with nothing attached, which can land on a connection */
	private singleFreePlacement() {
		const scene = this.scene;
		if (this.set.placements.size !== 1 || this.set.frames.size > 0) {
			return null;
		}
		const item = scene.placementById.get([...this.set.placements][0] as string);
		if (item == null || item.shape.ports.some((port) => scene.connectedPorts.has(`${item.id}:${port.port.id}`))) {
			return null;
		}
		return item;
	}

	/** Moved ports line up with the far ends of their wires, so connections come out straight */
	private portLines(dx: number, dy: number): { moving: { x: number[]; y: number[] }; targets: { x: number[]; y: number[] } } {
		const scene = this.scene;
		const moving = { x: [] as number[], y: [] as number[] };
		const targets = { x: [] as number[], y: [] as number[] };
		if (this.set.placements.size > 6) {
			return { moving, targets };
		}
		for (const run of scene.runs) {
			const conductor = run.run.conductors[0];
			if (conductor == null) {
				continue;
			}
			const isA = this.set.placements.has(conductor.a.placementId);
			const isB = this.set.placements.has(conductor.b.placementId);
			if (isA === isB) {
				continue;
			}
			const mine = anchorOf(scene, isA ? conductor.a : conductor.b);
			const far = anchorOf(scene, isA ? conductor.b : conductor.a);
			if (mine != null && far != null) {
				moving.x.push(mine.x + dx);
				moving.y.push(mine.y + dy);
				targets.x.push(far.x);
				targets.y.push(far.y);
			}
		}
		return { moving, targets };
	}

	/** Two ports that can join, touching after this move, form a joint */
	private findJoint(dx: number, dy: number): { dx: number; dy: number; a: TCore.PortRef; b: TCore.PortRef; point: TPoint } | null {
		const scene = this.scene;
		if (this.set.placements.size !== 1 || this.set.frames.size > 0) {
			return null;
		}
		const item = scene.placementById.get([...this.set.placements][0] as string);
		if (item == null) {
			return null;
		}
		const reach = 10;
		for (const shapePort of item.shape.ports) {
			const key = `${item.id}:${shapePort.port.id}`;
			const start = placementPoint(item.placement, item.shape, scene.zoom, shapePort);
			const world = { x: start.x + dx, y: start.y + dy };
			const ref = nearestPort(scene, world, reach, (other) => {
				const port = portOf(scene, other);
				return other.placementId !== item.id && port != null && portKey(other) !== key && kindsConnect(scene.kinds, shapePort.port.kind, port.port.kind);
			});
			const anchor = ref != null ? anchorOf(scene, ref) : null;
			if (ref != null && anchor != null) {
				return { dx: anchor.x - start.x, dy: anchor.y - start.y, a: { placementId: item.id, portId: shapePort.port.id }, b: ref, point: { x: anchor.x, y: anchor.y } };
			}
		}
		return null;
	}

	private apply(dx: number, dy: number): void {
		const scene = this.scene;
		const { dom } = this.cx;
		this.dx = dx;
		this.dy = dy;
		for (const id of this.set.placements) {
			const placement = scene.project.placements[id] as TCore.Placement | undefined;
			if (placement != null) {
				dom.setPlacement(id, { ...placement, x: placement.x + dx, y: placement.y + dy }, scene);
				dom.moveLabel(`placement:${id}`, placement.x + dx, placement.y + dy);
			}
		}
		for (const id of this.set.frames) {
			const frame = scene.project.frames[id];
			if (frame != null) {
				dom.setFrame(id, frame.x + dx, frame.y + dy, frame.width, frame.height);
				dom.moveLabel(`frame:${id}`, frame.x + dx, frame.y + dy);
			}
		}
		for (const id of this.set.notes) {
			const note = scene.project.notes[id];
			if (note != null) {
				dom.moveLabel(`note:${id}`, note.x + dx, note.y + dy);
			}
		}
		for (const run of scene.runs) {
			if (this.splice?.runId === run.id) {
				continue;
			}
			const route = movedRoute(run, this.set, dx, dy);
			if (route != null) {
				dom.setRoute(run, dx === 0 && dy === 0 ? run.route : route);
			}
		}
		for (const { id, joint } of scene.joints) {
			const isA = this.set.placements.has(joint.a.placementId);
			const isB = this.set.placements.has(joint.b.placementId);
			if (isA || isB) {
				const a = anchorOf(scene, joint.a, isA ? { x: dx, y: dy } : undefined);
				const b = anchorOf(scene, joint.b, isB ? { x: dx, y: dy } : undefined);
				if (a != null && b != null) {
					dom.setJoint(id, a, b);
				}
			}
		}
		this.cx.$moveOffset.set({ dx, dy });
	}

	up(pointer: TPointerInfo): void {
		this.cx.$moveOffset.set(null);
		if (!this.isDragging) {
			if (!pointer.isShift) {
				this.onClick?.(pointer);
			}
			return;
		}
		const scene = this.scene;
		const { dx, dy } = this;
		const commands = moveCommands(scene, this.set, dx, dy);

		// Parts and frames belong to the frame they land in
		for (const id of this.set.placements) {
			if (this.set.carriedPlacements.has(id)) {
				continue;
			}
			const item = scene.placementById.get(id);
			if (item != null) {
				const box = boxOfPlacement(scene, item);
				const frameId = frameAt(scene, { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }, this.set.frames);
				if (frameId !== item.placement.frameId) {
					commands.push({ name: 'placement.update', input: { id, frameId } });
				}
			}
		}
		const family = frameFamily(scene.project, this.set.rootFrames);
		for (const id of this.set.rootFrames) {
			const frame = scene.project.frames[id];
			if (frame != null) {
				const parentId = frameAround(scene, { x: frame.x + dx, y: frame.y + dy, width: frame.width, height: frame.height }, family);
				if (parentId !== (frame.parentId ?? null)) {
					commands.push({ name: 'frame.update', input: { id, parentId } });
				}
			}
		}

		// Joints form where ports touch and go when they part. Two parts joined while drawn apart stay joined wherever they go.
		for (const { id, joint } of scene.joints) {
			const isA = this.set.placements.has(joint.a.placementId);
			const isB = this.set.placements.has(joint.b.placementId);
			if (isA !== isB && (dx !== 0 || dy !== 0) && jointTouches(scene, joint)) {
				commands.push({ name: 'joint.remove', input: { id } });
			}
		}
		if (this.jointPorts != null) {
			commands.push({ name: 'joint.add', input: { id: newId('joint'), a: this.jointPorts.a, b: this.jointPorts.b } });
		}

		if (this.splice != null) {
			const item = scene.placementById.get([...this.set.placements][0] as string);
			if (item != null) {
				const placement = { ...item.placement, x: item.placement.x + dx, y: item.placement.y + dy };
				commands.push(...spliceCommands(scene, this.splice, item.id, placement, item.definition));
			}
		}
		this.cx.$splice.set(null);

		const hasChanged = dx !== 0 || dy !== 0 || this.isDuplicate;
		if (hasChanged && commands.length > 0) {
			this.cx.project.runAll(commands);
		}
		if (this.isDuplicate) {
			this.cx.project.commitGesture();
		}
	}

	cancel(): void {
		this.cx.$moveOffset.set(null);
		this.cx.previewSplice(null);
		this.apply(0, 0);
		this.cx.$moveOffset.set(null);
		if (this.isDuplicate) {
			this.cx.project.cancelGesture();
			this.cx.select([]);
		}
	}
}

/** Whether two joined ports sit on each other, as opposed to being drawn apart */
export function jointTouches(scene: TScene, joint: TCore.Joint): boolean {
	const a = anchorOf(scene, joint.a);
	const b = anchorOf(scene, joint.b);
	return a != null && b != null && Math.hypot(a.x - b.x, a.y - b.y) <= 1;
}

// MARK: - Connect

function litPorts(scene: TScene, from: TCore.PortRef, roll: TRoll | null): Set<string> {
	const fromPort = portOf(scene, from);
	const lit = new Set<string>();
	if (fromPort == null) {
		return lit;
	}
	const fits = materialPortKinds(roll?.definition ?? null);
	for (const item of scene.placements) {
		for (const shapePort of item.shape.ports) {
			const ref = { placementId: item.id, portId: shapePort.port.id };
			const isSelf = item.id === from.placementId && shapePort.port.id === from.portId;
			const fitsRoll = fits == null || fits.includes(shapePort.port.kind);
			if (!isSelf && fitsRoll && kindsConnect(scene.kinds, fromPort.port.kind, shapePort.port.kind)) {
				lit.add(portKey(ref));
			}
		}
	}
	return lit;
}

class ConnectGesture implements TGesture {
	private readonly scene: TScene;
	private readonly lit: Set<string>;
	private readonly startScreen: TPoint;
	private isDragging = false;
	private target: TCore.PortRef | null = null;
	private drawn = 0;
	private wasOpeningRoll = false;
	private refused: { port: TCore.PortRef | null; offered: TCore.PortRef | null; text: string } | null = null;

	constructor(
		private readonly cx: CanvasCx,
		private readonly from: TCore.PortRef,
		private readonly roll: TRoll | null,
		pointer: TPointerInfo
	) {
		this.scene = cx.scene as TScene;
		this.lit = litPorts(this.scene, from, roll);
		this.startScreen = pointer.screen;
		this.publish(pointer.world);
	}

	private publish(cursor: TPoint): void {
		const scene = this.scene;
		const a = anchorOf(scene, this.from);
		if (a == null) {
			return;
		}
		const b: TAnchor | null = this.target != null ? anchorOf(scene, this.target) : { x: cursor.x, y: cursor.y, side: null };
		// On its way to a port it goes around what's in the way. Following the cursor it stays plain, so it doesn't jump about.
		const route = b == null ? [] : this.target != null ? routeBetweenPorts(scene, this.from, a, this.target, b) : autoRoute(a, b);
		this.drawn = routeLength(route);
		this.cx.$connect.set({ from: this.from, route, target: this.target, lit: this.lit, roll: this.roll, drawn: this.drawn, cursor, refused: this.refused?.port ?? null, offered: this.refused?.offered ?? null });
		if (this.roll != null) {
			const out = rollOut(this.roll, this.drawn / 1000);
			const isFresh = out.opensNewRoll || growsRoll(this.roll, out);
			if (isFresh !== this.wasOpeningRoll) {
				this.wasOpeningRoll = isFresh;
				this.cx.$landingRoll.set(isFresh ? this.roll.materialId : null);
			}
		}
	}

	move(pointer: TPointerInfo): void {
		const scene = this.scene;
		if (!this.isDragging && Math.hypot(pointer.screen.x - this.startScreen.x, pointer.screen.y - this.startScreen.y) >= DRAG_PIXELS) {
			this.isDragging = true;
		}
		const port = aimPort(scene, pointer.world, {
			reach: PORT_SNAP_PIXELS,
			accept: (ref) => this.lit.has(portKey(ref)),
			from: this.from.placementId
		});
		if (portKeyOrNull(port) !== portKeyOrNull(this.target)) {
			this.target = port;
			if (port != null) {
				this.cx.playTick();
			}
		}
		this.refused = port == null && this.isDragging ? refusalAt(scene, pointer.world, this.from, this.roll) : null;
		this.publish(pointer.world);
		this.cx.showRefusal(this.refused != null ? { x: pointer.world.x, y: pointer.world.y, text: this.refused.text, route: null, color: null } : null);
	}

	up(pointer: TPointerInfo): void {
		const connect = this.cx.$connect.value;
		// Let go of on empty canvas, it asks what it goes to, and the line stays where it is in the meantime
		if (this.isDragging && this.target == null && this.refused == null && connect != null) {
			const box = this.cx.dom.stage?.getBoundingClientRect();
			this.cx.add.open({ kind: 'wire', client: { x: pointer.screen.x + (box?.left ?? 0), y: pointer.screen.y + (box?.top ?? 0) }, from: this.from, roll: this.roll });
			return;
		}
		this.cx.$connect.set(null);
		this.cx.$landingRoll.set(null);
		const scene = this.scene;
		if (this.refused != null && this.isDragging && connect != null) {
			const port = portOf(scene, this.from);
			const color = connect.roll?.materialId != null ? connect.roll.look.color : port != null ? portLook(port.port, scene.kinds.get(port.port.kind)).color : null;
			this.cx.holdRefusal({ x: connect.cursor.x, y: connect.cursor.y, text: this.refused.text, route: connect.route, color });
			return;
		}
		this.cx.clearRefusal();
		// A press that didn't become a drag is a click on the part. Selecting at the press would open its panel over where the wire is going.
		if (!this.isDragging && this.roll == null) {
			this.cx.select(this.cx.expandToGroup({ kind: 'placement', id: this.from.placementId }, false));
		}
		if (!this.isDragging || this.target == null || connect == null) {
			return;
		}
		const a = anchorOf(scene, this.from);
		const b = anchorOf(scene, this.target);
		if (a == null || b == null) {
			return;
		}
		const distance = Math.hypot(a.x - b.x, a.y - b.y);
		if (distance < 2) {
			const id = newId('joint');
			const [isJointOk] = this.cx.project.run('joint.add', { id, a: this.from, b: this.target });
			if (isJointOk) {
				this.cx.select([{ kind: 'joint', id }]);
			}
			return;
		}
		const id = newId('run');
		const [isRunOk] = this.cx.project.run('run.add', {
			id,
			canvasId: scene.canvasId,
			materialId: this.roll?.materialId ?? null,
			route: simplifyRoute(connect.route),
			conductors: [{ a: this.from, b: this.target }]
		});
		if (!isRunOk) {
			return;
		}
		this.cx.$settledRun.set(id);
		this.cx.$wireDrop.set({ runId: id, point: b });
		if (this.roll == null) {
			this.cx.select([{ kind: 'run', id }]);
		} else {
			this.noticeForNewRoll(connect);
		}
	}

	/** One run can't be joined from leftovers, so a fresh roll joins the parts list, and the app says why once */
	private noticeForNewRoll(connect: { drawn: number }): void {
		const roll = this.roll;
		if (roll == null) {
			return;
		}
		const out = rollOut(roll, connect.drawn / 1000);
		if (growsRoll(roll, out) && roll.rollLength != null && out.rollLength != null) {
			this.cx.showNotice({
				title: `Now a ${String(out.rollLength)} m roll`,
				body: `The ${String(roll.rollLength)} m roll ran out with this connection, so the parts list moves up to the next size.`,
				canUndo: true
			});
			return;
		}
		if (!out.opensNewRoll || roll.left == null || out.rollLength == null) {
			return;
		}
		const drawn = `~${formatMetres(connect.drawn / 1000)}`;
		if (out.isTooLong) {
			this.cx.showNotice({
				title: 'This connection is longer than any roll',
				body: `It takes ${drawn}, and ${roll.name} comes in ${formatMetres(out.rollLength)} at most. One connection can't be joined from leftovers.`,
				canUndo: true
			});
			return;
		}
		this.cx.showNotice({
			title: 'A new roll joined the parts list',
			body: `This connection takes ${drawn} and the most left on a roll was ${rollLeftText(roll, roll.left)}. One connection can't be joined from leftovers, so it starts a new ${formatMetres(out.rollLength)} roll.`,
			canUndo: true
		});
	}

	cancel(): void {
		this.cx.$connect.set(null);
		this.cx.$landingRoll.set(null);
		this.cx.clearRefusal();
	}
}

function portKeyOrNull(ref: TCore.PortRef | null): string | null {
	return ref != null ? portKey(ref) : null;
}

/** Drags one end of a connection to another port */
class ReconnectGesture implements TGesture {
	private readonly scene: TScene;
	private readonly run: TSceneRun;
	private readonly fixed: TCore.PortRef;
	private readonly lit: Set<string>;
	private target: TCore.PortRef | null = null;
	private refused: { port: TCore.PortRef | null; offered: TCore.PortRef | null; text: string } | null = null;

	constructor(
		private readonly cx: CanvasCx,
		runId: string,
		private readonly isStart: boolean,
		pointer: TPointerInfo
	) {
		this.scene = cx.scene as TScene;
		this.run = this.scene.runById.get(runId) as TSceneRun;
		const conductor = this.run.run.conductors[0] as TCore.Conductor;
		this.fixed = isStart ? conductor.b : conductor.a;
		this.lit = litPorts(this.scene, this.fixed, cx.$rolls.value.find((roll) => roll.materialId === this.run.run.materialId) ?? null);
		this.move(pointer);
	}

	move(pointer: TPointerInfo): void {
		const scene = this.scene;
		const port = aimPort(scene, pointer.world, { reach: PORT_SNAP_PIXELS, accept: (ref) => this.lit.has(portKey(ref)), from: this.fixed.placementId });
		if (portKeyOrNull(port) !== portKeyOrNull(this.target) && port != null) {
			this.cx.playTick();
		}
		this.target = port;
		this.refused = port == null ? refusalAt(scene, pointer.world, this.fixed, null) : null;
		this.cx.showRefusal(this.refused != null ? { x: pointer.world.x, y: pointer.world.y, text: this.refused.text, route: null, color: null } : null);
		const fixedAnchor = anchorOf(scene, this.fixed);
		const moving: TAnchor | null = port != null ? anchorOf(scene, port) : { x: pointer.world.x, y: pointer.world.y, side: null };
		if (fixedAnchor == null || moving == null) {
			return;
		}
		const route = port == null ? (this.isStart ? autoRoute(moving, fixedAnchor) : autoRoute(fixedAnchor, moving)) : this.isStart ? routeBetweenPorts(scene, port, moving, this.fixed, fixedAnchor) : routeBetweenPorts(scene, this.fixed, fixedAnchor, port, moving);
		this.cx.dom.setRoute(this.run, route);
		this.cx.$connect.set({ from: this.fixed, route, target: port, lit: this.lit, roll: null, drawn: routeLength(route), cursor: pointer.world, refused: this.refused?.port ?? null, offered: this.refused?.offered ?? null });
	}

	up(): void {
		const connect = this.cx.$connect.value;
		this.cx.$connect.set(null);
		if (this.target == null || connect == null) {
			const { refused } = this;
			this.cancel();
			if (refused != null && connect != null) {
				this.cx.holdRefusal({ x: connect.cursor.x, y: connect.cursor.y, text: refused.text, route: null, color: null });
			}
			return;
		}
		this.cx.clearRefusal();
		const conductor = this.run.run.conductors[0] as TCore.Conductor;
		const nextConductor = this.isStart ? { a: this.target, b: conductor.b } : { a: conductor.a, b: this.target };
		const rest = this.run.run.conductors.slice(1);
		this.cx.project.runAll([
			{ name: 'run.setConductors', input: { id: this.run.id, conductors: [nextConductor, ...rest] } },
			{ name: 'run.setRoute', input: { id: this.run.id, route: simplifyRoute(connect.route) } }
		]);
	}

	cancel(): void {
		this.cx.$connect.set(null);
		this.cx.clearRefusal();
		this.cx.dom.setRoute(this.run, this.run.route);
	}
}

// MARK: - Reshape

class ReshapeGesture implements TGesture {
	private readonly scene: TScene;
	private readonly run: TSceneRun;
	private readonly startScreen: TPoint;
	private route: TPoint[];
	private segments: number[] = [];
	private isDragging = false;

	constructor(
		private readonly cx: CanvasCx,
		runId: string,
		private readonly grab: { segment: number } | { bend: number },
		pointer: TPointerInfo
	) {
		this.scene = cx.scene as TScene;
		this.run = this.scene.runById.get(runId) as TSceneRun;
		this.startScreen = pointer.screen;
		this.route = this.run.route;
	}

	private prepare(): void {
		const grab = this.grab;
		if ('segment' in grab) {
			const prepared = withMovableSegment(this.run.route, grab.segment);
			this.route = prepared.route;
			this.segments = [prepared.segment];
			return;
		}
		// A bend moves its two segments. The later one goes first, so the earlier one's index still holds.
		const later = withMovableSegment(this.run.route, grab.bend);
		const earlier = withMovableSegment(later.route, grab.bend - 1);
		this.route = earlier.route;
		const shift = earlier.segment - (grab.bend - 1);
		this.segments = [earlier.segment, later.segment + shift];
	}

	move(pointer: TPointerInfo): void {
		if (!this.isDragging) {
			if (Math.hypot(pointer.screen.x - this.startScreen.x, pointer.screen.y - this.startScreen.y) < DRAG_PIXELS) {
				return;
			}
			this.isDragging = true;
			this.prepare();
		}
		const threshold = SNAP_PIXELS / this.scene.zoom;
		let next = this.route;
		for (const segment of this.segments) {
			const isSideways = segmentIsHorizontal(next, segment);
			const raw = isSideways ? pointer.world.y : pointer.world.x;
			const lines = next.flatMap((point, index) => (index !== segment && index !== segment + 1 ? [isSideways ? point.y : point.x] : []));
			const coordinate = pointer.isMeta ? Math.round(raw) : snapCoordinate(raw, lines, threshold, GRID);
			next = moveSegment(next, segment, coordinate);
		}
		this.cx.dom.setRoute(this.run, next);
		this.cx.$routeDraft.set({ runId: this.run.id, route: next });
	}

	up(): void {
		const draft = this.cx.$routeDraft.value;
		this.cx.$routeDraft.set(null);
		if (this.isDragging && draft != null) {
			this.cx.project.run('run.setRoute', { id: this.run.id, route: simplifyRoute(draft.route) });
		}
	}

	cancel(): void {
		this.cx.$routeDraft.set(null);
		this.cx.dom.setRoute(this.run, this.run.route);
	}
}

// MARK: - Frames

class FrameDrawGesture implements TGesture {
	private readonly start: TPoint;

	constructor(
		private readonly cx: CanvasCx,
		pointer: TPointerInfo
	) {
		this.start = pointer.isMeta ? pointer.world : { x: Math.round(pointer.world.x / GRID) * GRID, y: Math.round(pointer.world.y / GRID) * GRID };
	}

	move(pointer: TPointerInfo): void {
		const snap = (value: number): number => (pointer.isMeta ? Math.round(value) : Math.round(value / GRID) * GRID);
		const x = snap(pointer.world.x);
		const y = snap(pointer.world.y);
		this.cx.$frameDraft.set({ x: Math.min(this.start.x, x), y: Math.min(this.start.y, y), width: Math.abs(x - this.start.x), height: Math.abs(y - this.start.y) });
	}

	up(): void {
		const box = this.cx.$frameDraft.value;
		const scene = this.cx.scene;
		this.cx.$frameDraft.set(null);
		this.cx.$tool.set('select');
		if (box == null || scene == null || box.width < 20 || box.height < 20) {
			return;
		}
		const id = newId('frame');
		const parentId = frameAround(scene, box);
		const commands: { name: string; input: unknown }[] = [{ name: 'frame.add', input: { id, canvasId: scene.canvasId, name: `Frame ${scene.frames.length + 1}`, ...box, parentId } }];
		// What it's drawn around joins it, as when it's dropped in
		for (const item of scene.placements) {
			const part = boxOfPlacement(scene, item);
			if (boxInside(part, box)) {
				commands.push({ name: 'placement.update', input: { id: item.id, frameId: id } });
			}
		}
		for (const { id: frameId, frame } of scene.frames) {
			if (boxInside(boxOfFrame(frame), box) && (frame.parentId ?? null) === parentId) {
				commands.push({ name: 'frame.update', input: { id: frameId, parentId: id } });
			}
		}
		const [isFrameOk] = this.cx.project.runAll(commands);
		if (isFrameOk) {
			this.cx.select([{ kind: 'frame', id }]);
		}
	}

	cancel(): void {
		this.cx.$frameDraft.set(null);
	}
}

class FrameResizeGesture implements TGesture {
	private readonly scene: TScene;
	private readonly frame: TCore.Frame;
	private draft: TBox;

	constructor(
		private readonly cx: CanvasCx,
		private readonly id: string,
		private readonly edge: TEdge,
		_pointer: TPointerInfo
	) {
		this.scene = cx.scene as TScene;
		this.frame = this.scene.project.frames[id] as TCore.Frame;
		this.draft = boxOfFrame(this.frame);
		cx.dom.setCursor(EDGE_CURSORS[edge]);
	}

	move(pointer: TPointerInfo): void {
		const { frame, edge } = this;
		const threshold = SNAP_PIXELS / this.scene.zoom;
		const others = this.scene.placements.map((item) => boxOfPlacement(this.scene, item));
		const linesX = others.flatMap((box) => [box.x, box.x + box.width]);
		const linesY = others.flatMap((box) => [box.y, box.y + box.height]);
		const snapX = (value: number): number => (pointer.isMeta ? Math.round(value) : snapCoordinate(value, linesX, threshold, GRID));
		const snapY = (value: number): number => (pointer.isMeta ? Math.round(value) : snapCoordinate(value, linesY, threshold, GRID));
		let left = frame.x;
		let top = frame.y;
		let right = frame.x + frame.width;
		let bottom = frame.y + frame.height;
		if (edge.includes('w')) {
			left = Math.min(snapX(pointer.world.x), right - GRID);
		}
		if (edge.includes('e')) {
			right = Math.max(snapX(pointer.world.x), left + GRID);
		}
		if (edge.includes('n')) {
			top = Math.min(snapY(pointer.world.y), bottom - GRID);
		}
		if (edge.includes('s')) {
			bottom = Math.max(snapY(pointer.world.y), top + GRID);
		}
		this.draft = { x: left, y: top, width: right - left, height: bottom - top };
		this.cx.dom.setFrame(this.id, left, top, right - left, bottom - top);
		this.cx.dom.moveLabel(`frame:${this.id}`, left, top);
		this.cx.$frameResize.set({ id: this.id, box: this.draft });
	}

	up(): void {
		this.cx.$frameResize.set(null);
		this.cx.project.run('frame.update', { id: this.id, ...this.draft });
	}

	cancel(): void {
		this.cx.$frameResize.set(null);
		this.cx.dom.setFrame(this.id, this.frame.x, this.frame.y, this.frame.width, this.frame.height);
		this.cx.dom.moveLabel(`frame:${this.id}`, this.frame.x, this.frame.y);
	}
}

