import { createState } from 'feature-state';
import type { TCore } from '@/environment/core';
import type { TCatalogEntry } from '@/modules/catalog/catalog-search';
import { freeKey } from '@/modules/parts/parts-model';
import { addFromCatalogCommands, catalogPartKey, listedPartOf, originOf, pinnedDefinition, type TOwnPartStart } from '@/modules/project';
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
 * One way to add: a panel that searches and shows real drawings. A part picked from it is on the canvas at once, in a free spot in
 * view, and selected, so what's there is plainly there. Dragging a tile out chooses the spot first, with the part at true size
 * under the pointer. It opens at the top with an empty search, so nothing from last time is in the way. Only going on with Shift
 * keeps the search and where it was, as the next part is likely close by.
 */
export class AddCx {
	readonly $origin = createState<TAddOrigin | null>(null);
	readonly $query = createState('');
	/** The shelf and family being looked along, outermost first */
	readonly $path = createState<string[]>([]);
	/** Goes up with each opening, as going on with Shift opens it again with no close the panel would see */
	readonly $openings = createState(0);
	/** Where the list was, for going on with Shift */
	private scrollTop = 0;

	constructor(private readonly cx: CanvasCx) {}

	get scrollPosition(): number {
		return this.scrollTop;
	}

	rememberScroll(top: number): void {
		this.scrollTop = top;
	}

	open(origin: TAddOrigin, isGoingOn = false): void {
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
		this.$openings.set(this.$openings.value + 1);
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

	/** A press or Enter on a result. What's drawn with comes to hand, and a part goes where the panel was opened for. */
	pick(entry: TCatalogEntry, isGoingOn = false): void {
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
		this.landInView(drag);
		if (isGoingOn) {
			this.open({ kind: 'rail' }, true);
		}
	}

	/** A part of a person's own: their name for it, with what it connects with from what it starts from. It goes where any part would. */
	pickOwn(name: string, start: TOwnPartStart): void {
		const part: TCore.PartDefinition = { ...start.part, id: freeKey(this.cx.project.$document.value.parts, name), name };
		this.pick({ pack: start.pack, part });
	}

	/** Adds to the parts list without placing it */
	addToList(entry: TCatalogEntry): void {
		noteRecent(entry);
		this.cx.project.runAll(addFromCatalogCommands(this.cx.project.$document.value, entry.pack, entry.part).commands);
	}

	// MARK: - A spot of its own

	private landInView(drag: TPartDrag): void {
		const stage = this.cx.dom.stage?.getBoundingClientRect();
		if (stage != null) {
			const spot = this.freeSpot(drag.definition, stage);
			this.cx.placeFromDrag({ ...drag, x: spot.x, y: spot.y }, false);
			// With no room left in view it lands beside the rest, and the view takes them all in
			if (!spot.isInView) {
				this.cx.zoomToFit(true);
			}
		}
	}

	/** The nearest spot clear of what's there and whole in view: along the row from the middle, then the rows beside it. With none, the nearest clear one outside the view. */
	private freeSpot(definition: TCore.PartDefinition, stage: DOMRect): TPoint & { isInView: boolean } {
		const scene = this.cx.scene;
		const { x: cameraX, y: cameraY, zoom } = this.cx.$camera.value;
		const middle = { x: stage.left + stage.width / 2, y: stage.top + stage.height / 2, isInView: true };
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
		const isClear = (x: number, y: number): boolean => {
			const left = x - width / 2 - SPOT_GAP / 2;
			const top = y - height / 2 - SPOT_GAP / 2;
			const right = x + width / 2 + SPOT_GAP / 2;
			const bottom = y + height / 2 + SPOT_GAP / 2;
			const isOff = (box: { x: number; y: number; width: number; height: number }): boolean => right < box.x || left > box.x + box.width || bottom < box.y || top > box.y + box.height;
			// A connection through the spot would look joined when it isn't
			const crosses = [...scene.runById.values()].some((run) =>
				run.route.some((point, index) => {
					const next = run.route[index + 1];
					return next != null && !isOff({ x: Math.min(point.x, next.x), y: Math.min(point.y, next.y), width: Math.abs(point.x - next.x), height: Math.abs(point.y - next.y) });
				})
			);
			return !crosses && scene.placements.every((item) => isOff(boxOfPlacement(scene, item)));
		};
		const pointAt = (x: number, y: number, isInView: boolean): TPoint & { isInView: boolean } => ({ x: stage.left + x * zoom + cameraX, y: stage.top + y * zoom + cameraY, isInView });
		for (const isInView of [true, false]) {
			for (const row of SPOT_ROWS) {
				const y = world.y + row * (height + SPOT_GAP);
				for (const column of SPOT_COLUMNS) {
					const x = world.x + column * (width + SPOT_GAP);
					const isWhole = Math.abs(y - world.y) + height / 2 <= halfHigh && Math.abs(x - world.x) + width / 2 <= halfWide;
					if ((isWhole || !isInView) && isClear(x, y)) {
						return pointAt(x, y, isInView && isWhole);
					}
				}
			}
		}
		return { ...middle, isInView: false };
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
