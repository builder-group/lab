import { createState } from 'feature-state';
import type { TCore } from '@/environment/core';
import { host, type TMenuCommandId } from '@/environment/host';
import { listedPartOf, originOf, pinnedDefinition, portKindsOf, type ProjectCx, type TCommandCall } from '@/modules/project';
import { isTextField, unfoldOf, unfoldOnOpening, UNFOLD, type ShellCx, type TPartDrag, type TPartDropTarget } from '@/modules/shell';
import { DRAWN_WITH, noteRecent } from './add-parts';
import { AddCx } from './AddCx';
import { ArtCache, artKey, findArtSource, VECTOR_MIN_PIXELS } from './art';
import { boxesTouch, clampZoom, fitted, screenToWorld, unionBox, zoomedAt, type TBox, type TCamera, type TPoint } from './camera';
import {
	alignCommands,
	arrangeUnits,
	clipOf,
	deleteCommands,
	distributeCommands,
	findSplice,
	frameSelectionCommands,
	groupCommands,
	moveCommands,
	moveSetIsEmpty,
	moveSetOf,
	moveToCommands,
	newId,
	pasteCommands,
	rerouteCommands,
	rotateCommands,
	spliceCommands,
	ungroupCommands,
	type TAlignEdge,
	type TClip,
	type TSplice
} from './edits';
import { partShape, shapeScale } from './geometry';
import { plainLanes } from './lanes';
import { createPointerRouter, type TGesture, type TPointerInfo } from './gestures';
import { rollsOf, type TRoll } from './rolls';
import { fitRoute, routeBox, routePath, simplifyRoute } from './routes';
import { BoardLayouts } from './board-layout';
import { anchorOf, boxOfItem, boxOfPlacement, buildScene, frameAt, groupMembers, groupOfItem, hitPort, layOutRuns, routeBetweenPorts, topGroup, type THit, type TItemRef, type TScene, runFactsOf } from './scene';
import { SceneDom } from './scene-dom';
import type { TGapMark, TGuide } from './snap';

export type TTool = 'select' | 'hand' | 'frame' | 'note';

export type TGestureKind = 'pan' | 'marquee' | 'move' | 'connect' | 'reshape' | 'frame-draw' | 'frame-resize';

/** What the connection being drawn looks like right now */
export interface TConnectPreview {
	from: TCore.PortRef;
	route: TPoint[];
	target: TCore.PortRef | null;
	/** `placementId:portId` of every port that can connect */
	lit: Set<string>;
	roll: TRoll | null;
	/** Drawn length in millimetres */
	drawn: number;
	cursor: TPoint;
	/** The port under the pointer, when it's one this connection can't take */
	refused: TCore.PortRef | null;
	/** A port on that same part that can take it, lit up as the one to use */
	offered: TCore.PortRef | null;
}

/** Why a connection can't be made here, said where the pointer is. `route` is the line being let go of, which fades out. */
export interface TRefusal {
	x: number;
	y: number;
	text: string;
	route: TPoint[] | null;
	color: string | null;
}

export interface TDropGhost {
	definition: TCore.PartDefinition;
	x: number;
	y: number;
	splice: TSplice | null;
}

export interface TNotice {
	id: number;
	title: string;
	body: string;
	canUndo: boolean;
}

export type TEditing = { kind: 'frame'; id: string } | { kind: 'note'; id: string } | { kind: 'new-note'; x: number; y: number };

const GRID = 10;

/** The canvas a selected thing sits on */
function canvasIdOf(project: TCore.Project, ref: TItemRef): string | null {
	switch (ref.kind) {
		case 'placement':
			return project.placements[ref.id]?.canvasId ?? null;
		case 'frame':
			return project.frames[ref.id]?.canvasId ?? null;
		case 'run':
			return project.runs[ref.id]?.canvasId ?? null;
		case 'note':
			return project.notes[ref.id]?.canvasId ?? null;
		case 'joint': {
			const joint = project.joints[ref.id];
			return joint != null ? (project.placements[joint.a.placementId]?.canvasId ?? null) : null;
		}
	}
}

/** With more than this to redraw, the drawing moves as one composited layer */
const HEAVY_ITEMS = 240;

/**
 * Owns everything about editing a canvas that isn't the document: camera, tool, selection and the gesture in progress.
 * None of it enters Undo. Panels use `$selection`, `select`, `focusItems` and `focusFinding`.
 */
/** The native menu says what's possible now. Coalesced, as one edit can change several of these at once. */
function publishMenuState(cx: CanvasCx): () => void {
	const bridge = host.window;
	if (bridge == null) {
		return () => undefined;
	}
	const { project, shell } = cx;
	let frame: number | null = null;
	const publish = (): void => {
		frame = null;
		const selection = cx.$selection.value;
		const placements = project.$document.value.placements;
		const parts = selection.flatMap((ref) => (ref.kind === 'placement' ? [placements[ref.id]] : []));
		bridge.setMenuState({
			undoLabel: project.$undoLabel.value,
			redoLabel: project.$redoLabel.value,
			canUndo: project.$canUndo.value,
			canRedo: project.$canRedo.value,
			canRevert: project.$filePath.value != null && project.$isDirty.value,
			isOnCanvas: shell.$view.value?.type === 'canvas',
			isTyping: isTextField(window.document.activeElement),
			hasSelection: selection.length > 0,
			canGroup: selection.length > 1,
			canDistribute: selection.length > 2,
			canUngroup: parts.some((placement) => placement?.groupId != null),
			hasPart: parts.length > 0,
			isSimulating: shell.$isSimulating.value,
			arePanelsHidden: shell.$arePanelsHidden.value
		});
	};
	const schedule = (): void => {
		frame ??= requestAnimationFrame(publish);
	};
	publish();
	window.addEventListener('focusin', schedule);
	window.addEventListener('focusout', schedule);
	const stops = [() => { window.removeEventListener('focusin', schedule); window.removeEventListener('focusout', schedule); }, project.$document.listen(schedule), project.$canUndo.listen(schedule), project.$canRedo.listen(schedule), project.$isDirty.listen(schedule), project.$filePath.listen(schedule), cx.$selection.listen(schedule), shell.$view.listen(schedule), shell.$isSimulating.listen(schedule), shell.$arePanelsHidden.listen(schedule)];
	return () => {
		if (frame != null) {
			cancelAnimationFrame(frame);
		}
		for (const stop of stops) {
			stop();
		}
	};
}

/** How far to move something to keep it on screen. Larger than the screen, its start stays in view. */
function keepWithin(start: number, size: number, screen: number, margin: number): number {
	if (start + size > screen - margin) {
		return Math.max(screen - margin - (start + size), margin - start);
	}
	return start < margin && start + size < screen - margin ? margin - start : 0;
}

const RULERS_KEY = 'yadori.rulers';

/** A person's own choice stands. Left to itself they're on: they say what size things are, and what the tool measures in. */
function readRulersShown(): boolean {
	try {
		return window.localStorage.getItem(RULERS_KEY) !== '0';
	} catch {
		return true;
	}
}

export class CanvasCx {
	readonly $camera = createState<TCamera>({ x: 80, y: 80, zoom: 0.5 });
	/** Only changes when the zoom does, so what stays one size on screen renders no more than it must */
	readonly $zoom = createState(0.5);
	readonly $viewport = createState<{ width: number; height: number }>({ width: 0, height: 0 });
	readonly $tool = createState<TTool>('select');
	/** The roll in hand, by its material. Undefined when nothing is picked up, null for the undecided roll. */
	readonly $heldMaterial = createState<string | null | undefined>(undefined);
	readonly $selection = createState<TItemRef[]>([]);
	readonly $hover = createState<THit | null>(null);
	readonly $scene = createState<TScene | null>(null);
	readonly $rolls = createState<TRoll[]>([]);
	readonly $gesture = createState<TGestureKind | null>(null);
	readonly $guides = createState<{ guides: TGuide[]; gaps: TGapMark[] }>({ guides: [], gaps: [] });
	readonly $marquee = createState<TBox | null>(null);
	readonly $frameDraft = createState<TBox | null>(null);
	readonly $frameTarget = createState<string | null>(null);
	readonly $connect = createState<TConnectPreview | null>(null);
	readonly $dropGhost = createState<TDropGhost | null>(null);
	readonly $splice = createState<TSplice | null>(null);
	/** A route being reshaped, drawn in place of the selected one */
	readonly $routeDraft = createState<{ runId: string; route: TPoint[] } | null>(null);
	readonly $notice = createState<TNotice | null>(null);
	readonly $refusal = createState<TRefusal | null>(null);
	readonly $editing = createState<TEditing | null>(null);
	/** Where the pointer is on the stage, while a roll is in hand */
	readonly $pointer = createState<TPoint | null>(null);
	/** One hint at a time, only during a gesture */
	readonly $hint = createState<string | null>(null);
	/** A material whose fresh roll is landing in the sidebar */
	readonly $landingRoll = createState<string | null>(null);
	/** A joint about to form, where two ports touch */
	readonly $jointSnap = createState<TPoint | null>(null);
	readonly $isSoundOn = createState(false);
	readonly $isHelpOpen = createState(false);
	readonly $isRulersShown = createState(readRulersShown());
	readonly $isSpaceHeld = createState(false);
	/** How far the selection has moved in the drag in progress, so its outline follows */
	readonly $moveOffset = createState<{ dx: number; dy: number } | null>(null);
	/** A frame being resized, drawn in place of the selected one */
	readonly $frameResize = createState<{ id: string; box: TBox } | null>(null);
	/** Counts each time the camera comes to rest, for what's only worked out then */
	readonly $rested = createState(0);
	readonly boardLayouts = new BoardLayouts();
	/** The connection just drawn, which settles once */
	readonly $settledRun = createState<string | null>(null);
	/** Where the connection just drawn was let go of, as its material chip stands there */
	readonly $wireDrop = createState<{ runId: string; point: TPoint } | null>(null);
	/** Someone asked to choose a material for what's selected, by key */
	readonly $isMaterialAsked = createState(false);

	readonly dom = new SceneDom();
	readonly art = new ArtCache();
	readonly add = new AddCx(this);

	gesture: TGesture | null = null;
	lastPointer: TPointerInfo | null = null;
	private lastRollId: string | null | undefined = undefined;
	private cameras = new Map<string, TCamera>();
	private canvasId: string | null = null;
	private runFactsKey = '';
	private settleTimer: number | null = null;
	private cameraFrame: number | null = null;
	private clip: TClip | null = null;
	private pasteCount = 0;
	private nudgeTimer: number | null = null;
	private edgePanFrame: number | null = null;
	private noticeTimer: number | null = null;
	private refusalTimer: number | null = null;

	readonly router = createPointerRouter(this);

	constructor(
		readonly project: ProjectCx,
		readonly shell: ShellCx
	) {}

	mount(): () => void {
		this.rebuild();
		const stops = [
			this.project.$document.listen(() => {
				this.rebuild();
				this.followUnfolding();
			}),
			this.project.$openings.listen(() => {
				this.shell.restartUnfolding(unfoldOnOpening(this.project.$document.value));
				this.frameOpened();
			}),
			this.project.$catalog.listen(() => {
				this.rebuild();
			}),
			this.project.$analysis.listen(({ value }) => {
				this.followUnfolding();
				// A connection's colour can rest on the analysis
				if (JSON.stringify([...runFactsOf(value)]) !== this.runFactsKey) {
					this.rebuild();
				} else {
					this.updateRolls();
				}
			}),
			this.shell.$view.listen(() => {
				this.rebuild();
			}),
			this.art.onChange((art) => {
				const world = this.dom.world;
				if (world != null) {
					for (const image of world.querySelectorAll(`image[data-art="${CSS.escape(art.key)}"]`)) {
						image.setAttribute('href', art.url);
					}
				}
			}),
			this.shell.$isSimulating.listen(({ value }) => {
				if (value) {
					this.putRollDown();
				}
			}),
			this.shell.drag.setTarget(this.dropTarget),
			host.onMenuCommand((id) => {
				this.runMenuCommand(id);
			}),
			publishMenuState(this)
		];
		const schemeObserver = new MutationObserver(() => {
			if (this.art.followScheme()) {
				this.art.update(this.$zoom.value, this.visibleArtKeys());
				this.$liveSymbols.set([...this.liveArts]);
			}
		});
		schemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
		return () => {
			schemeObserver.disconnect();
			for (const stop of stops) {
				stop();
			}
		};
	}

	/** Native menu items that act on the canvas. Those for files and Undo belong to the project. */
	private runMenuCommand(id: TMenuCommandId): void {
		const actions: Partial<Record<TMenuCommandId, () => void>> = {
			'edit.select-all': () => {
				const active = document.activeElement;
				if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
					active.select();
				} else {
					this.selectAll();
				}
			},
			'edit.duplicate': () => {
				this.duplicateSelection();
			},
			'arrange.group': () => {
				this.groupSelection();
			},
			'arrange.ungroup': () => {
				this.ungroupSelection();
			},
			'arrange.frame-selection': () => {
				this.frameSelection();
			},
			'arrange.forward': () => {
				this.reorderSelection('forward');
			},
			'arrange.backward': () => {
				this.reorderSelection('backward');
			},
			'arrange.front': () => {
				this.reorderSelection('front');
			},
			'arrange.back': () => {
				this.reorderSelection('back');
			},
			'arrange.rotate': () => {
				this.rotateSelection(1);
			},
			'arrange.align-left': () => {
				this.alignSelection('left');
			},
			'arrange.align-center-x': () => {
				this.alignSelection('center-x');
			},
			'arrange.align-right': () => {
				this.alignSelection('right');
			},
			'arrange.align-top': () => {
				this.alignSelection('top');
			},
			'arrange.align-center-y': () => {
				this.alignSelection('center-y');
			},
			'arrange.align-bottom': () => {
				this.alignSelection('bottom');
			},
			'arrange.distribute-x': () => {
				this.distributeSelection('x');
			},
			'arrange.distribute-y': () => {
				this.distributeSelection('y');
			},
			'view.rulers': () => {
				this.toggleRulers();
			},
			'view.parts-list': () => {
				this.shell.showPartsList();
			},
			'view.zoom-in': () => {
				this.zoomBy(1.5);
			},
			'view.zoom-out': () => {
				this.zoomBy(1 / 1.5);
			},
			'view.zoom-100': () => {
				this.zoomTo100();
			},
			'view.zoom-fit': () => {
				this.zoomToFit();
			},
			'view.zoom-selection': () => {
				this.zoomToSelection();
			},
			'view.hide-panels': () => {
				this.shell.togglePanels();
			},
			'view.checks': () => {
				this.shell.toggleRight({ kind: 'checks', instanceKey: null });
			},
			'view.simulate': () => {
				this.shell.toggleSimulate();
			},
			'help.shortcuts': () => {
				this.$isHelpOpen.set(!this.$isHelpOpen.value);
			},
			'help.guide': () => {
				this.shell.openRight({ kind: 'guide', articleId: null });
			}
		};
		actions[id]?.();
	}

	// MARK: - Scene

	get scene(): TScene | null {
		return this.$scene.value;
	}

	private rebuild(): void {
		const view = this.shell.$view.value;
		const canvasId = view?.type === 'canvas' ? view.canvasId : null;
		if (canvasId !== this.canvasId) {
			this.switchCanvas(canvasId);
		}
		if (canvasId == null) {
			this.$scene.set(null);
			return;
		}
		const project = this.project.$document.value;
		const runFacts = runFactsOf(this.project.$analysis.value);
		this.runFactsKey = JSON.stringify([...runFacts]);
		const scene = buildScene(project, canvasId, portKindsOf(this.project.$catalog.value), this.$zoom.value, runFacts);
		// Drawings first, so a part's first paint already has one
		this.ensureArt(scene);
		this.$scene.set(scene);
		this.updateHeaviness();
		this.art.update(this.$zoom.value, this.visibleArtKeys());
		this.updateRolls();
		this.pruneSelection(scene);
	}

	/** A project being started unfolds as it reaches each thing */
	private followUnfolding(): void {
		this.shell.unfoldTo(unfoldOf(this.project.$document.value, this.project.$analysis.value));
	}

	private switchCanvas(canvasId: string | null): void {
		if (this.canvasId != null) {
			this.cameras.set(this.canvasId, this.$camera.value);
		}
		this.canvasId = canvasId;
		this.select([]);
		if (canvasId == null) {
			return;
		}
		const camera = this.cameras.get(canvasId);
		if (camera != null) {
			this.setCamera(camera);
		} else {
			this.hasPendingFit = true;
		}
	}

	/** A canvas seen for the first time frames what's on it */
	private hasPendingFit = false;

	takePendingFit(): boolean {
		const isPending = this.hasPendingFit;
		this.hasPendingFit = false;
		return isPending;
	}

	/** Everything in a project just opened is seen for the first time, whatever canvas had that ID before. The panels that come with it take their room by the next frame. */
	private frameOpened(): void {
		this.cameras.clear();
		if (this.$viewport.value.width === 0) {
			this.hasPendingFit = true;
			return;
		}
		this.boardLayouts.forget();
		this.zoomToFit(false);
		const framed = this.$camera.value;
		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				if (this.$camera.value === framed) {
					this.zoomToFit(false);
				}
			});
		});
	}

	private ensureArt(scene: TScene): void {
		const packs = this.project.$catalog.value;
		for (const item of scene.placements) {
			const part = scene.project.parts[item.placement.partId];
			const key = part != null ? artKey(part) : null;
			if (part != null && key != null && this.art.get(key) == null) {
				const source = findArtSource(part, packs);
				if (source != null) {
					this.art.ensure(key, source);
				}
			}
		}
	}

	private visibleArtKeys(): Set<string> {
		const keys = new Set<string>();
		const scene = this.scene;
		if (scene == null) {
			return keys;
		}
		const view = this.visibleWorldBox();
		for (const item of scene.placements) {
			if (boxesTouch(boxOfPlacement(scene, item), view)) {
				const part = scene.project.parts[item.placement.partId];
				const key = part != null ? artKey(part) : null;
				if (key != null) {
					keys.add(key);
				}
			}
		}
		return keys;
	}

	private updateRolls(): void {
		this.$rolls.set(rollsOf(this.project.$document.value, this.project.$analysis.value, portKindsOf(this.project.$catalog.value)));
	}

	private pruneSelection(scene: TScene): void {
		const selection = this.$selection.value;
		const kept = selection.filter((ref) => boxOfItem(scene, ref) != null);
		if (kept.length !== selection.length) {
			this.select(kept);
		}
	}

	// MARK: - Camera

	setCamera(camera: TCamera): void {
		this.$camera.set(camera);
		this.drawAt(this.dom.applyCamera(camera));
		this.scheduleSettle();
		if (this.gesture != null && this.lastPointer != null) {
			this.gesture.move(this.withWorld(this.lastPointer));
		} else if (this.$hover.value != null) {
			this.$hover.set(null);
		}
	}

	/** Everything that follows the zoom the drawing is drawn at, which lags the camera while a heavy view moves */
	private drawAt(zoom: number): void {
		if (zoom !== this.$zoom.value) {
			// The scene first, as what renders on the new zoom reads it
			this.onZoomChanged(zoom);
			this.$zoom.set(zoom);
		}
	}

	withWorld(pointer: TPointerInfo): TPointerInfo {
		return { ...pointer, world: screenToWorld(this.$camera.value, pointer.screen) };
	}

	private onZoomChanged(zoom: number): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		scene.zoom = zoom;
		for (const item of scene.placements) {
			if (!item.shape.isTrueScale) {
				this.dom.setPlacement(item.id, item.placement, scene);
			}
		}
		for (const run of scene.runs) {
			const conductor = run.run.conductors[0];
			if (run.touchesDashed && conductor != null) {
				const a = anchorOf(scene, conductor.a);
				const b = anchorOf(scene, conductor.b);
				if (a != null && b != null) {
					run.route = run.run.route.length >= 2 ? fitRoute(run.run.route, a, b) : routeBetweenPorts(scene, conductor.a, a, conductor.b, b);
					Object.assign(run, plainLanes(run.route));
					// Out of their lanes for now, so the next rest lays them out again, even at the zoom it was before
					scene.lanesZoom = -1;
					run.box = routeBox(run.route);
					this.dom.setRoutePath(run.id, routePath(run.route));
				}
			}
		}
	}

	private scheduleSettle(): void {
		if (this.settleTimer != null) {
			window.clearTimeout(this.settleTimer);
		}
		this.settleTimer = window.setTimeout(() => {
			this.settleTimer = null;
			this.settle();
		}, 140);
	}

	/** Once the camera rests: rasters for this zoom, and the live drawing for parts large on screen */
	private settle(): void {
		this.updateHeaviness();
		this.drawAt(this.dom.applyCamera(this.$camera.value, true));
		this.art.update(this.$zoom.value, this.visibleArtKeys());
		this.updateLiveDrawings();
		this.layOutRunsForZoom();
		this.$rested.set(this.$rested.value + 1);
		this.refreshHover();
	}

	/** A camera that jumps with nothing to follow lays out its lines before they're painted, so they don't settle where anyone can see */
	private settleLanesNow(): void {
		this.drawAt(this.dom.applyCamera(this.$camera.value, true));
		this.layOutRunsForZoom();
	}

	/** Lanes keep their spacing on screen, so they're worked out again once the zoom has settled */
	private layOutRunsForZoom(): void {
		const scene = this.scene;
		if (scene == null || scene.zoom === scene.lanesZoom) {
			return;
		}
		const before = new Map(scene.runs.map((run) => [run.id, run.drawn]));
		layOutRuns(scene);
		for (const run of scene.runs) {
			if (before.get(run.id) !== run.drawn) {
				this.dom.setRoutePath(run.id, routePath(run.drawn));
			}
		}
	}

	/** What's under a pointer that hasn't moved can change with the camera, so a tip never stays on something that's left */
	private refreshHover(): void {
		if (this.gesture == null) {
			this.router.refreshHover();
		}
	}

	/** How much there is decides how the drawing moves */
	private updateHeaviness(): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		const view = this.visibleWorldBox();
		let visible = 0;
		for (const item of scene.placements) {
			if (boxesTouch(boxOfPlacement(scene, item), view)) {
				visible += 1;
			}
		}
		for (const run of scene.runs) {
			if (boxesTouch(run.box, view)) {
				visible += 1;
			}
		}
		this.dom.setHeaviness(visible > HEAVY_ITEMS, scene.placements.length + scene.runs.length > HEAVY_ITEMS);
	}

	updateLiveDrawings(): void {
		const scene = this.scene;
		const world = this.dom.world;
		if (scene == null || world == null) {
			return;
		}
		const view = this.visibleWorldBox();
		for (const item of scene.placements) {
			const part = scene.project.parts[item.placement.partId];
			const key = part != null ? artKey(part) : null;
			const art = key != null ? this.art.get(key) : null;
			if (art == null) {
				continue;
			}
			const box = boxOfPlacement(scene, item);
			const isLarge = item.shape.isTrueScale && item.shape.width * scene.zoom >= VECTOR_MIN_PIXELS;
			const shouldBeLive = isLarge && boxesTouch(box, view);
			if (!shouldBeLive && !this.livePlacements.has(item.id)) {
				continue;
			}
			const holder = this.dom.placementElement(item.id)?.querySelector<SVGGElement>('[data-live]');
			if (holder == null) {
				continue;
			}
			const isLive = holder.childElementCount > 0;
			if (shouldBeLive) {
				this.livePlacements.add(item.id);
			} else {
				this.livePlacements.delete(item.id);
			}
			if (shouldBeLive && !isLive) {
				const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
				use.setAttribute('href', `#${art.symbolId}`);
				use.setAttribute('width', String(item.shape.width));
				use.setAttribute('height', String(item.shape.height));
				holder.append(use);
				this.liveArts.add(art.key);
			} else if (!shouldBeLive && isLive) {
				holder.replaceChildren();
			}
		}
		if (this.liveArts.size !== this.$liveSymbols.value.length) {
			this.$liveSymbols.set([...this.liveArts]);
		}
	}

	private readonly liveArts = new Set<string>();
	private readonly livePlacements = new Set<string>();
	/** Drawings with a live symbol in the document */
	readonly $liveSymbols = createState<string[]>([]);

	visibleWorldBox(): TBox {
		const { x, y, zoom } = this.$camera.value;
		const { width, height } = this.$viewport.value;
		return { x: -x / zoom, y: -y / zoom, width: width / zoom, height: height / zoom };
	}

	panBy(dx: number, dy: number): void {
		const { x, y, zoom } = this.$camera.value;
		this.cancelCameraAnimation();
		this.setCamera({ x: x + dx, y: y + dy, zoom });
	}

	/** Keeps the canvas point under `screen` where it is */
	zoomAt(screen: TPoint, factor: number): void {
		const camera = this.$camera.value;
		this.cancelCameraAnimation();
		this.setCamera(zoomedAt(camera, screen, camera.zoom * factor));
	}

	zoomBy(factor: number): void {
		const { width, height } = this.$viewport.value;
		const camera = this.$camera.value;
		this.animateCamera(zoomedAt(camera, { x: width / 2, y: height / 2 }, clampZoom(camera.zoom * factor)));
	}

	zoomTo100(): void {
		const { width, height } = this.$viewport.value;
		this.animateCamera(zoomedAt(this.$camera.value, { x: width / 2, y: height / 2 }, 1));
	}

	/** Leaves room for the rulers and what floats at the foot of the canvas */
	private fitViewport(): TBox {
		const { width, height } = this.$viewport.value;
		const inset = 48;
		const rulers = this.$isRulersShown.value && this.shell.$unfolded.value > UNFOLD.empty ? 18 : 0;
		const foot = 18;
		return { x: inset + rulers, y: inset + rulers, width: Math.max(width - inset * 2 - rulers, 40), height: Math.max(height - inset * 2 - foot, 40) };
	}

	zoomToFit(isAnimated = true): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		const box = this.boxOfEverything(scene);
		if (box == null) {
			this.setCamera({ x: 80, y: 80, zoom: 0.5 });
			return;
		}
		const target = fitted(box, this.fitViewport(), 2);
		if (isAnimated) {
			this.animateCamera(target);
		} else {
			this.setCamera(target);
			this.settleLanesNow();
		}
	}

	zoomToSelection(): void {
		const box = this.selectionBox();
		if (box != null) {
			// One small part fills the view only as far as it's useful: past that, its surroundings are what's lost
			const most = Math.max(box.width, box.height) < 200 ? ZOOM_TO_SMALL : 4;
			this.animateCamera(fitted(box, this.fitViewport(), most));
		}
	}

	private boxOfEverything(scene: TScene): TBox | null {
		const boxes: TBox[] = [
			...scene.placements.map((item) => boxOfPlacement(scene, item)),
			...scene.frames.map(({ frame }) => ({ x: frame.x, y: frame.y, width: frame.width, height: frame.height })),
			...scene.runs.map((run) => run.box)
		];
		return unionBox(boxes);
	}

	animateCamera(target: TCamera): void {
		this.cancelCameraAnimation();
		const start = this.$camera.value;
		const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (isReduced) {
			this.setCamera(target);
			return;
		}
		const startedAt = performance.now();
		const duration = 320;
		const step = (now: number): void => {
			const t = Math.min(1, (now - startedAt) / duration);
			const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
			const zoom = Math.exp(Math.log(start.zoom) + (Math.log(target.zoom) - Math.log(start.zoom)) * eased);
			// Interpolating in zoom's own scale keeps the motion even, with the view's middle travelling straight
			const zoomT = start.zoom === target.zoom ? eased : (1 / zoom - 1 / start.zoom) / (1 / target.zoom - 1 / start.zoom);
			const startWorld = { x: -start.x / start.zoom, y: -start.y / start.zoom };
			const targetWorld = { x: -target.x / target.zoom, y: -target.y / target.zoom };
			const x = startWorld.x + (targetWorld.x - startWorld.x) * zoomT;
			const y = startWorld.y + (targetWorld.y - startWorld.y) * zoomT;
			this.setCamera({ x: -x * zoom, y: -y * zoom, zoom });
			this.cameraFrame = t < 1 ? requestAnimationFrame(step) : null;
		};
		this.cameraFrame = requestAnimationFrame(step);
	}

	private cancelCameraAnimation(): void {
		if (this.cameraFrame != null) {
			cancelAnimationFrame(this.cameraFrame);
			this.cameraFrame = null;
		}
	}

	setViewport(width: number, height: number): void {
		const shrunk = width < this.$viewport.value.width || height < this.$viewport.value.height;
		this.$viewport.set({ width, height });
		this.dom.setViewport(width, height);
		this.drawAt(this.dom.applyCamera(this.$camera.value, true));
		if (shrunk) {
			this.keepSelectionInView();
		}
	}

	/** A column that comes back, or grows, never hides what's selected: the view moves just far enough */
	private keepSelectionInView(): void {
		const box = this.selectionBox(this.$selection.value);
		if (box == null) {
			return;
		}
		const { width, height } = this.$viewport.value;
		const camera = this.$camera.value;
		const margin = 40;
		const dx = keepWithin(box.x * camera.zoom + camera.x, box.width * camera.zoom, width, margin);
		const dy = keepWithin(box.y * camera.zoom + camera.y, box.height * camera.zoom, height, margin);
		if (dx !== 0 || dy !== 0) {
			this.panBy(dx, dy);
		}
	}

	// MARK: - Selection

	select(refs: TItemRef[]): void {
		// Asked for by what's found on them, one thing can come up several times, and it's still one thing selected
		const seen = new Set<string>();
		this.$selection.set(
			refs.filter((ref) => {
				const key = `${ref.kind}:${ref.id}`;
				const isNew = !seen.has(key);
				seen.add(key);
				return isNew;
			})
		);
	}

	isSelected(ref: TItemRef): boolean {
		return this.$selection.value.some((one) => one.kind === ref.kind && one.id === ref.id);
	}

	/** A click on a group's member takes the whole group, and Cmd reaches through to the member */
	expandToGroup(ref: TItemRef, isDeep: boolean): TItemRef[] {
		const scene = this.scene;
		if (scene == null || isDeep) {
			return [ref];
		}
		const top = topGroup(scene.project, groupOfItem(scene, ref));
		return top != null ? groupMembers(scene, top) : [ref];
	}

	selectAll(): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		this.select([
			...scene.placements.map((item): TItemRef => ({ kind: 'placement', id: item.id })),
			...scene.frames.filter(({ frame }) => frame.parentId == null).map(({ id }): TItemRef => ({ kind: 'frame', id })),
			...scene.runs.map((run): TItemRef => ({ kind: 'run', id: run.id })),
			...scene.notes.map(({ id }): TItemRef => ({ kind: 'note', id }))
		]);
	}

	selectionBox(selection: TItemRef[] = this.$selection.value): TBox | null {
		const scene = this.scene;
		if (scene == null) {
			return null;
		}
		return unionBox(selection.flatMap((ref) => boxOfItem(scene, ref) ?? []));
	}

	/**
	 * Pans to things and selects them, closer if they'd be a speck where the view is now. From a check the view stays at the zoom a
	 * person is working at, only going out if it has to, unless the thing would be too small to see.
	 */
	focusItems(refs: TItemRef[], isKeepingZoom = false): void {
		this.showCanvasOf(refs);
		this.select(refs);
		const box = this.selectionBox(refs);
		if (box == null) {
			return;
		}
		const camera = this.$camera.value;
		const { width, height } = this.$viewport.value;
		// All of it comes into the part of the view clear of the rulers and what floats at its foot, further out if it has to
		const clear = this.fitViewport();
		const longest = Math.max(box.width, box.height);
		const fits = longest > 0 ? Math.min(clear.width / Math.max(box.width, 1), clear.height / Math.max(box.height, 1)) : Infinity;
		const canSee = longest * camera.zoom >= SEEN_PIXELS;
		const zoom = Math.min(isKeepingZoom && canSee ? camera.zoom : findingZoom(box, camera.zoom, width, height), fits);
		const left = (box.x * camera.zoom + camera.x);
		const top = (box.y * camera.zoom + camera.y);
		const isInView = left >= clear.x && top >= clear.y && left + box.width * camera.zoom <= clear.x + clear.width && top + box.height * camera.zoom <= clear.y + clear.height;
		if (!isInView || zoom !== camera.zoom) {
			this.animateCamera({ zoom, x: clear.x + clear.width / 2 - (box.x + box.width / 2) * zoom, y: clear.y + clear.height / 2 - (box.y + box.height / 2) * zoom });
		}
	}

	/** Pans to the problem, selects what it concerns and opens it in the right slot */
	focusFinding(finding: Pick<TCore.Finding, 'instanceKey' | 'placementIds' | 'runIds'>): void {
		const refs: TItemRef[] = [
			...finding.placementIds.map((id): TItemRef => ({ kind: 'placement', id })),
			...finding.runIds.map((id): TItemRef => ({ kind: 'run', id }))
		];
		this.focusItems(refs, true);
		this.shell.openRight({ kind: 'checks', instanceKey: finding.instanceKey });
	}

	/** From a mark on one thing: that thing, and the check open in the list, even when the check gathers many things */
	focusFindingOn(finding: Pick<TCore.Finding, 'instanceKey'>, ref: TItemRef): void {
		this.focusItems([ref], true);
		this.shell.openRight({ kind: 'checks', instanceKey: finding.instanceKey });
	}

	/** Brings things close enough to tell apart */
	zoomToItems(refs: TItemRef[]): void {
		const box = this.selectionBox(refs);
		if (box != null) {
			const target = fitted(box, this.fitViewport(), 4);
			const { zoom } = this.$camera.value;
			this.animateCamera(target.zoom > zoom * 1.5 ? target : zoomedAt(target, { x: this.$viewport.value.width / 2, y: this.$viewport.value.height / 2 }, zoom * 1.5));
		}
	}

	private showCanvasOf(refs: TItemRef[]): void {
		const project = this.project.$document.value;
		const canvasId = refs.map((ref) => canvasIdOf(project, ref)).find((id) => id != null);
		if (canvasId != null && canvasId !== this.canvasId) {
			this.shell.showCanvas(canvasId);
		}
	}

	// MARK: - Tools and rolls

	setTool(tool: TTool): void {
		this.putRollDown();
		this.$tool.set(tool);
	}

	/** Asking for a roll means drawing, so a simulation in progress ends. Simulate never has a roll in hand. */
	pickUpRoll(materialId: string | null): void {
		if (this.shell.$isSimulating.value) {
			this.shell.toggleSimulate();
		}
		this.$tool.set('select');
		this.$heldMaterial.set(materialId);
		this.lastRollId = materialId;
		this.$hint.set('Press on a port and drag. Esc puts the roll down.');
	}

	/** A key, unlike a press on a roll, isn't reason enough to leave a simulation */
	pickUpLastRoll(): void {
		if (this.shell.$isSimulating.value) {
			return;
		}
		// Drawing with nothing in hand is already undecided, so there's only something to hold once there's a material
		const roll = this.$rolls.value.find((one) => one.materialId === this.lastRollId) ?? this.$rolls.value.find((one) => one.materialId != null);
		if (roll != null) {
			this.pickUpRoll(roll.materialId);
		} else {
			this.add.openOn(DRAWN_WITH);
		}
	}

	/** A connection between two ports, without the pointer, as Cmd+K draws it */
	connectPorts(a: TCore.PortRef, b: TCore.PortRef): void {
		const scene = this.scene;
		const from = scene != null ? anchorOf(scene, a) : null;
		const to = scene != null ? anchorOf(scene, b) : null;
		if (scene == null || from == null || to == null) {
			return;
		}
		const id = newId('run');
		const [isConnected] = this.project.run('run.add', { id, canvasId: scene.canvasId, materialId: this.heldRoll()?.materialId ?? null, route: simplifyRoute(routeBetweenPorts(scene, a, from, b, to)), conductors: [{ a, b }] });
		if (isConnected) {
			this.$settledRun.set(id);
			this.$wireDrop.set({ runId: id, point: to });
			this.select([{ kind: 'run', id }]);
		}
	}

	addToList(client: TPoint): void {
		this.add.open({ kind: 'list', client });
	}

	/** `M`: the chooser for the connections selected, in the right column */
	askForMaterial(): void {
		if (this.$selection.value.some((ref) => ref.kind === 'run')) {
			if (this.shell.$rightPanel.value?.kind !== 'selection') {
				this.shell.closeRight();
			}
			this.$isMaterialAsked.set(true);
		}
	}

	putRollDown(): void {
		if (this.$heldMaterial.value !== undefined) {
			this.$heldMaterial.set(undefined);
			this.$pointer.set(null);
			this.$hint.set(null);
		}
	}

	heldRoll(): TRoll | null {
		const held = this.$heldMaterial.value;
		return held === undefined ? null : (this.$rolls.value.find((roll) => roll.materialId === held) ?? null);
	}

	showNotice(notice: Omit<TNotice, 'id'>): void {
		if (this.noticeTimer != null) {
			window.clearTimeout(this.noticeTimer);
		}
		this.$notice.set({ ...notice, id: Date.now() });
		this.noticeTimer = window.setTimeout(() => {
			this.$notice.set(null);
		}, 8000);
	}

	/** A reason while the pointer is on what's refused. It goes as soon as the pointer moves off. */
	showRefusal(refusal: TRefusal | null): void {
		if (this.refusalTimer == null) {
			this.$refusal.set(refusal);
		}
	}

	/** The pointer left the canvas, so a reason tied to it goes, and one being held stays */
	clearLiveRefusal(): void {
		this.showRefusal(null);
	}

	/** A reason that stays a moment after letting go, so a refused connection never just vanishes */
	holdRefusal(refusal: TRefusal): void {
		this.clearRefusal();
		this.$refusal.set(refusal);
		this.refusalTimer = window.setTimeout(() => {
			this.refusalTimer = null;
			this.$refusal.set(null);
		}, 3000);
	}

	clearRefusal(): void {
		if (this.refusalTimer != null) {
			window.clearTimeout(this.refusalTimer);
			this.refusalTimer = null;
		}
		if (this.$refusal.value != null) {
			this.$refusal.set(null);
		}
	}

	/** Whether a press at this page position lands on a port, which comes before whatever floats over it */
	isPortAt(clientX: number, clientY: number): boolean {
		const scene = this.scene;
		const box = this.dom.stage?.getBoundingClientRect();
		if (scene == null || box == null || this.$tool.value !== 'select') {
			return false;
		}
		return hitPort(scene, screenToWorld(this.$camera.value, { x: clientX - box.left, y: clientY - box.top })) != null;
	}

	playTick(): void {
		if (this.$isSoundOn.value) {
			playSoftTick();
		}
	}

	// MARK: - Edits

	private flushNudge(): void {
		if (this.nudgeTimer != null) {
			window.clearTimeout(this.nudgeTimer);
			this.nudgeTimer = null;
			this.project.commitGesture();
		}
	}

	undo(): void {
		this.flushNudge();
		this.project.undo();
	}

	redo(): void {
		this.flushNudge();
		this.project.redo();
	}

	deleteSelection(): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		this.flushNudge();
		const selection = this.$selection.value;
		const commands = deleteCommands(scene, selection);
		if (commands.length > 0) {
			const parts = selection.filter((ref) => ref.kind === 'placement');
			const lost = scene.runs.filter((run) => !selection.some((ref) => ref.kind === 'run' && ref.id === run.id) && run.run.conductors.some((one) => parts.some((part) => part.id === one.a.placementId || part.id === one.b.placementId)));
			this.project.runAll(commands);
			this.select([]);
			// Connections go with a part. That's a lot for one key to take, so it says so.
			if (lost.length > 0) {
				const [first] = parts;
				const name = parts.length === 1 && first != null ? (scene.placementById.get(first.id)?.definition.name ?? 'A part') : `${String(parts.length)} parts`;
				this.showNotice({ title: `Removed ${name}`, body: lost.length === 1 ? 'And the connection on it.' : `And the ${String(lost.length)} connections on ${parts.length === 1 ? 'it' : 'them'}.`, canUndo: true });
			}
		}
	}

	/** Held arrows coalesce into one Undo step, and analysis waits until they stop */
	nudge(dx: number, dy: number): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		const set = moveSetOf(scene, this.$selection.value);
		if (moveSetIsEmpty(set)) {
			return;
		}
		if (this.nudgeTimer == null) {
			this.project.beginGesture();
		} else {
			window.clearTimeout(this.nudgeTimer);
		}
		this.project.runAll(moveCommands(scene, set, dx, dy));
		this.nudgeTimer = window.setTimeout(() => {
			this.nudgeTimer = null;
			this.project.commitGesture();
		}, 450);
	}

	toggleRulers(): void {
		const isShown = !this.$isRulersShown.value;
		this.$isRulersShown.set(isShown);
		try {
			window.localStorage.setItem(RULERS_KEY, isShown ? '1' : '0');
		} catch {
			// Storage is a convenience here. Without it, the rulers start shown next time.
		}
	}

	selectionUnits(): number {
		return this.scene != null ? arrangeUnits(this.scene, this.$selection.value.filter((ref) => ref.kind === 'placement' || ref.kind === 'frame' || ref.kind === 'note')).length : 0;
	}

	alignSelection(edge: TAlignEdge): void {
		this.runArrange((scene, selection) => alignCommands(scene, selection, edge));
	}

	distributeSelection(axis: 'x' | 'y'): void {
		this.runArrange((scene, selection) => distributeCommands(scene, selection, axis));
	}

	/** Moves what's selected as one, so its top-left is at this spot */
	moveSelectionTo(target: { x?: number; y?: number }): void {
		this.runArrange((scene, selection) => moveToCommands(scene, selection, target));
	}

	/** Sets one part's rotation in quarter turns, keeping its connections on its ports */
	rotateSelectionTo(rotation: number): void {
		const placement = this.scene?.placementById.get(this.$selection.value[0]?.id ?? '')?.placement;
		const turns = placement != null ? (rotation - placement.rotation + 4) % 4 : 0;
		for (let index = 0; index < (turns === 3 ? 1 : turns); index++) {
			this.rotateSelection(turns === 3 ? 3 : 1);
		}
	}

	private runArrange(commandsFor: (scene: TScene, selection: TItemRef[]) => TCommandCall[]): void {
		const scene = this.scene;
		if (scene != null) {
			this.flushNudge();
			const commands = commandsFor(scene, this.$selection.value.filter((ref) => ref.kind === 'placement' || ref.kind === 'frame' || ref.kind === 'note'));
			if (commands.length > 0) {
				this.project.runAll(commands);
			}
		}
	}

	rotateSelection(turns: 1 | 3): void {
		const scene = this.scene;
		if (scene != null) {
			this.flushNudge();
			const commands = rotateCommands(scene, this.$selection.value, turns);
			if (commands.length > 0) {
				this.project.runAll(commands);
			}
		}
	}

	/** One step or all the way, for the parts selected, as Cmd+] and Cmd+[ do. A step goes past the next part it overlaps. */
	reorderSelection(move: 'forward' | 'backward' | 'front' | 'back'): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		const selected = new Set(this.$selection.value.flatMap((ref) => (ref.kind === 'placement' ? [ref.id] : [])));
		if (selected.size === 0) {
			return;
		}
		const ids = reorder(scene, selected, move);
		if (ids.some((id, index) => id !== scene.placements[index]?.id)) {
			this.project.run('placement.setOrder', { ids });
		}
	}

	/** New routes around the parts, for the connections selected or those of the parts selected */
	rerouteSelection(): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		this.flushNudge();
		const selection = this.$selection.value;
		const parts = new Set(selection.flatMap((ref) => (ref.kind === 'placement' ? [ref.id] : [])));
		const runs = new Set(selection.flatMap((ref) => (ref.kind === 'run' ? [ref.id] : [])));
		const commands = rerouteCommands(scene, (run) => {
			const conductor = run.run.conductors[0];
			return runs.has(run.id) || (conductor != null && (parts.has(conductor.a.placementId) || parts.has(conductor.b.placementId)));
		});
		if (commands.length > 0) {
			this.project.runAll(commands);
		}
	}

	groupSelection(): void {
		const scene = this.scene;
		const grouped = scene != null ? groupCommands(scene, this.$selection.value) : null;
		if (grouped != null) {
			this.project.runAll(grouped.commands);
		}
	}

	ungroupSelection(): void {
		const scene = this.scene;
		if (scene != null) {
			const commands = ungroupCommands(scene, this.$selection.value);
			if (commands.length > 0) {
				this.project.runAll(commands);
			}
		}
	}

	frameSelection(): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		const selection = this.$selection.value;
		const boxes = selection.flatMap((ref) => boxOfItem(scene, ref) ?? []);
		const framed = frameSelectionCommands(scene, selection, boxes, `Frame ${scene.frames.length + 1}`);
		if (framed != null) {
			this.project.runAll(framed.commands);
			this.select([{ kind: 'frame', id: framed.id }]);
		}
	}

	duplicateSelection(): void {
		const scene = this.scene;
		const box = this.selectionBox();
		if (scene == null || box == null) {
			return;
		}
		this.flushNudge();
		const clip = clipOf(scene, moveSetOf(scene, this.$selection.value), box);
		const { commands, refs } = pasteCommands(scene.project, clip, scene.canvasId, 20, 20);
		const [isDuplicateOk] = this.project.runAll(commands);
		if (isDuplicateOk) {
			this.select(refs);
		}
	}

	get hasClip(): boolean {
		return this.clip != null;
	}

	copySelection(): TClip | null {
		const scene = this.scene;
		const box = this.selectionBox();
		if (scene == null || box == null) {
			return null;
		}
		this.clip = clipOf(scene, moveSetOf(scene, this.$selection.value), box);
		this.pasteCount = 0;
		return this.clip;
	}

	paste(clip: TClip | null = this.clip): void {
		const scene = this.scene;
		if (scene == null || clip == null) {
			return;
		}
		this.pasteCount += 1;
		const view = this.visibleWorldBox();
		const isOriginalInView = boxesTouch(clip.box, view);
		const dx = isOriginalInView ? 20 * this.pasteCount : view.x + view.width / 2 - clip.box.x - clip.box.width / 2;
		const dy = isOriginalInView ? 20 * this.pasteCount : view.y + view.height / 2 - clip.box.y - clip.box.height / 2;
		const { commands, refs } = pasteCommands(scene.project, clip, scene.canvasId, Math.round(dx / GRID) * GRID, Math.round(dy / GRID) * GRID);
		const [isPasteOk] = this.project.runAll(commands);
		if (isPasteOk) {
			this.select(refs);
		}
	}

	/** Moves selection to the next or previous thing, for keyboard use */
	selectNext(direction: 1 | -1): void {
		const scene = this.scene;
		if (scene == null || scene.placements.length === 0) {
			return;
		}
		const current = this.$selection.value[0];
		const index = current?.kind === 'placement' ? scene.placements.findIndex((item) => item.id === current.id) : -1;
		const next = scene.placements[(index + direction + scene.placements.length) % scene.placements.length];
		if (next != null) {
			this.focusItems([{ kind: 'placement', id: next.id }]);
		}
	}

	/** Into a frame or group, as Enter does in Figma */
	selectIn(): void {
		const scene = this.scene;
		const selection = this.$selection.value;
		const first = selection[0];
		if (scene == null || first == null) {
			return;
		}
		if (selection.length === 1 && first.kind === 'frame') {
			const children: TItemRef[] = [
				...scene.placements.filter((item) => item.placement.frameId === first.id).map((item): TItemRef => ({ kind: 'placement', id: item.id })),
				...scene.frames.filter(({ frame }) => frame.parentId === first.id).map(({ id }): TItemRef => ({ kind: 'frame', id }))
			];
			if (children.length > 0) {
				this.select(children);
			}
			return;
		}
		if (selection.length > 1 && groupOfItem(scene, first) != null) {
			this.select([first]);
		}
	}

	/** Into what's selected, at the point pressed: the member nearest it, or a frame's contents */
	selectInAt(world: TPoint): void {
		const scene = this.scene;
		const selection = this.$selection.value;
		if (scene == null) {
			return;
		}
		if (selection.length === 1) {
			this.selectIn();
			return;
		}
		let nearest: TItemRef | null = null;
		let distance = Infinity;
		for (const ref of selection) {
			const box = ref.kind === 'run' ? null : boxOfItem(scene, ref);
			if (box != null) {
				const away = Math.hypot(box.x + box.width / 2 - world.x, box.y + box.height / 2 - world.y);
				if (away < distance) {
					nearest = ref;
					distance = away;
				}
			}
		}
		if (nearest != null) {
			this.select([nearest]);
		}
	}

	/** Out to the group or frame that holds the selection */
	selectOut(): void {
		const scene = this.scene;
		const first = this.$selection.value[0];
		if (scene == null || first == null) {
			return;
		}
		const groupId = groupOfItem(scene, first);
		const top = topGroup(scene.project, groupId);
		if (top != null && this.$selection.value.length === 1) {
			this.select(groupMembers(scene, top));
			return;
		}
		const frameId = first.kind === 'placement' ? scene.placementById.get(first.id)?.placement.frameId : first.kind === 'frame' ? scene.project.frames[first.id]?.parentId : null;
		if (frameId != null) {
			this.select([{ kind: 'frame', id: frameId }]);
		}
	}

	// MARK: - Notes and frames

	commitEditing(text: string | null): void {
		const editing = this.$editing.value;
		this.$editing.set(null);
		if (editing == null || text == null) {
			return;
		}
		const trimmed = text.trim();
		if (editing.kind === 'new-note') {
			if (trimmed.length > 0 && this.canvasId != null) {
				const id = newId('note');
				this.project.run('note.add', { id, canvasId: this.canvasId, x: editing.x, y: editing.y, text: trimmed });
				this.select([{ kind: 'note', id }]);
			}
		} else if (editing.kind === 'note') {
			if (trimmed.length > 0) {
				this.project.run('note.update', { id: editing.id, text: trimmed });
			} else {
				this.project.run('note.remove', { id: editing.id });
			}
		} else if (trimmed.length > 0) {
			this.project.run('frame.update', { id: editing.id, name: trimmed });
		}
	}

	// MARK: - Dropping parts

	private readonly dropTarget: TPartDropTarget = {
		contains: (x, y) => {
			const stage = this.dom.stage;
			if (stage == null || this.scene == null) {
				return false;
			}
			const box = stage.getBoundingClientRect();
			return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
		},
		over: (drag) => {
			// What's cut to length has no place on a canvas. It comes to hand as a roll, so its chip follows the pointer.
			if (drag.definition.material == null) {
				this.updateDropGhost(drag);
			}
		},
		leave: () => {
			this.$dropGhost.set(null);
			this.previewSplice(null);
		},
		drop: (drag) => {
			if (drag.payload.type === 'catalog-part') {
				noteRecent({ pack: drag.payload.pack, part: drag.payload.definition });
			}
			this.add.close();
			if (drag.definition.material != null) {
				this.pickUpFromDrag(drag);
			} else {
				this.dropPart(drag);
			}
		}
	};

	/** A cable or hose chosen from the add panel comes to hand, and joins the parts list if it's new */
	pickUpMaterial(pack: TCore.Pack, definition: TCore.PartDefinition): void {
		const listed = listedPartOf(this.project.$document.value, pack, definition);
		if (listed != null) {
			this.pickUpRoll(listed);
			return;
		}
		this.pickUpFromDrag({ payload: { type: 'catalog-part', pack, definition }, definition, x: this.pointerClient().x, y: this.pointerClient().y });
	}

	private pointerClient(): TPoint {
		const box = this.dom.stage?.getBoundingClientRect();
		const pointer = this.lastPointer?.screen ?? { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 };
		return { x: pointer.x + (box?.left ?? 0), y: pointer.y + (box?.top ?? 0) };
	}

	/** A cable or hose dragged to the canvas joins the parts list if it's new and is ready to draw with */
	private pickUpFromDrag(drag: TPartDrag): void {
		const scene = this.scene;
		if (scene == null) {
			return;
		}
		const { payload, definition } = drag;
		const partId = payload.type === 'list-part' ? payload.partId : definition.id;
		if (payload.type === 'catalog-part' && scene.project.parts[partId] == null) {
			const [isAdded] = this.project.run('part.add', { id: partId, definition: pinnedDefinition(payload.pack, definition), origin: originOf(payload.pack) });
			if (!isAdded) {
				return;
			}
		}
		this.pickUpRoll(partId);
		const box = this.dom.stage?.getBoundingClientRect();
		if (box != null) {
			this.$pointer.set({ x: drag.x - box.left, y: drag.y - box.top });
		}
	}

	/** A part from the Catalog as it will be on the project, with its drawing, which its dashed box takes its proportions from */
	private ghostDefinition(drag: TPartDrag): TCore.PartDefinition {
		if (drag.payload.type !== 'catalog-part') {
			return drag.definition;
		}
		const known = this.ghostDefinitions.get(drag.definition);
		if (known != null) {
			return known;
		}
		const pinned = pinnedDefinition(drag.payload.pack, drag.definition);
		this.ghostDefinitions.set(drag.definition, pinned);
		return pinned;
	}

	private readonly ghostDefinitions = new WeakMap<TCore.PartDefinition, TCore.PartDefinition>();

	private ghostPlacement(drag: TPartDrag): { x: number; y: number; box: TBox } | null {
		const scene = this.scene;
		const stage = this.dom.stage;
		if (scene == null || stage == null) {
			return null;
		}
		const rect = stage.getBoundingClientRect();
		const world = screenToWorld(this.$camera.value, { x: drag.x - rect.left, y: drag.y - rect.top });
		const shape = partShape(this.ghostDefinition(drag));
		const scale = shapeScale(shape, scene.zoom);
		const width = shape.width * scale;
		const height = shape.height * scale;
		const x = Math.round((world.x - width / 2) / GRID) * GRID;
		const y = Math.round((world.y - height / 2) / GRID) * GRID;
		return { x, y, box: { x, y, width, height } };
	}

	/** Places it where the drag says, into a wire if it's over one that takes it and that's asked for */
	placeFromDrag(drag: TPartDrag, canSplice = true): void {
		this.updateDropGhost(drag);
		const ghost = this.$dropGhost.value;
		if (!canSplice && ghost?.splice != null) {
			this.previewSplice(null);
			this.$dropGhost.set({ ...ghost, splice: null });
		}
		this.dropPart(drag);
	}

	private updateDropGhost(drag: TPartDrag): void {
		const scene = this.scene;
		const spot = this.ghostPlacement(drag);
		if (scene == null || spot == null) {
			return;
		}
		if (this.$dropGhost.value == null) {
			const part = drag.payload.type === 'catalog-part' ? { definition: drag.definition, origin: { packId: drag.payload.pack.manifest.id, version: drag.payload.pack.manifest.version } } : { definition: drag.definition, origin: this.project.$document.value.parts[drag.payload.partId]?.origin ?? null };
			const key = artKey({ ...part, extraQuantity: 0, purchase: { status: 'needed', pricePaid: null } });
			const source = findArtSource(part, this.project.$catalog.value);
			if (key != null && source != null) {
				this.art.ensure(key, source);
				this.art.update(this.$zoom.value, new Set([key]));
			}
		}
		const definition = this.ghostDefinition(drag);
		const splice = findSplice(scene, definition, spot.box, new Set());
		this.previewSplice(splice, spot.box);
		this.$dropGhost.set({ definition, x: splice?.x ?? spot.x, y: splice?.y ?? spot.y, splice });
		this.$frameTarget.set(frameAt(scene, { x: spot.box.x + spot.box.width / 2, y: spot.box.y + spot.box.height / 2 }));
	}

	/** Opens a gap in the wire where a part would land */
	previewSplice(splice: TSplice | null, box?: TBox): void {
		const scene = this.scene;
		const previous = this.$splice.value;
		if (previous != null && scene != null && previous.runId !== splice?.runId) {
			const run = scene.runById.get(previous.runId);
			if (run != null) {
				this.dom.setRoute(run, run.route);
			}
		}
		this.$splice.set(splice);
		if (splice != null && box != null && scene != null) {
			const run = scene.runById.get(splice.runId);
			if (run != null) {
				this.dom.setRoutePath(run.id, gappedPath(run.route, splice, box));
			}
		}
	}

	private dropPart(drag: TPartDrag): void {
		const scene = this.scene;
		const spot = this.ghostPlacement(drag);
		const ghost = this.$dropGhost.value;
		this.$dropGhost.set(null);
		this.$frameTarget.set(null);
		if (scene == null || spot == null) {
			this.$splice.set(null);
			return;
		}
		const splice = ghost?.splice ?? null;
		this.$splice.set(null);
		const { payload, definition } = drag;
		const partId = payload.type === 'list-part' ? payload.partId : definition.id;
		const id = newId('placement');
		const x = splice?.x ?? spot.x;
		const y = splice?.y ?? spot.y;
		const frameId = frameAt(scene, { x: spot.box.x + spot.box.width / 2, y: spot.box.y + spot.box.height / 2 });
		const commands: { name: string; input: unknown }[] = [];
		if (payload.type === 'catalog-part' && scene.project.parts[partId] == null) {
			commands.push({ name: 'part.add', input: { id: partId, definition: pinnedDefinition(payload.pack, definition), origin: originOf(payload.pack) } });
		}
		commands.push({ name: 'placement.add', input: { id, canvasId: scene.canvasId, partId, x, y, frameId } });
		if (splice != null) {
			const placement: TCore.Placement = { canvasId: scene.canvasId, partId, x, y, rotation: 0, frameId, groupId: null, label: null };
			commands.push(...spliceCommands(scene, splice, id, placement, this.ghostDefinition(drag)));
		}
		const [isDropOk] = this.project.runAll(commands);
		if (isDropOk) {
			this.select([{ kind: 'placement', id }]);
			this.$landed.set(id);
		} else if (splice != null) {
			const run = scene.runById.get(splice.runId);
			if (run != null) {
				this.dom.setRoute(run, run.route);
			}
		}
	}

	/** The placement that just landed, which settles once */
	readonly $landed = createState<string | null>(null);

	// MARK: - Edge panning

	/** While dragging near the stage's edge, the canvas slides so the drag can go on */
	startEdgePan(): void {
		if (this.edgePanFrame != null) {
			return;
		}
		let last = performance.now();
		let inZoneSince: number | null = null;
		const step = (now: number): void => {
			const pointer = this.lastPointer;
			if (this.gesture == null || pointer == null) {
				this.edgePanFrame = null;
				return;
			}
			const elapsed = Math.min(now - last, 50) / 1000;
			last = now;
			const { width, height } = this.$viewport.value;
			const dx = edgePanSpeed(pointer.screen.x - 18) - edgePanSpeed(width - pointer.screen.x);
			const dy = edgePanSpeed(pointer.screen.y - 18) - edgePanSpeed(height - pointer.screen.y);
			if (dx === 0 && dy === 0) {
				inZoneSince = null;
			} else {
				inZoneSince ??= now;
				// A moment's wait, so passing near the edge doesn't move the canvas, and then it picks up gently
				const ease = Math.min(Math.max(now - inZoneSince - EDGE_PAN_WAIT_MS, 0) / EDGE_PAN_RAMP_MS, 1);
				if (ease > 0 && this.$gesture.value !== 'pan') {
					this.panBy(dx * ease * elapsed, dy * ease * elapsed);
				}
			}
			this.edgePanFrame = requestAnimationFrame(step);
		};
		this.edgePanFrame = requestAnimationFrame(step);
	}
}

/** How far Shift+2 goes for something small */
const ZOOM_TO_SMALL = 2;
/** Under this on screen a thing can't be told from a speck, whoever asks */
const SEEN_PIXELS = 12;
/** What's found stands at least this big on screen, in pixels */
const FOUND_PIXELS = 72;
/** And the view doesn't need to go closer than this for it, nor stay further out than this for anything small */
const FOUND_MOST_ZOOM = 1.25;
const FOUND_LEAST_ZOOM = 0.4;

/**
 * The zoom to show something found: where it is now if it can already be seen there, otherwise close enough to work on, with
 * its surroundings still in view. Something too big to fit stays at the zoom it's at, or as far out as it fits.
 */
function findingZoom(box: TBox, current: number, width: number, height: number): number {
	const longest = Math.max(box.width, box.height);
	if (longest <= 0) {
		return Math.max(current, FOUND_LEAST_ZOOM);
	}
	if (longest * current >= FOUND_PIXELS) {
		return current;
	}
	const fit = Math.min(width, height) * 0.7 / longest;
	return Math.min(Math.max(current, Math.min(FOUND_PIXELS * 2.2 / longest, FOUND_MOST_ZOOM), FOUND_LEAST_ZOOM), Math.max(fit, current));
}

/** Pixels a second, for a pointer this far inside the canvas's edge. Past the edge it goes on picking up, to a limit. */
function edgePanSpeed(distance: number): number {
	const zone = 32;
	return distance < zone ? Math.min((zone - distance) / zone, 2.5) ** 2 * 420 : 0;
}

const EDGE_PAN_WAIT_MS = 120;
const EDGE_PAN_RAMP_MS = 300;

function reorder(scene: TScene, selected: ReadonlySet<string>, move: 'forward' | 'backward' | 'front' | 'back'): string[] {
	const ids = scene.placements.map((item) => item.id);
	if (move === 'front' || move === 'back') {
		const chosen = ids.filter((id) => selected.has(id));
		const rest = ids.filter((id) => !selected.has(id));
		return move === 'front' ? [...rest, ...chosen] : [...chosen, ...rest];
	}
	const boxOf = (id: string): TBox | null => {
		const item = scene.placementById.get(id);
		return item != null ? boxOfPlacement(scene, item) : null;
	};
	const touches = (a: string, b: string): boolean => {
		const boxA = boxOf(a);
		const boxB = boxOf(b);
		return boxA != null && boxB != null && boxesTouch(boxA, boxB);
	};
	const next = [...ids];
	const step = move === 'forward' ? 1 : -1;
	const order = move === 'forward' ? [...next].reverse() : next;
	for (const id of order.filter((one) => selected.has(one))) {
		const from = next.indexOf(id);
		// Past whatever doesn't overlap it, so a press always changes what's seen
		let to = from + step;
		while (next[to] != null && !selected.has(next[to] as string) && !touches(id, next[to] as string)) {
			to += step;
		}
		if (next[to] == null || selected.has(next[to] as string)) {
			continue;
		}
		next.splice(from, 1);
		next.splice(to, 0, id);
	}
	return next;
}

function gappedPath(route: TPoint[], splice: TSplice, box: TBox): string {
	const before = [...route.slice(0, splice.segment + 1), clampOut(splice.cut, route[splice.segment] as TPoint, box)];
	const after = [clampOut(splice.cut, route[splice.segment + 1] as TPoint, box), ...route.slice(splice.segment + 1)];
	return `${routePath(before)}${routePath(after)}`;
}

/** The point on the box's edge between the cut and where the wire comes from */
function clampOut(cut: TPoint, toward: TPoint, box: TBox): TPoint {
	const margin = 4;
	if (toward.x < cut.x) {
		return { x: box.x - margin, y: cut.y };
	}
	if (toward.x > cut.x) {
		return { x: box.x + box.width + margin, y: cut.y };
	}
	if (toward.y < cut.y) {
		return { x: cut.x, y: box.y - margin };
	}
	return { x: cut.x, y: box.y + box.height + margin };
}

let audioContext: AudioContext | null = null;

function playSoftTick(): void {
	audioContext ??= new AudioContext();
	const context = audioContext;
	const oscillator = context.createOscillator();
	const gain = context.createGain();
	oscillator.frequency.value = 1800;
	gain.gain.setValueAtTime(0.04, context.currentTime);
	gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.05);
	oscillator.connect(gain).connect(context.destination);
	oscillator.start();
	oscillator.stop(context.currentTime + 0.05);
}
