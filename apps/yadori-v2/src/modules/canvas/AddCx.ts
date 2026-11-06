import { createState } from 'feature-state';
import type { TCore } from '@/environment/core';
import type { TCatalogEntry } from '@/modules/catalog/catalog-search';
import { addFromCatalogCommands, catalogPartKey, listedPartOf, originOf, pinnedDefinition } from '@/modules/project';
import type { TPartDrag } from '@/modules/shell';
import { noteRecent, portToTake } from './add-parts';
import { screenToWorld, type TPoint } from './camera';
import type { CanvasCx } from './CanvasCx';
import { newId } from './edits';
import { partShape, placementPoint, shapeScale } from './geometry';
import type { TRoll } from './rolls';
import { simplifyRoute } from './routes';
import { anchorOf, boxOfPlacement, portOf, routeBetweenPorts } from './scene';

/** What opened the add panel, which says where a part chosen from it goes */
export type TAddOrigin =
	/** Beside the rail. The part follows the pointer until a click places it. */
	| { kind: 'rail' }
	/** Over the parts list, which has no canvas to place on. The part joins the list. */
	| { kind: 'list'; client: TPoint }
	/** A right click on the canvas. The part lands where the click was. */
	| { kind: 'here'; client: TPoint }
	/** A connection let go of on empty canvas. The part lands there, connected. */
	| { kind: 'wire'; client: TPoint; from: TCore.PortRef; roll: TRoll | null };

const GRID = 10;
/** Millimetres kept clear around a part given a spot of its own */
const SPOT_GAP = 60;
const SPOT_ROWS = [0, 1, -1, 2, -2, 3, -3];
const SPOT_COLUMNS = [0, 1, 2, 3, 4, -1, -2, -3, -4];

function snapped(value: number): number {
	return Math.round(value / GRID) * GRID;
}

/**
 * One way to add: a panel that searches and shows real drawings, and a part that follows the pointer at true size until a click
 * places it. It opens at the top with an empty search, so nothing from last time is in the way. Only going on with Shift keeps
 * the search and where it was, as the next part is likely close by. Esc cancels whatever is in progress.
 */
export class AddCx {
	readonly $origin = createState<TAddOrigin | null>(null);
	readonly $query = createState('');
	/** The shelf and family being looked along, outermost first */
	readonly $path = createState<string[]>([]);
	/** The part in hand, waiting for a click. It isn't on the project until then. */
	readonly $placing = createState<TPartDrag | null>(null);
	/** Where the list was, for going on with Shift */
	private scrollTop = 0;
	/** Placing goes on to the next part: Shift held on the press or on Enter */
	private isKeyboardPlacing = false;

	constructor(private readonly cx: CanvasCx) {}

	/** The part in hand was started by keyboard and the pointer hasn't moved since */
	get isOnKeys(): boolean {
		return this.isKeyboardPlacing;
	}

	get scrollPosition(): number {
		return this.scrollTop;
	}

	rememberScroll(top: number): void {
		this.scrollTop = top;
	}

	open(origin: TAddOrigin, isGoingOn = false): void {
		// Asking for the next part with one in hand doesn't lose it: it lands where it last was, which Undo takes back
		this.place();
		if (origin.kind !== 'wire') {
			this.cx.putRollDown();
		}
		if (this.cx.$tool.value !== 'select') {
			this.cx.setTool('select');
		}
		if (!isGoingOn) {
			this.$query.set('');
			this.$path.set([]);
			this.scrollTop = 0;
		}
		this.$origin.set(origin);
	}

	/** The rail's `+`, or `A` */
	toggle(): void {
		if (this.$origin.value != null) {
			this.close();
		} else {
			this.open({ kind: 'rail' });
		}
	}

	/** On a shelf from the start, such as what's drawn with */
	openOn(shelfKey: string): void {
		this.open({ kind: 'rail' });
		this.$path.set([shelfKey]);
	}

	/** Closes it. A connection waiting for a part is let go of. */
	close(): void {
		if (this.$origin.value == null) {
			return;
		}
		if (this.$origin.value.kind === 'wire') {
			this.cx.$connect.set(null);
			this.cx.$landingRoll.set(null);
		}
		this.$origin.set(null);
	}

	/**
	 * A press or Enter on a result. What's drawn with comes to hand, and a part goes where the panel was opened for.
	 * `pointer` is where the press was, and with none the part starts somewhere free in view, for the arrow keys and Enter.
	 */
	pick(entry: TCatalogEntry, pointer: TPoint | null, isGoingOn = false): void {
		const origin = this.$origin.value ?? { kind: 'rail' as const };
		noteRecent(entry);
		if (origin.kind === 'list') {
			this.cx.project.runAll(addFromCatalogCommands(this.cx.project.$document.value, entry.pack, entry.part).commands);
			this.$origin.set(null);
			return;
		}
		if (origin.kind === 'wire') {
			this.connect(entry, origin);
			return;
		}
		this.$origin.set(null);
		if (entry.part.material != null) {
			this.cx.pickUpMaterial(entry.pack, entry.part);
			return;
		}
		const drag: TPartDrag = { payload: { type: 'catalog-part', pack: entry.pack, definition: entry.part }, definition: entry.part, x: 0, y: 0 };
		if (origin.kind === 'here') {
			this.cx.placeFromDrag({ ...drag, x: origin.client.x, y: origin.client.y });
			return;
		}
		this.startPlacing(drag, pointer, isGoingOn);
	}

	/** Adds to the parts list without placing it */
	addToList(entry: TCatalogEntry): void {
		noteRecent(entry);
		this.cx.project.runAll(addFromCatalogCommands(this.cx.project.$document.value, entry.pack, entry.part).commands);
	}

	// MARK: - The part on the pointer

	private startPlacing(drag: TPartDrag, pointer: TPoint | null, isGoingOn: boolean): void {
		const stage = this.cx.dom.stage?.getBoundingClientRect();
		if (stage == null) {
			return;
		}
		const isOverStage = pointer != null && pointer.x >= stage.left && pointer.x <= stage.right && pointer.y >= stage.top && pointer.y <= stage.bottom;
		this.isKeyboardPlacing = !isOverStage;
		this.isGoingOn = isGoingOn;
		const at = isOverStage ? pointer : this.freeSpot(drag.definition, stage);
		const placing = { ...drag, x: at.x, y: at.y };
		this.$placing.set(placing);
		this.cx.showDropGhost(placing);
		this.cx.dom.setCursor('copy');
	}

	private isGoingOn = false;

	/** The middle of the view, or the nearest spot clear of what's there and whole in view: along the row first, then the rows beside it */
	private freeSpot(definition: TCore.PartDefinition, stage: DOMRect): TPoint {
		const scene = this.cx.scene;
		const { x: cameraX, y: cameraY, zoom } = this.cx.$camera.value;
		const middle = { x: stage.left + stage.width / 2, y: stage.top + stage.height / 2 };
		if (scene == null) {
			return middle;
		}
		const shape = partShape(definition);
		const scale = shapeScale(shape, scene.zoom);
		const width = shape.width * scale;
		const height = shape.height * scale;
		const world = screenToWorld({ x: cameraX, y: cameraY, zoom }, { x: stage.width / 2, y: stage.height / 2 });
		const halfWide = stage.width / zoom / 2;
		const halfHigh = stage.height / zoom / 2;
		const isClear = (x: number, y: number): boolean =>
			scene.placements.every((item) => {
				const box = boxOfPlacement(scene, item);
				return x + width / 2 + SPOT_GAP / 2 < box.x || x - width / 2 - SPOT_GAP / 2 > box.x + box.width || y + height / 2 + SPOT_GAP / 2 < box.y || y - height / 2 - SPOT_GAP / 2 > box.y + box.height;
			});
		for (const row of SPOT_ROWS) {
			const y = world.y + row * (height + SPOT_GAP);
			if (Math.abs(y - world.y) + height / 2 > halfHigh) {
				continue;
			}
			for (const column of SPOT_COLUMNS) {
				const x = world.x + column * (width + SPOT_GAP);
				if (Math.abs(x - world.x) + width / 2 <= halfWide && isClear(x, y)) {
					return { x: stage.left + x * zoom + cameraX, y: stage.top + y * zoom + cameraY };
				}
			}
		}
		return middle;
	}

	movePlacing(clientX: number, clientY: number): void {
		const placing = this.$placing.value;
		if (placing != null) {
			this.isKeyboardPlacing = false;
			const moved = { ...placing, x: clientX, y: clientY };
			this.$placing.set(moved);
			this.cx.showDropGhost(moved);
		}
	}

	/** The arrow keys walk it across the canvas, by what's on screen a grid step */
	nudgePlacing(dx: number, dy: number): void {
		const placing = this.$placing.value;
		if (placing != null) {
			const { zoom } = this.cx.$camera.value;
			const moved = { ...placing, x: placing.x + dx * GRID * zoom, y: placing.y + dy * GRID * zoom };
			this.$placing.set(moved);
			this.cx.showDropGhost(moved);
		}
	}

	/** The pointer left the canvas, so there's nowhere to show it. It comes back with the pointer. */
	hidePlacing(): void {
		if (this.$placing.value != null && !this.isKeyboardPlacing) {
			this.cx.hideDropGhost();
		}
	}

	place(isShift = false): void {
		const placing = this.$placing.value;
		if (placing == null) {
			return;
		}
		const isGoingOn = isShift || this.isGoingOn;
		this.isGoingOn = false;
		this.$placing.set(null);
		this.cx.placeFromDrag(placing);
		this.cx.dom.setCursor('default');
		if (isGoingOn) {
			this.open({ kind: 'rail' }, true);
		}
	}

	/** True when there was one to cancel */
	cancelPlacing(): boolean {
		if (this.$placing.value == null) {
			return false;
		}
		this.$placing.set(null);
		this.cx.hideDropGhost();
		this.cx.dom.setCursor('default');
		return true;
	}

	// MARK: - A connection let go of on empty canvas

	/** The part lands where the connection was let go of, with the port that takes it there, as one Undo step */
	private connect(entry: TCatalogEntry, origin: Extract<TAddOrigin, { kind: 'wire' }>): void {
		const { cx } = this;
		const { project } = cx;
		const scene = cx.scene;
		const stage = cx.dom.stage?.getBoundingClientRect();
		const start = scene != null ? portOf(scene, origin.from) : null;
		const startAnchor = scene != null ? anchorOf(scene, origin.from) : null;
		if (scene == null || stage == null || start == null || startAnchor == null) {
			this.close();
			return;
		}
		const world = screenToWorld(cx.$camera.value, { x: origin.client.x - stage.left, y: origin.client.y - stage.top });
		const definition = pinnedDefinition(entry.pack, entry.part);
		const port = portToTake(definition, start.port, scene.kinds, { x: startAnchor.x - world.x, y: startAnchor.y - world.y });
		const shape = partShape(definition);
		const shapePort = port != null ? shape.ports.find((one) => one.port.id === port.id) : null;
		if (port == null || shapePort == null) {
			this.close();
			return;
		}
		const document = project.$document.value;
		const partId = listedPartOf(document, entry.pack, entry.part) ?? catalogPartKey(document, entry.part);
		const placementId = newId('placement');
		const local = placementPoint({ canvasId: scene.canvasId, partId, x: 0, y: 0, rotation: 0, frameId: null, groupId: null, label: null }, shape, scene.zoom, shapePort);
		const x = snapped(world.x - local.x);
		const y = snapped(world.y - local.y);
		const commands: { name: string; input: unknown }[] = [];
		if (document.parts[partId] == null) {
			commands.push({ name: 'part.add', input: { id: partId, definition, origin: originOf(entry.pack) } });
		}
		commands.push({ name: 'placement.add', input: { id: placementId, canvasId: scene.canvasId, partId, x, y } });

		project.beginGesture();
		const [isPlaced] = project.runAll(commands);
		const placed = cx.scene;
		const to = { placementId, portId: port.id };
		const a = placed != null ? anchorOf(placed, origin.from) : null;
		const b = placed != null ? anchorOf(placed, to) : null;
		if (!isPlaced || placed == null || a == null || b == null) {
			project.cancelGesture();
			this.close();
			return;
		}
		const runId = newId('run');
		const [isConnected] = project.run('run.add', { id: runId, canvasId: placed.canvasId, materialId: origin.roll?.materialId ?? null, route: simplifyRoute(routeBetweenPorts(placed, origin.from, a, to, b)), conductors: [{ a: origin.from, b: to }] });
		if (!isConnected) {
			project.cancelGesture();
			this.close();
			return;
		}
		project.commitGesture();
		cx.$connect.set(null);
		cx.$landingRoll.set(null);
		this.$origin.set(null);
		cx.$landed.set(placementId);
		cx.$settledRun.set(runId);
		cx.$wireDrop.set({ runId, point: b });
		cx.select([{ kind: 'run', id: runId }]);
	}
}
