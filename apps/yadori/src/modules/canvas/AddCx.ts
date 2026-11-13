import { createState } from 'feature-state';
import type { TCore } from '@/environment/core';
import type { TCatalogEntry } from '@/modules/catalog/catalog-search';
import { freeKey } from '@/modules/parts/parts-model';
import { addFromCatalogCommands, catalogPartKey, listedPartOf, originOf, pinnedDefinition, type TOwnPartStart } from '@/modules/project';
import type { TPartDrag } from '@/modules/shell';
import { flowPlaceOf, noteRecent, portToTake } from './add-parts';
import { screenToWorld, type TBox, type TPoint } from './camera';
import type { CanvasCx } from './CanvasCx';
import { newId } from './edits';
import { partShape, placementPoint, shapeScale } from './geometry';
import { measureText } from './LabelsLayer';
import type { TRoll } from './rolls';
import { findSpot, type TPlacedThing } from './placement';
import { simplifyRoute } from './routes';
import { anchorOf, boxOfNote, boxOfPlacement, portOf, routeBetweenPorts, type TScene } from './scene';

/** What opened the add panel, which says where a part chosen from it goes */
export type TAddOrigin =
	/** Beside the rail. The part lands on the canvas at once, or wherever it's dragged to. */
	| { kind: 'rail' }
	/** Over the parts list, which has no canvas to place on. The part joins the list. */
	| { kind: 'list'; client: TPoint }
	/** A right click on the canvas. The part lands where the click was. */
	| { kind: 'here'; client: TPoint }
	/** A connection let go of on empty canvas. The part lands there, connected. */
	| { kind: 'wire'; client: TPoint; from: TCore.PortRef; roll: TRoll | null };

const GRID = 10;
/** Room kept between parts, on screen: across for its rings and a line, between rows for a name as well */
const GAP_X_PIXELS = 64;
const GAP_Y_PIXELS = 84;
const LEAST_GAP = 40;
/** What's kept clear on screen: from the edge and what floats at the foot, and for a name above and below a part */
const VIEW_MARGIN = 12;
const NAME_MARGIN = 22;
const FOOT_FLOAT = 40;
const RULER = 18;
/** What the panel covers beside the rail */
const PANEL_REACH = 356;

function snapped(value: number): number {
	return Math.round(value / GRID) * GRID;
}

/**
 * One way to add: a panel that searches and shows real drawings. A part picked from it is on the canvas at once, where a careful
 * person would put it, and selected, so what's there is plainly there. Dragging a tile out chooses the spot first, with the part at true size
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
	/** What was placed last, for the next part to go beside */
	private lastPlaced: string | null = null;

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
		this.landInView(drag, isGoingOn);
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

	private landInView(drag: TPartDrag, isGoingOn: boolean): void {
		const stage = this.cx.dom.stage?.getBoundingClientRect();
		const scene = this.cx.scene;
		if (stage == null || scene == null) {
			return;
		}
		const pack = drag.payload.type === 'catalog-part' ? drag.payload.pack : null;
		const spot = this.freeSpot(scene, drag.definition, pack?.manifest.id ?? null, stage, isGoingOn);
		const camera = this.cx.$camera.value;
		this.cx.placeFromDrag({ ...drag, x: stage.left + spot.x * camera.zoom + camera.x, y: stage.top + spot.y * camera.zoom + camera.y }, false);
		const placed = this.cx.$selection.value.find((ref) => ref.kind === 'placement');
		this.lastPlaced = placed?.id ?? this.lastPlaced;
		// With no room left in view it lands beside the rest, and the view takes them all in
		if (!spot.isInView) {
			this.cx.zoomToFit(true);
		}
	}

	/** Where a careful person would put it, beside what's selected or was placed last, along the way the system runs */
	private freeSpot(scene: TScene, definition: TCore.PartDefinition, packId: string | null, stage: DOMRect, isGoingOn: boolean): TPoint & { isInView: boolean } {
		const { cx } = this;
		const { x: cameraX, y: cameraY, zoom } = cx.$camera.value;
		const packs = cx.project.$catalog.value;
		const rulers = cx.$isRulersShown.value ? RULER : 0;
		const left = rulers + VIEW_MARGIN;
		const right = stage.width - VIEW_MARGIN;
		const top = rulers + VIEW_MARGIN + NAME_MARGIN;
		const bottom = stage.height - FOOT_FLOAT - VIEW_MARGIN - NAME_MARGIN;
		const worldView = (fromLeft: number): TBox => ({ x: (fromLeft - cameraX) / zoom, y: (top - cameraY) / zoom, width: Math.max(0, right - fromLeft) / zoom, height: Math.max(0, bottom - top) / zoom });
		const shape = partShape(definition);
		const scale = shapeScale(shape, scene.zoom);
		const flowOf = (item: TScene['placements'][number]): TPlacedThing['flow'] => flowPlaceOf(packs, scene.project.parts[item.placement.partId]?.origin?.packId ?? null, item.definition.category);
		// What's there takes the room its name stands in as well
		const thingOf = (item: TScene['placements'][number]): TPlacedThing => {
			const box = boxOfPlacement(scene, item);
			const width = Math.max(box.width, measureText(item.placement.label ?? item.definition.name, 'name') / zoom);
			return { box: { ...box, x: box.x + box.width / 2 - width / 2, width }, flow: flowOf(item) };
		};
		const anchor = this.anchorItem(scene);

		return findSpot({
			width: shape.width * scale,
			height: shape.height * scale,
			nameWidth: measureText(definition.name, 'name') / zoom,
			flow: flowPlaceOf(packs, packId, definition.category),
			parts: scene.placements.map(thingOf),
			lines: [...scene.runById.values()].flatMap((run) =>
				run.route.flatMap((point, index): TBox[] => {
					const next = run.route[index + 1];
					return next != null ? [{ x: Math.min(point.x, next.x), y: Math.min(point.y, next.y), width: Math.abs(point.x - next.x), height: Math.abs(point.y - next.y) }] : [];
				})
			).concat(scene.notes.map(({ note }) => boxOfNote(scene, note))),
			anchor: anchor != null ? thingOf(anchor) : null,
			// Going on, the panel is still there. On its own it closes as the part lands.
			views: isGoingOn ? [worldView(PANEL_REACH), worldView(left)] : [worldView(left)],
			gapX: Math.max(LEAST_GAP, GAP_X_PIXELS / zoom),
			gapY: Math.max(LEAST_GAP, GAP_Y_PIXELS / zoom)
		});
	}

	/** What the next part goes beside: what's selected, or where a selected connection ends, or what was placed last */
	private anchorItem(scene: TScene): TScene['placements'][number] | null {
		const selection = this.cx.$selection.value;
		const part = selection.filter((ref) => ref.kind === 'placement').at(-1);
		const run = selection.filter((ref) => ref.kind === 'run').at(-1);
		const end = run != null ? scene.runById.get(run.id)?.run.conductors[0]?.b.placementId : null;
		return scene.placementById.get(part?.id ?? end ?? this.lastPlaced ?? '') ?? null;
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
		this.lastPlaced = placementId;
		cx.$landed.set(placementId);
		cx.$settledRun.set(runId);
		cx.$wireDrop.set({ runId, point: b });
		cx.select([{ kind: 'run', id: runId }]);
	}
}
