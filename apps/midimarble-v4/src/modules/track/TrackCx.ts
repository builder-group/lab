import { createState } from 'feature-state';
import type React from 'react';
import * as THREE from 'three';
import { isEditingTarget } from '@/lib';
import { isPatternGroup, type TPiece, type TPatternGroup, type TPathNode, type TPlace, type TProject, type TVec2, formatTime, freePosition, noteName, CAMERA_KEY, parseHitKey, parseSongKey, toHitKey, toRangeKey, WALL_KEY, tieOf } from '@/modules/project';
import { trackWall, distanceToSegment, pick, pickTrack, PLACED_DOT_PICK_RADIUS, piecesInRect, rectFromPoints, TRACK_PICK_RADIUS, type TPick, type TPickScene, type TScreenTrack, boundsOfPieces, contentBounds, firstHitsView, fitTargets, marblePositionAt, pathHandles, pathToLocal, pathToWorld, pieceAngleAt, pieceKind, pieceOutline, struckAt, rotationGrip, trackBuffers, withPathBend, withPathEnd, hiddenMarbleIds, boundsOf, fitBounds, isBoundsVisible, panBy, screenToWorld, worldToScreen, zoomAt, ZOOM_100_SCALE, type TBounds, type TPadding, type TView, type TViewport, trackPieceColors, stageBand } from '@/modules/scene';
import { gravityOf, isMusicalPiece, isPathPieceType, layoutOf, platformDefinition, resolvePieceParams, resolvePiecePath, soundsHit, shownDepth, trajectoryAt, type THitResult, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import { findStepTarget, linkedPieces, anchorHit, linkPieceToHit, findLongGaps, patternOfPiece, dotClickAction, ANCHOR_LEAD, asAnchored, asFree, canLink, clearRotorPosition, createFreePiece, displayPiece, KEEP_PLAYS_REACH, piecePose, playsDrop, railPath, rotateResolved, withPiece, withSnap, type TPlaysDrop, type TPose, type TSnap, rebaseNodes, withNodeHandle, withNodePoint, marblesWithoutBowl, newlyBroken, asMarbleBowl, followerAt, pieceForHit } from '@/modules/building';
import type { StudioCx } from '@/modules/studio';
import { dragRotation, normalizeSurfaceAngle, screenAngle, snapAngle, toRadians, type TRotationDrag } from './angles';
import { groupSelection, withLivePatterns, withWholeGroups } from './PatternsCx';
import { AHEAD_AMOUNT, TrackRenderer, MARBLE_Z, type TTrackCamera } from '@/modules/canvas';
import { trackKeyAction, toolPieceType, type TTrackKeyAction, type TTrackTool, type TPathType } from './keys';
import { insertTool, type TInsertItem } from './library';
import { pieceAngle, pieceAngleCommands, selectedPieceIds, withPieceAngles } from './step-loop';
import { createViewMotion, FOLLOW_RATE, followMarble, isSettled, keepInView, NAVIGATE_RATE, stepViewMotion, type TViewMotion } from './view-follow';
import { boundsAround, buildingView, canvasPadding, catchUpView, centerAt, fitsAt, isInFrame, leanToward, LEAST_PLATFORM_PX, READABLE_PLATFORM_PX, unionBounds, uncutView } from './building-view';

export type { TTrackTool } from './keys';

/**
 * The zoom a problem comes to, the same at every window size, so Go to reads alike at 1024 and 1440: close enough to see
 * what is wrong with some of the run around it. Only a problem too big for it zooms out to fit
 */
const PROBLEM_SCALE = 0.24 * ZOOM_100_SCALE;
// Pixels kept clear around the next step: the build bar's height and the notice under it
const NEXT_STEP_INSET = 90;
// Pixels between a framed track and a notice or the corner group
const CLEAR_MARGIN = 16;
// The pieces a build just placed that its following keeps in view with the newest
const CATCH_RECENT = 4;

/**
 * Owns the Track canvas: camera, tools, pointer and keyboard interaction and the WebGL renderer. The
 * canvas is open like Figma: every element can be placed anywhere, moved and turned, and a drop decides
 * whether it stays free, links to a hit dot or anchors to a trajectory.
 */
/** Two presses on a piece this close are a double click */
const DOUBLE_PRESS_MS = 400;

export class TrackCx {
	readonly $camera = createState<TTrackCamera>({ mode: '2d', view: { center: { x: 0, y: 0.4 }, scale: 900 } });
	readonly $viewport = createState<TViewport>({ width: 0, height: 0 });
	readonly $tool = createState<TTrackTool>('select');
	/** Piece the path tool draws, set by B (rail), U (tunnel) or the Insert library */
	readonly $pathType = createState<TPathType>('rail');
	/** The Insert library popover of the tool rail is open */
	readonly $libraryOpen = createState(false);
	/** Library item being dragged onto the canvas */
	readonly $inserting = createState<TInsertItem | null>(null);
	readonly $hover = createState<TPick | null>(null);
	readonly $drag = createState<TTrackDrag | null>(null);
	readonly $spaceHeld = createState(false);
	/** Rail being drawn with the path tool, in world coordinates */
	readonly $pen = createState<TPen | null>(null);
	/**
	 * Where the dragged or drawn piece is shown before the run catches up, so it follows the pointer every
	 * frame while the what-if trajectory arrives from the worker
	 */
	readonly $override = createState<TResolvedPiece | null>(null);
	/**
	 * A platform added at a dot, shown at its first-guess pose (the default tilt on the dot) from the click
	 * until the placement commits, so it appears at once while Auto place solves the tilt
	 */
	readonly $placing = createState<TResolvedPiece | null>(null);
	/** What a drop does, beside the piece dragged in from the Insert library */
	readonly $insertSnap = createState<{ position: TVec2; snap: TSnap | null } | null>(null);
	/**
	 * Follow, like Logic's Catch Playhead: the Wall view glides with the focused marble as the playhead moves. Off by
	 * default and remembered per project on this device; panning or zooming by hand turns it off.
	 */
	readonly $follow = createState(false);
	/** The platform Play a Note… armed, which the next click on a note's dot links; any other click disarms it */
	readonly $playNoteFor = createState<string | null>(null);

	private renderer: TrackRenderer | null = null;
	private container: HTMLElement | null = null;
	private framedProjectId: string | null = null;
	private spacePanned = false;
	private trackCache = new WeakMap<object, { points: Float32Array; times: Float32Array }>();
	/** Keeps the override until the result for the committed edit arrives, so a drop never flickers */
	private settleRevision: number | null = null;
	/** Spring that moves the view for Follow and navigation, with the view it last showed */
	private motion: { state: TViewMotion; view: TView } | null = null;
	/** Navigation such as a step to a hit is gliding to its goal, at the faster navigation rate */
	private isNavigating = false;
	private isFitPending = false;
	private motionFrame = 0;
	private motionTime = 0;
	/** Project whose remembered Follow choice `$follow` holds */
	private followProjectId: string | null = null;

	constructor(readonly studio: StudioCx) {}

	get project(): TProject | null {
		return this.studio.project;
	}

	get result(): TSimulationResult | null {
		return this.studio.simulation.$result.get();
	}

	// MARK: - Lifecycle

	mount(container: HTMLElement, canvas: HTMLCanvasElement): () => void {
		const renderer = new TrackRenderer(canvas);
		this.renderer = renderer;
		this.container = container;
		const cleanups: (() => void)[] = [];

		const scheme = window.matchMedia('(prefers-color-scheme: dark)');
		// Track's wall is always the plain Pegboard in the window's light or dark: its one color is Film's, set with its Skin
		const applyTheme = (): void => {
			const style = getComputedStyle(container);
			const canvasColor = style.getPropertyValue('--track-wall').trim();
			renderer.setWallLook(trackWall(container, undefined));
			renderer.setWallHidden(this.studio.$hidden.get().includes(WALL_KEY));
			const guide = new THREE.Color(canvasColor).lerp(new THREE.Color(scheme.matches ? '#ffffff' : '#000000'), 0.13);
			// The run still to come fades toward the wall in light; on a dark wall that only darkens it, so it goes gray instead
			const gray = style.getPropertyValue('--track-run-ahead').trim();
			// Most of the way to gray on a dark wall, as a lighter share left the marble's blue reading lavender
			renderer.setTheme({ canvas: canvasColor, ahead: gray || canvasColor, aheadAmount: gray ? DARK_AHEAD_AMOUNT : AHEAD_AMOUNT, guide: `#${guide.getHexString()}` });
		};
		applyTheme();
		scheme.addEventListener('change', applyTheme);
		cleanups.push(() => scheme.removeEventListener('change', applyTheme));

		// Their listeners run only while the canvas is up, so Film does none of their work
		cleanups.push(this.studio.assist.mount());
		cleanups.push(this.studio.patterns.mount());
		cleanups.push(this.studio.bar.mount());

		// 3D and Camera cover this canvas with their own; the view keeps moving under them, since 3D stands on `$camera`
		renderer.setPaused(!this.isFlatShown());

		const observer = new ResizeObserver(() => {
			const rect = container.getBoundingClientRect();
			const viewport = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
			renderer.setViewport(viewport, Math.min(window.devicePixelRatio || 1, 3));
			this.$viewport.set(viewport);
			this.frameIfNeeded();
			// The timeline takes its height from the project's rows just after opening: the opening view fits the wall that's left
			const project = this.project;
			if (this.isOpeningView && project != null && this.revealedProjectId === project.id) this.openOnPieces(project);
		});
		observer.observe(container);
		cleanups.push(() => observer.disconnect());

		cleanups.push(
			this.$camera.subscribe(({ value }) => {
				renderer.setCamera(value);
				this.screenTracks = null;
			}),
			this.$viewport.listen(() => {
				this.screenTracks = null;
			}),
			this.studio.simulation.$result.subscribe(({ value }) => {
				this.screenTracks = null;
				if (this.tilted != null && value != null && value.revision >= this.tilted.revision) this.tilted = null;
				if (this.settleRevision != null && value != null && value.revision >= this.settleRevision) {
					this.settleRevision = null;
					this.$override.set(null);
				}
				this.syncTracks();
				this.syncPieces();
				this.syncMarbles();
				this.syncGuides();
				this.frameIfNeeded();
				this.followPhysics(value);
				this.revealPlaced();
				this.revealHistory(value);
				this.fitFirstHits();
				this.runPendingFit();
				this.runPendingReveal();
				this.catchUpBuild();
			}),
			this.studio.assist.$building.listen(({ value }) => this.onBuilding(value != null)),
			this.studio.$fitFirstHits.listen(() => this.fitFirstHits()),
			this.studio.$playing.listen(() => this.fitFirstHits()),
			this.$override.listen(() => this.syncPieces()),
			this.$placing.listen(() => this.syncPieces()),
			this.studio.$hidden.listen(() => {
				this.syncTracks();
				this.syncPieces();
				this.syncMarbles();
				this.renderer?.setWallHidden(this.studio.$hidden.get().includes(WALL_KEY));
			}),
			this.studio.$overlays.listen(() => this.syncTracks()),
			this.studio.$playing.listen(() => this.wakeMotion()),
			this.studio.$trackView.listen(() => {
				renderer.setPaused(!this.isFlatShown());
				this.syncTracks();
				this.syncPieces();
				this.syncMarbles();
				this.syncGuides();
			}),
			this.studio.$playhead.subscribe(({ value }) => {
				renderer.setPlayhead(value);
				this.syncPieceAngles();
				this.syncMarbles();
				this.wakeMotion();
			}),
			this.$follow.listen(({ value }) => {
				const projectId = this.project?.id;
				if (projectId != null) writeFollow(projectId, value);
				if (value) this.wakeMotion();
			}),
			this.studio.$history.listen(() => {
				// Release positions and newly placed platforms show immediately, before the new result arrives
				this.syncMarbles();
				this.syncGuides();
				this.syncPieces();
				this.loadFollow();
				// A newly opened project is framed at once, before its first run arrives
				this.frameIfNeeded();
			}),
			this.studio.$selection.listen(({ value }) => {
				// A live Pattern's piece selected from anywhere, such as Go to, selects its Group, as a click on it does
				const whole = this.withLivePatterns(value);
				if (whole !== value) {
					this.patternFocus = { selection: whole.join(), pieceIds: value };
					this.studio.$selection.set(whole);
					return;
				}
				if (this.patternFocus != null && value.join() !== this.patternFocus.selection) this.patternFocus = null;
				this.syncPieces();
				this.followSelection(value);
			}),
			this.studio.$reveal.listen(({ value }) => {
				if (value != null) this.revealPending();
			}),
			// After the playhead moved, so the marble is read at its new time
			this.studio.$playheadReveal.listen(() => this.revealPlayhead()),
			// Switching tools finishes a rail in progress, like Figma's pen
			this.$tool.listen(({ value }) => {
				this.clearHoverPreview();
				this.$marbleGhost.set(null);
				if (value !== 'path' && this.$pen.get() != null) this.finishPen();
			})
		);

		const onWheel = (event: WheelEvent): void => this.onWheel(event, container);
		container.addEventListener('wheel', onWheel, { passive: false });
		cleanups.push(() => container.removeEventListener('wheel', onWheel));

		// Capture runs before the studio's window shortcuts, which skip events handled here
		const onKeyDown = (event: KeyboardEvent): void => this.onKeyDown(event);
		const onKeyUp = (event: KeyboardEvent): void => this.onKeyUp(event);
		window.addEventListener('keydown', onKeyDown, true);
		window.addEventListener('keyup', onKeyUp, true);
		cleanups.push(() => {
			window.removeEventListener('keydown', onKeyDown, true);
			window.removeEventListener('keyup', onKeyUp, true);
		});

		this.loadFollow();
		this.studio.$trackCx.set(this);
		cleanups.push(() => {
			if (this.studio.$trackCx.get() === this) this.studio.$trackCx.set(null);
		});

		return () => {
			const projectId = this.project?.id;
			if (projectId != null && projectId === this.framedProjectId) this.studio.trackWallView = { projectId, view: this.$camera.get().view };
			for (const cleanup of cleanups) cleanup();
			this.studio.simulation.endPreview();
			window.clearTimeout(this.openingTimer);
			this.stopMotion();
			renderer.dispose();
			this.renderer = null;
			this.container = null;
		};
	}

	// MARK: - Projection

	/** CSS pixel position inside the canvas of a wall point at depth `z` */
	toScreen(point: TVec2, z = MARBLE_Z): TVec2 {
		const renderer = this.renderer;
		if (renderer == null) return point;
		return renderer.project(point, z);
	}

	/** Wall point under a canvas pixel in the 2D view */
	toWorld(point: TVec2): TVec2 {
		return screenToWorld(this.$camera.get().view, this.$viewport.get(), point);
	}

	/**
	 * Pieces as the canvas shows them: the run's poses with the dragged piece where the pointer holds it, and
	 * platforms the run has not caught up with yet on their dots
	 */
	displayPieces(result: TSimulationResult | null = this.result): readonly TResolvedPiece[] {
		const inputs: TShownInputs = { result, project: this.project, override: this.$override.get(), placing: this.$placing.get(), hidden: this.studio.$hidden.get(), tilted: this.tilted };
		if (this.shown != null && hasSameValues(this.shown.inputs, inputs)) return this.shown.pieces;
		const pieces = this.buildDisplayPieces(inputs);
		this.shown = { inputs, pieces };
		return pieces;
	}

	/** The last `displayPieces`, kept while every input it was built from is the same object */
	private shown: { inputs: TShownInputs; pieces: readonly TResolvedPiece[] } | null = null;

	private buildDisplayPieces({ result, override, placing, hidden, tilted }: TShownInputs): readonly TResolvedPiece[] {
		const pieces = (result?.pieces ?? []).filter((piece) => !hidden.includes(piece.pieceId)).map((piece) => tilted?.pieces.get(piece.pieceId) ?? piece);
		pieces.push(...this.pendingPieces(result, hidden));
		if (placing != null) pieces.push(placing);
		if (override == null) return pieces;
		const index = pieces.findIndex((piece) => piece.pieceId === override.pieceId);
		if (index < 0) return [...pieces, override];
		return pieces.map((piece, i) => (i === index ? override : piece));
	}

	/**
	 * Platforms on a dot that the project has but the result does not yet, placed on their dot at their stored
	 * tilt the way the run will start them. A new run takes about a second on a long song; until then the
	 * placed platform shows here instead of nowhere.
	 */
	private pendingPieces(result: TSimulationResult | null, hidden: string[]): TResolvedPiece[] {
		const project = this.project;
		if (project == null || result == null || result.revision >= project.revision) return [];
		const pending: TResolvedPiece[] = [];
		for (const piece of project.track.pieces) {
			const link = tieOf(piece);
			if (link == null || !soundsHit(piece.type ?? '', link) || hidden.includes(piece.id)) continue;
			if (result.pieces.some((item) => item.pieceId === piece.id)) continue;
			const hit = result.hits.find((item) => item.marbleId === link.marbleId && item.hitId === link.hitId);
			if (hit?.dot == null) continue;
			pending.push(displayPiece(piece, { pose: { position: hit.dot, angle: piece.angle }, dot: hit.dot, velocity: hit.velocity }, this.marbleRadius(link.marbleId)));
		}
		return pending;
	}

	/**
	 * Adds an auto-placed platform at an open dot. The platform shows at once at the default tilt while Auto
	 * place looks for the tilt that lands the next note, then the solved one takes its place.
	 */
	placePlatform(hit: THitResult): void {
		const project = this.project;
		if (project != null && hit.dot != null) {
			const guess = pieceForHit(project, hit, 'platform', 'placing');
			const angle = guess.angle ?? 0;
			this.$placing.set(displayPiece(guess, { pose: { position: hit.dot, angle }, dot: hit.dot, velocity: hit.velocity }, this.marbleRadius(hit.marbleId)));
		}
		void this.studio.assist.place(hit, 'platform').finally(() => this.$placing.set(null));
	}

	/** Grip and pivot of the selected piece's rotation handle in screen space */
	screenGrip(piece: TResolvedPiece): { pivot: TVec2; grip: TVec2 } {
		const { pivot, grip } = rotationGrip(piece);
		const depth = shownDepth(piece);
		const screenPivot = this.toScreen(pivot, depth);
		const screenEnd = this.toScreen(grip, depth);
		const dx = screenEnd.x - screenPivot.x;
		const dy = screenEnd.y - screenPivot.y;
		const length = Math.hypot(dx, dy) || 1;
		// The grip sits just past the end of the bar so it never covers the bar itself
		return { pivot: screenPivot, grip: { x: screenEnd.x + (dx / length) * 14, y: screenEnd.y + (dy / length) * 14 } };
	}

	/** Outline of a piece in screen space, see `pieceOutline` */
	screenOutline(piece: TResolvedPiece): TVec2[] {
		const depth = shownDepth(piece);
		return pieceOutline(piece).map((corner) => this.toScreen(corner, depth));
	}

	/** End and bend handles of a selected rail or tunnel without drawn nodes, in screen space */
	screenPathHandles(piece: TResolvedPiece): { end: TVec2; bend: TVec2; entry: TVec2 } | null {
		const controls = this.pathControls(piece.pieceId);
		const handles = controls != null ? pathHandles(controls) : null;
		if (controls == null || handles == null) return null;
		const toScreen = (point: TVec2): TVec2 => this.toScreen(pathToWorld(piece, controls, point));
		return { end: toScreen(handles.end), bend: toScreen(handles.bend), entry: toScreen({ x: 0, y: 0 }) };
	}

	/** Local control points of a rail or tunnel, from the drag in progress or the project */
	pathControls(pieceId: string): TVec2[] | null {
		const drag = this.$drag.get();
		if (drag?.kind === 'path' && drag.pieceId === pieceId) return drag.points;
		const piece = this.project?.track.pieces.find((piece) => piece.id === pieceId);
		if (piece == null) return null;
		const kind = layoutOf(piece.type, piece.layout);
		if (kind !== 'path' && kind !== 'tube') return null;
		return resolvePiecePath(piece.type, piece.path?.points);
	}

	/**
	 * Bézier nodes of a drawn rail with the frame that maps them to the wall, from the node drag in progress
	 * or the run. Null for rails without nodes and for rails whose origin follows the marble without an offset.
	 */
	railFrame(pieceId: string): { nodes: TPathNode[]; base: TPose } | null {
		const drag = this.$drag.get();
		if (drag?.kind === 'node' && drag.pieceId === pieceId) return { nodes: drag.nodes, base: drag.base };
		const piece = this.project?.track.pieces.find((item) => item.id === pieceId);
		const nodes = piece?.path?.nodes;
		const link = tieOf(piece);
		// Only a Drawn Rail has points of its own; a layout generates its paths
		if (piece == null || nodes == null || (link != null && (link.kind === 'plays' || link.offset == null)) || (piece.layout ?? 'path') !== 'path') return null;
		const resolved = this.displayPieces().find((piece) => piece.pieceId === pieceId);
		if (resolved == null) return null;
		return { nodes, base: { position: resolved.position, angle: resolved.angle } };
	}

	/** Maps a node's local point to the canvas through a rail frame */
	frameToScreen(base: TPose, point: TVec2): TVec2 {
		const cos = Math.cos(base.angle);
		const sin = Math.sin(base.angle);
		return this.toScreen({ x: base.position.x + point.x * cos - point.y * sin, y: base.position.y + point.x * sin + point.y * cos });
	}

	/** What the pointer can land on, in canvas pixels; kept while everything it is built from stays the same */
	pickScene(): TPickScene {
		const drag = this.$drag.get();
		const inputs: TPickInputs = {
			project: this.project,
			result: this.result,
			shown: this.displayPieces(),
			hidden: this.studio.$hidden.get(),
			locked: this.studio.$locked.get(),
			selection: this.studio.$selection.get(),
			// The piece a hover what-if shows is not there yet, so the pointer never lands on it
			previewId: this.hoverPreview?.pieceId ?? null,
			tool: this.$tool.get(),
			playNoteFor: this.$playNoteFor.get(),
			camera: this.$camera.get(),
			viewport: this.$viewport.get(),
			// Only these drags change handles; a marquee passing over keeps the scene
			drag: drag?.kind === 'path' || drag?.kind === 'node' ? drag : null
		};
		if (this.picks != null && hasSameValues(this.picks.inputs, inputs)) return this.picks.scene;
		const scene = this.buildPickScene(inputs);
		this.picks = { inputs, scene };
		return scene;
	}

	private picks: { inputs: TPickInputs; scene: TPickScene } | null = null;

	private buildPickScene({ project, result, shown, hidden, locked, selection, previewId }: TPickInputs): TPickScene {
		const scene: TPickScene = { handles: [], dots: [], pieces: [] };
		if (project == null || result == null) return scene;
		const selected = selectedPieceIds(project, selection).filter((id) => !locked.includes(id));
		const pieces = shown.filter((piece) => piece.pieceId !== previewId);
		for (const piece of pieces) {
			if (locked.includes(piece.pieceId)) continue;
			const depth = shownDepth(piece);
			// A generated Rail is mostly air: only its wires pick, while its box still frames and marquees it
			const lines = pieceKind(piece) === 'generated' ? piece.paths?.map((path) => path.map((point) => this.toScreen(point, depth))) : undefined;
			scene.pieces.push({ pieceId: piece.pieceId, corners: this.screenOutline(piece), lines, isSelected: selected.includes(piece.pieceId) });
		}
		// An armed tool or Play a Note… is after open dots; placed ones select their hit only with the Move tool
		const pickPlaced = this.$tool.get() === 'select' && this.$playNoteFor.get() == null;
		const hiddenMarbles = hiddenMarbleIds(project, hidden);
		for (const hit of result.hits) {
			if (hit.dot == null || (hit.status !== 'open' && !pickPlaced) || hiddenMarbles.has(hit.marbleId)) continue;
			scene.dots.push({ marbleId: hit.marbleId, hitId: hit.hitId, position: this.toScreen(hit.dot), radius: hit.status === 'open' ? undefined : PLACED_DOT_PICK_RADIUS });
		}
		for (const marble of project.marbles) {
			if (hidden.includes(marble.id) || locked.includes(marble.id)) continue;
			scene.handles.push({ kind: 'release', id: marble.id, position: this.toScreen(marble.start.position), radius: 9 });
		}
		// A live Pattern's piece has no handles of its own
		const single = selected.length === 1 && patternOfPiece(project, selected[0] ?? '') == null ? pieces.find((piece) => piece.pieceId === selected[0]) : undefined;
		const kind = single != null ? pieceKind(single) : null;
		const frame = single != null ? this.railFrame(single.pieceId) : null;
		if (single != null && frame != null) {
			frame.nodes.forEach((node, index) => {
				const add = (handle: 'in' | 'out'): void => {
					const offset = node[handle];
					if (offset == null || Math.hypot(offset.x, offset.y) < 1e-9) return;
					const position = this.frameToScreen(frame.base, { x: node.point.x + offset.x, y: node.point.y + offset.y });
					scene.handles.push({ kind: handle === 'in' ? 'nodeIn' : 'nodeOut', id: single.pieceId, index, position, radius: 4 });
				};
				add('in');
				add('out');
				scene.handles.push({ kind: 'node', id: single.pieceId, index, position: this.frameToScreen(frame.base, node.point), radius: 5 });
			});
		} else if (single != null && (kind === 'path' || kind === 'tube')) {
			const handles = this.screenPathHandles(single);
			if (handles != null) {
				scene.handles.push({ kind: 'pathBend', id: single.pieceId, position: handles.bend, radius: 5 });
				scene.handles.push({ kind: 'pathEnd', id: single.pieceId, position: handles.end, radius: 6 });
			}
		} else if (single != null && (kind === 'box' || kind === 'rotor')) {
			scene.handles.push({ kind: 'rotate', id: single.pieceId, position: this.screenGrip(single).grip, radius: 6 });
		}
		return scene;
	}

	// MARK: - Navigation

	/** Zooms by hand, which turns Follow off like scrolling turns off Logic's Catch Playhead */
	zoomBy(factor: number, anchor?: TVec2): void {
		this.takeView();
		const viewport = this.$viewport.get();
		const point = anchor ?? { x: viewport.width / 2, y: viewport.height / 2 };
		this.$camera.set((camera) => ({ ...camera, view: zoomAt(camera.view, viewport, point, factor) }));
	}

	/** ⇧1: shows everything: the pieces, the releases and the run up to the last hit, however small that makes it */
	fitAll(): void {
		const project = this.project;
		const viewport = this.$viewport.get();
		if (project == null || viewport.width <= 1) return;
		this.$camera.set((camera) => ({ ...camera, view: fitBounds(fitTargets(project, this.result), viewport, canvasPadding) }));
	}

	/** Brings these pieces into view once the run of the edit that changed them arrives, so a new shape doesn't run off the wall */
	revealOnceSimulated(ids: string[], isZoomKept = false): void {
		this.pendingReveal = ids;
		this.isPendingZoomKept = isZoomKept;
		this.runPendingReveal();
	}

	private pendingReveal: string[] | null = null;
	private isPendingZoomKept = false;

	private runPendingReveal(): void {
		const ids = this.pendingReveal;
		const project = this.project;
		const result = this.result;
		if (ids == null || project == null || result == null || result.revision !== project.revision) return;
		this.pendingReveal = null;
		this.reveal(ids, { isZoomKept: this.isPendingZoomKept });
	}

	/**
	 * A build ended: the start of the built track at a zoom that reads, clear of the report, as a project opens, once the
	 * run of its last edit has been simulated. Not when the person moved the view during the build or the song has started
	 */
	showBuilt(): void {
		if (this.buildCatch?.isOn === false) return;
		this.isFitPending = true;
		this.runPendingFit();
	}

	private runPendingFit(): void {
		const project = this.project;
		const result = this.result;
		if (!this.isFitPending || project == null || result == null || result.revision !== project.revision) return;
		this.isFitPending = false;
		// After the build's report has drawn, so the view clears it as it stands
		window.requestAnimationFrame(() => {
			const viewport = this.$viewport.get();
			const latest = this.result;
			if (this.studio.$playing.get() || this.buildCatch?.isOn === false || this.project !== project || latest == null || viewport.width <= 1) return;
			// The start at a zoom that reads, ready for Play: a whole song framed at once is too small to read (2 % for Jingle Bells)
			const padding = this.clearPadding();
			const view = this.startView(project, Math.max(0, padding.bottom - canvasPadding.bottom));
			if (view != null) this.navigateTo(view);
		});
	}

	/** The canvas padding, widened to clear the notices and the corner group as they stand: a long report takes lines */
	private clearPadding(): TPadding {
		const container = this.container;
		const box = container?.getBoundingClientRect();
		if (container == null || box == null) return canvasPadding;
		const notices = [...(container.parentElement?.querySelectorAll('.mm-notice') ?? [])].map((notice) => notice.getBoundingClientRect().top);
		const corner = container.querySelector('.mm-canvas-corner')?.getBoundingClientRect();
		return {
			...canvasPadding,
			top: Math.max(canvasPadding.top, corner != null ? corner.bottom - box.top + CLEAR_MARGIN : 0),
			bottom: Math.max(canvasPadding.bottom, notices.length > 0 ? box.bottom - Math.min(...notices) + CLEAR_MARGIN : 0)
		};
	}

	// MARK: - Following a build

	/**
	 * While a build runs, the pieces it had when it started, and whether the view follows its newest pieces, like Logic's
	 * Catch Playhead while recording. A person's own pan or zoom turns it off until the next build
	 */
	private buildCatch: { before: Set<string>; isOn: boolean } | null = null;

	private wasBuilding = false;

	/** `$building` changes with every step: a build starts only where none ran */
	private onBuilding(isBuilding: boolean): void {
		if (isBuilding && !this.wasBuilding) this.buildCatch = { before: new Set(this.project?.track.pieces.map((piece) => piece.id) ?? []), isOn: true };
		this.wasBuilding = isBuilding;
	}

	/** Whether the view is following a build in progress */
	private isCatchingBuild(): boolean {
		return this.buildCatch?.isOn === true && this.studio.assist.$building.get() != null;
	}

	/** Each run of a build's step: once its newest piece leaves the frame, the view glides on to it (`catchUpView`) */
	private catchUpBuild(): void {
		const project = this.project;
		const result = this.result;
		const viewport = this.$viewport.get();
		if (!this.isCatchingBuild() || project == null || result == null || result.revision !== project.revision || viewport.width <= 1) return;
		if (this.studio.$playing.get() || this.$drag.get() != null) return;
		const before = this.buildCatch?.before ?? new Set<string>();
		const shown = new Map(result.pieces.map((piece) => [piece.pieceId, piece]));
		const built = project.track.pieces.filter((piece) => !before.has(piece.id)).flatMap((piece) => shown.get(piece.id) ?? []);
		const last = built.slice(-CATCH_RECENT);
		const recent = last.flatMap((piece) => boundsOfPieces([piece]) ?? []);
		// The rest of the track keeps clear of the top band too, such as a long rail built a while ago
		const others = result.pieces.filter((piece) => !last.includes(piece)).flatMap((piece) => boundsOfPieces([piece]) ?? []);
		const view = (this.isNavigating ? this.motion?.state.goal : null) ?? this.$camera.get().view;
		const readable = this.readableScale();
		const next = catchUpView(view, viewport, recent, { readable, least: (readable * LEAST_PLATFORM_PX) / READABLE_PLATFORM_PX }, others);
		if (next != null) this.navigateTo(uncutView(next, viewport, [...recent, ...others], recent[recent.length - 1] ?? null));
	}

	/** Every piece of the run on the wall, for a settled view that leaves none cut at its edges (`uncutView`) */
	private pieceBounds(result: TSimulationResult): TBounds[] {
		return result.pieces.flatMap((piece) => boundsOfPieces([piece]) ?? []);
	}

	/** ⌘0: the wall at physical size around the marble at the playhead, like Figma's Zoom to 100%. Follow stays as it is */
	zoomTo100(): void {
		const focus = this.marbleFocus();
		this.stopMotion();
		this.$camera.set((camera) => ({ ...camera, view: { scale: ZOOM_100_SCALE, center: focus ?? camera.view.center } }));
	}

	/** Pixels per meter at which a default platform is `READABLE_PLATFORM_PX` long */
	private readableScale(): number {
		return READABLE_PLATFORM_PX / (platformDefinition.params['length']?.default ?? 0.03);
	}

	/** After tapping or importing, the next open dots come into view with their hint and build bar, once the run shows them */
	private fitFirstHits(): void {
		const project = this.project;
		const result = this.result;
		const viewport = this.$viewport.get();
		if (!this.studio.$fitFirstHits.get() || project == null || result == null || result.revision !== project.revision || viewport.width <= 1) return;
		if (this.studio.$playing.get() || this.$drag.get() != null) return;
		this.studio.$fitFirstHits.set(false);
		const view = firstHitsView(project, result, this.$camera.get().view, viewport, canvasPadding, this.readableScale());
		if (view != null) this.navigateTo(view);
	}

	/**
	 * Zooms to the width of the film frame and centers the focused marble at the playhead. This is the
	 * working view: pieces read at their real size, like the camera of the finished film.
	 */
	fitFrame(): void {
		const project = this.project;
		const viewport = this.$viewport.get();
		if (project == null || viewport.width <= 1) return;
		const band = stageBand(project);
		const focus = this.marbleFocus() ?? { x: band.centerX, y: 0 };
		const halfWidth = band.halfWidth * 1.35;
		const fit = fitBounds({ minX: band.centerX - halfWidth, maxX: band.centerX + halfWidth, minY: focus.y - 0.02, maxY: focus.y + 0.02 }, viewport, canvasPadding);
		const scale = this.readableRange(fit.scale);
		// The marble sits in the upper third so the path ahead stays visible, like the film camera
		this.$camera.set((camera) => ({ ...camera, view: { scale, center: { x: band.centerX, y: focus.y - (viewport.height * 0.18) / scale } } }));
	}

	/** A zoom at which a default platform is 25 to 28 px, where the work reads at every window size: what opening and fitting use */
	private readableRange(scale: number): number {
		const readable = this.readableScale();
		return Math.min(readable, Math.max((readable * LEAST_PLATFORM_PX) / READABLE_PLATFORM_PX, scale));
	}

	/**
	 * A project opened with pieces shows its start like Figma's Zoom to Selection on the whole track: whole when it reads,
	 * otherwise from the top at a zoom that reads, down to the last piece that shows whole above the timeline, so nothing
	 * opens cut off at the bottom edge. False when there is nothing built to show or the playhead is past the start
	 */
	private openOnPieces(project: TProject): boolean {
		if (this.studio.$playhead.get() > 1e-3) return false;
		const view = this.startView(project);
		if (view === undefined) return false;
		if (view != null) this.$camera.set((camera) => ({ ...camera, view }));
		this.isOpeningView = true;
		return true;
	}

	/**
	 * The start of the built track at a zoom that reads, as much of it as fits: what opening a project and the end of a build
	 * show, ready for Play from 0:00. ⇧1 shows it all however small. `bottomClear` keeps that many pixels at the bottom free,
	 * such as for a build's report. Undefined when nothing is built, null when the view stays
	 */
	private startView(project: TProject, bottomClear = 0): TView | null | undefined {
		const result = this.result;
		const full = this.$viewport.get();
		const viewport = { ...full, height: Math.max(full.height / 2, full.height - bottomClear) };
		if (result == null || result.pieces.length === 0 || viewport.width <= 1) return undefined;
		const parts = [...result.pieces.flatMap((piece) => boundsOfPieces([piece]) ?? []), ...project.marbles.map((marble) => boundsAround(marble.start.position, 0.03))];
		const [first, ...rest] = parts;
		if (first == null) return undefined;
		const core = rest.reduce(unionBounds, first);
		const readable = this.readableScale();
		const next = buildingView(this.$camera.get().view, viewport, { core, behind: [], ahead: [], extra: [], isWhole: true, parts, isFromTop: true }, { readable, least: (readable * LEAST_PLATFORM_PX) / READABLE_PLATFORM_PX });
		const fitted = next.view == null ? null : next.view.scale > readable ? { center: centerAt(core, readable), scale: readable } : next.view;
		// Framed in the wall above `bottomClear`, which shares its top with the whole wall: the whole wall's middle is lower
		if (fitted == null) return null;
		const start = { ...fitted, center: { x: fitted.center.x, y: fitted.center.y - (full.height - viewport.height) / 2 / fitted.scale } };
		// The releases stay where they open, and no piece shows cut at the edges
		const releases = project.marbles.map((marble) => boundsAround(marble.start.position, 0.03)).reduce<TBounds | null>((union, item) => (union == null ? item : unionBounds(union, item)), null);
		return uncutView(start, full, this.pieceBounds(result), releases);
	}

	/** The wall still shows the opening of `openOnPieces`, untouched */
	private isOpeningView = false;

	/** Position of the selected or first marble at the playhead, or its release before it starts */
	private marbleFocus(): TVec2 | null {
		return this.marbleMotion()?.position ?? null;
	}

	/** Position and velocity of the selected or first marble at the playhead; still at its release before it starts */
	private marbleMotion(): { position: TVec2; velocity: TVec2 } | null {
		const project = this.project;
		if (project == null) return null;
		const selected = this.studio.$selection.get();
		const marbles = project.marbles;
		const marble = marbles.find((piece) => selected.includes(piece.id)) ?? marbles[0];
		if (marble == null) return null;
		const track = this.result?.marbles.find((item) => item.marbleId === marble.id);
		const at = track == null ? null : trajectoryAt(track.samples, this.studio.$playhead.get(), gravityOf(project));
		if (at != null) return at;
		return { position: marble.start.position, velocity: { x: 0, y: 0 } };
	}

	// MARK: - Follow and gliding

	toggleFollow(): void {
		this.$follow.set(!this.$follow.get());
	}

	/** Reads the remembered Follow choice when another project opens */
	private loadFollow(): void {
		const projectId = this.project?.id ?? null;
		if (projectId === this.followProjectId) return;
		this.followProjectId = projectId;
		this.$follow.set(projectId != null && readFollow(projectId));
	}

	/** The user moves the view by hand: Follow turns off and a glide in progress stops where it is */
	/** Follow works in 2D and 3D, which share the view; Camera keeps it for coming back */
	private isFollowing(): boolean {
		// A build's own following leads while it runs
		return this.$follow.get() && this.studio.$trackView.get() !== 'camera' && !this.isCatchingBuild();
	}

	/** Pans from Track's 3D view, which has no flat drag of its own */
	panView(dx: number, dy: number): void {
		if (this.$spaceHeld.get()) this.spacePanned = true;
		this.takeView();
		this.$camera.set((camera) => ({ ...camera, view: panBy(camera.view, dx, dy) }));
	}

	private takeView(): void {
		this.isOpeningView = false;
		if (this.$follow.get()) this.$follow.set(false);
		if (this.buildCatch != null) this.buildCatch.isOn = false;
		this.isNavigating = false;
		this.stopMotion();
	}

	/**
	 * Navigation glides to `view` with a critically damped spring, like the film camera, instead of jumping. Without
	 * a frame loop or with Reduce Motion it is set at once.
	 */
	private navigateTo(view: TView): void {
		this.isOpeningView = false;
		const camera = this.$camera.get();
		if (typeof requestAnimationFrame === 'undefined' || prefersReducedMotion() || this.$viewport.get().width <= 1) {
			this.stopMotion();
			this.$camera.set({ ...camera, view });
			return;
		}
		const motion = this.syncMotion();
		motion.goal = { center: { ...view.center }, scale: view.scale };
		this.isNavigating = true;
		this.wakeMotion(true);
	}

	/** The spring's state, restarted at rest on the current view when anything else moved the view since */
	private syncMotion(): TViewMotion {
		const view = this.$camera.get().view;
		if (this.motion == null || this.motion.view !== view) this.motion = { state: createViewMotion(view), view };
		return this.motion.state;
	}

	/** Starts the frame loop when Follow or a glide has work to do */
	private wakeMotion(force = false): void {
		if (this.motionFrame !== 0 || this.renderer == null || typeof requestAnimationFrame === 'undefined') return;
		if (!force && !this.isNavigating && !this.isFollowing()) return;
		this.motionTime = performance.now();
		this.motionFrame = requestAnimationFrame(this.stepMotion);
	}

	private stopMotion(): void {
		if (this.motionFrame !== 0) cancelAnimationFrame(this.motionFrame);
		this.motionFrame = 0;
	}

	private readonly stepMotion = (now: number): void => {
		this.motionFrame = 0;
		const viewport = this.$viewport.get();
		if (this.renderer == null || viewport.width <= 1 || this.$drag.get()?.kind === 'pan') return;
		// A long frame, such as after the window was hidden, glides on instead of jumping to the end
		const dt = Math.min(Math.max(0, (now - this.motionTime) / 1000), 1 / 20);
		this.motionTime = now;
		const motion = this.syncMotion();
		const at = this.isFollowing() ? this.marbleMotion() : null;
		if (at != null) followMarble(motion, at.position, at.velocity, viewport, dt);
		let view = stepViewMotion(motion, dt, this.isNavigating ? NAVIGATE_RATE : FOLLOW_RATE);
		// The spring trails a fast fall; the marble itself never leaves the view
		if (at != null) {
			view = { ...view, center: keepInView(view.center, view.scale, viewport, at.position) };
			motion.center = { ...view.center };
		}
		const settled = isSettled(motion);
		if (settled) {
			view = { center: { ...motion.goal.center }, scale: motion.goal.scale };
			motion.center = { ...view.center };
			motion.velocity = { x: 0, y: 0 };
			motion.logScale = Math.log(view.scale);
			motion.scaleVelocity = 0;
			this.isNavigating = false;
		}
		const current = this.$camera.get();
		if (view.scale !== current.view.scale || view.center.x !== current.view.center.x || view.center.y !== current.view.center.y) {
			this.$camera.set({ ...current, view });
			// The wall draws in this frame, as the dots and badges over it do: a draw asked for from inside a frame waits for the
			// next one, which left the pieces a frame behind their dots, some 30 px in a fast glide
			if (this.isFlatShown()) this.renderer.render();
		}
		if (this.motion != null) this.motion.view = this.$camera.get().view;
		// While Follow is on and the song plays, every frame may move the marble
		if (!settled || (at != null && this.studio.$playing.get())) this.wakeMotion(true);
	};

	/** ⇧2, in the zoom menu as Figma keeps it: the whole selection however small, as a selection too big to read whole opens on part of it */
	fitSelection(): void {
		const project = this.project;
		const result = this.result;
		if (project == null || result == null) return;
		const selection = this.studio.$selection.get();
		const pieces = result.pieces.filter((piece) => selection.includes(piece.pieceId));
		const points: TVec2[] = pieces.flatMap(pieceOutline);
		for (const key of selection) {
			const parsed = parseHitKey(key);
			const dot = result.hits.find((hit) => hit.marbleId === parsed?.marbleId && hit.hitId === parsed.hitId)?.dot;
			if (dot != null) points.push(dot);
			const release = project.marbles.find((item) => item.id === key)?.start;
			if (release != null) points.push(release.position);
			// A piece placed a moment ago may not be in the result yet, but its hit dot is
			const link = tieOf(project.track.pieces.find((item) => item.id === key));
			const linkDot = result.hits.find((hit) => hit.marbleId === link?.marbleId && hit.hitId === link.hitId)?.dot;
			if (linkDot != null) points.push(linkDot);
		}
		const bounds = boundsOf(points);
		if (bounds == null) {
			this.fitAll();
			return;
		}
		// Single points get some room around them instead of filling the screen
		const margin = 0.15;
		this.fit({ minX: bounds.minX - margin, minY: bounds.minY - margin, maxX: bounds.maxX + margin, maxY: bounds.maxY + margin });
	}

	/**
	 * Keeps what a popover is about clear of it, as a macOS popover never covers its subject: when those dots or pieces in
	 * view lie under `cover` (window pixels), the wall glides up at the same zoom just far enough, never pushing them off the
	 * top. `also` are more wall points it is about, such as the bar's hint
	 */
	keepClearOf(ids: readonly string[], cover: { left: number; top: number; right: number }, also: readonly TVec2[] = []): void {
		const result = this.result;
		const box = this.container?.getBoundingClientRect();
		if (result == null || box == null) return;
		const points = [...this.pointsOf(ids), ...result.pieces.filter((piece) => ids.includes(piece.pieceId)).flatMap(pieceOutline), ...also];
		const viewport = this.$viewport.get();
		const view = (this.isNavigating ? this.motion?.state.goal : null) ?? this.$camera.get().view;
		const screen = points.map((point) => worldToScreen(view, viewport, point)).filter((point) => point.x >= 0 && point.x <= viewport.width && point.y >= 0 && point.y <= viewport.height);
		const top = cover.top - box.top - POPOVER_CLEARANCE;
		const under = screen.filter((point) => point.y > top && point.x >= cover.left - box.left - POPOVER_CLEARANCE && point.x <= cover.right - box.left + POPOVER_CLEARANCE);
		if (!under.length) return;
		const shift = Math.min(Math.max(...under.map((point) => point.y)) - top, Math.min(...screen.map((point) => point.y)) - canvasPadding.top);
		if (shift <= 0) return;
		this.navigateTo({ scale: view.scale, center: { x: view.center.x, y: view.center.y - shift / view.scale } });
	}

	/** CSS pixels per wall meter, for strokes drawn at wall size */
	screenScale(): number {
		return this.$camera.get().view.scale;
	}

	private fit(bounds: TBounds): void {
		const viewport = this.$viewport.get();
		if (viewport.width <= 1) return;
		this.$camera.set((camera) => ({ ...camera, view: fitBounds(bounds, viewport, canvasPadding) }));
	}

	/**
	 * Frames each opened project once. The film-frame view needs only the project and the canvas size, so it is
	 * set before the first paint instead of after the first run; the run's first hits widen it when they arrive.
	 */
	private frameIfNeeded(): void {
		const project = this.project;
		if (project == null || this.$viewport.get().width <= 1) return;
		if (this.framedProjectId !== project.id) {
			this.framedProjectId = project.id;
			this.revealedProjectId = null;
			// Back from Film, the wall stays where the user left it
			const kept = this.studio.trackWallView;
			if (kept?.projectId === project.id) {
				this.$camera.set((camera) => ({ ...camera, view: kept.view }));
				this.revealedProjectId = project.id;
				this.revealPending();
				return;
			}
			// The releases and where each marble's free fall meets its first note frame the wall before any run,
			// so the run's first hits rarely need to widen it afterward
			const opening = this.result == null ? openingPoints(project) : [];
			if (opening.length > 0) this.fitAround(project, boundsOf(opening));
			else this.fitFrame();
			// The first run may still widen the view to its first hits, so the wall stays hidden until it does
			// instead of showing a zoom jump, for at most a moment on a long song
			this.setOpening(true);
			window.clearTimeout(this.openingTimer);
			this.openingTimer = window.setTimeout(() => this.setOpening(false), OPENING_WAIT_MS);
		}
		if (this.result == null || this.revealedProjectId === project.id) return;
		this.revealedProjectId = project.id;
		if (!this.openOnPieces(project)) this.revealFirstHits(project);
		this.setOpening(false);
		// A reveal sent while Track was not mounted, such as from the export preflight in Film
		this.revealPending();
	}

	private openingTimer: number | undefined;

	private setOpening(isOpening: boolean): void {
		if (this.container == null) return;
		if (isOpening) this.container.dataset['opening'] = 'true';
		else delete this.container.dataset['opening'];
	}

	/** Project whose first hits the opening view has been widened to */
	private revealedProjectId: string | null = null;
	/** Physics the latest current run was made with, to notice a project-wide change such as Gravity */
	private physicsKey: { projectId: string; key: string } | null = null;

	/**
	 * A project-wide physics change, such as Gravity, moves every marble and piece. Once its run arrives
	 * the view pans to the marble at the playhead when it has left the view, keeping the zoom.
	 */
	private followPhysics(result: TSimulationResult | null): void {
		const project = this.project;
		if (project == null || result == null || result.revision !== project.revision) return;
		const key = JSON.stringify(project.gravity);
		const previous = this.physicsKey;
		this.physicsKey = { projectId: project.id, key };
		if (previous == null || previous.projectId !== project.id || previous.key === key) return;
		const camera = this.$camera.get();
		const viewport = this.$viewport.get();
		const focus = this.marbleFocus();
		if (focus == null || this.$drag.get() != null || viewport.width <= 1) return;
		const margin = 0.02;
		if (isBoundsVisible(camera.view, viewport, { minX: focus.x - margin, maxX: focus.x + margin, minY: focus.y - margin, maxY: focus.y + margin }, 48)) return;
		const screen = worldToScreen(camera.view, viewport, focus);
		const isOutsideX = screen.x < 48 || screen.x > viewport.width - 48;
		this.navigateTo({ ...camera.view, center: { x: isOutsideX ? focus.x : camera.view.center.x, y: focus.y - (viewport.height * 0.18) / camera.view.scale } });
	}

	/**
	 * A run that falls a long way to its first piece would open on lone marbles, so the opening view widens
	 * to the releases and every marble's first hit at the playhead's side of the run
	 */
	private revealFirstHits(project: TProject): void {
		const result = this.result;
		const camera = this.$camera.get();
		if (result == null) return;
		const playhead = this.studio.$playhead.get();
		const points: TVec2[] = [];
		for (const marble of project.marbles) {
			if (playhead <= 1e-3) points.push(marble.start.position);
			const first = result.hits
				.filter((hit) => hit.marbleId === marble.id && hit.dot != null && hit.targetTime >= playhead - 1e-3)
				.sort((a, b) => a.targetTime - b.targetTime)[0];
			if (first?.dot != null) points.push(first.dot);
		}
		const bounds = boundsOf(points);
		if (bounds == null || isBoundsVisible(camera.view, this.$viewport.get(), bounds, 40)) return;
		this.fitAround(project, bounds);
	}

	/** Fits the film frame's width widened to `bounds`, with room below for the fall after them */
	private fitAround(project: TProject, bounds: TBounds | null): void {
		if (bounds == null) return;
		const band = stageBand(project);
		const halfWidth = band.halfWidth * 1.35;
		const whole = {
			minX: Math.min(band.centerX - halfWidth, bounds.minX),
			maxX: Math.max(band.centerX + halfWidth, bounds.maxX),
			minY: bounds.minY - 0.1,
			maxY: bounds.maxY + 0.05
		};
		const viewport = this.$viewport.get();
		if (viewport.width <= 1) return;
		const view = fitBounds(whole, viewport, canvasPadding);
		const scale = this.readableScale();
		if (view.scale >= scale) {
			// No closer than a platform of 28 px, which still shows all of it
			this.$camera.set((camera) => ({ ...camera, view: { ...view, scale: this.readableRange(view.scale) } }));
			return;
		}
		// A release far above its first note would shrink the bars to nothing: the first part of the track instead, its first notes in the upper third
		this.$camera.set((camera) => ({ ...camera, view: { scale, center: { x: band.centerX, y: bounds.minY - viewport.height / scale / 6 } } }));
	}

	/** Undo and redo pan to what they changed, like Figma, once the run for the restored revision arrives */
	private revealHistory(result: TSimulationResult | null): void {
		const pending = this.studio.$historyReveal.get();
		if (pending == null || result == null || result.revision < pending.revision) return;
		// Undo keeps the view: what it brought back may be off screen, like Figma's
		this.studio.$historyReveal.set(null);
	}

	/**
	 * A typed time or a step to the previous or next hit glides the marble there into view, with Follow on or off:
	 * the hit dots struck at that moment, or the focused marble between hits. Nothing moves when they are already in
	 * view or while playing, when only Follow moves the view. The bar on a note past what's built has framed where building
	 * stands, and the marble's fall there leads nowhere
	 */
	private revealPlayhead(): void {
		const result = this.result;
		if (result == null || this.studio.$playing.get() || this.$drag.get() != null) return;
		const target = this.studio.bar.$state.get().target;
		if (target != null && target.kind !== 'notes' && target.stage === 'pastBuilt') return;
		const time = this.studio.$playhead.get();
		const struck = struckAt(result.hits, time);
		const focus = struck.length ? undefined : (this.marbleFocus() ?? undefined);
		if (struck.length || focus != null) this.reveal(struck, { point: focus });
	}

	/** Handles the studio's pending reveal once the canvas can frame it */
	private revealPending(): void {
		const pending = this.studio.$reveal.get();
		if (pending == null || this.result == null || this.$viewport.get().width <= 1) return;
		this.studio.$reveal.set(null);
		const result = this.result;
		const alsoIds = pending.alsoIds ?? [];
		if (pending.isReadable === true) {
			this.reveal(pending.ids, { point: pending.point, isReadable: true, isWhole: pending.isWhole, isPattern: pending.isPattern, also: pending.also, alsoIds, shape: pending.shape });
			return;
		}
		const alsoPieces = boundsOfPieces(result.pieces.filter((piece) => alsoIds.includes(piece.pieceId)));
		const also = [...(pending.also ?? []), ...this.pointsOf(alsoIds), ...(alsoPieces != null ? [{ x: alsoPieces.minX, y: alsoPieces.minY }, { x: alsoPieces.maxX, y: alsoPieces.maxY }] : [])];
		this.reveal(pending.ids, { point: pending.point, isFramed: pending.isFramed, isZoomKept: pending.isZoomKept, isReadable: pending.isReadable, isWhole: pending.isWhole, also, shape: pending.shape });
	}

	/** Where hit keys' dots and marbles' releases are on the wall */
	private pointsOf(ids: readonly string[]): TVec2[] {
		const result = this.result;
		const points: TVec2[] = [];
		for (const id of ids) {
			const key = parseHitKey(id);
			const dot = key != null ? result?.hits.find((hit) => hit.marbleId === key.marbleId && hit.hitId === key.hitId)?.dot : null;
			if (dot != null) points.push(dot);
			const release = this.project?.marbles.find((marble) => marble.id === id)?.start;
			if (release != null) points.push(release.position);
		}
		return points;
	}

	/**
	 * Pans to pieces, hit dots and a point that are out of view, keeping the zoom unless they do not fit and `isZoomKept` is off.
	 * Hit keys reveal their dot. `also`, and a marble's start already in view, come into view with them when all of it fits
	 * at the zoom. `isReadable` sets the zoom as building does (`revealReadable`)
	 */
	private reveal(ids: string[], options: TRevealOptions = {}): void {
		const { point, isFramed = false, isZoomKept = false, isReadable = false, isWhole = false, isPattern = false, also = [], alsoIds = [], shape = [] } = options;
		const result = this.result;
		if (result == null) return;
		const points = this.pointsOf(ids);
		const margin = 0.03;
		// What's asked about itself, then with the point, such as where the hint sends the marble next
		const core = [boundsOfPieces(result.pieces.filter((piece) => ids.includes(piece.pieceId))), boundsOfPieces(shape), ...points.map((item) => boundsAround(item, margin))].reduce<TBounds | null>((union, item) => (item == null ? union : union == null ? item : unionBounds(union, item)), null);
		const bounds = point != null ? (core != null ? unionBounds(core, boundsAround(point, margin)) : boundsAround(point, margin)) : core;
		if (bounds == null) return;
		const viewport = this.$viewport.get();
		const camera = this.$camera.get();
		if (isFramed) {
			// A problem has to read: it comes close enough to see what is wrong, with some of the run around it
			const scale = fitsAt(bounds, PROBLEM_SCALE, viewport) ? PROBLEM_SCALE : fitBounds(bounds, viewport, canvasPadding).scale;
			if (Math.abs(camera.view.scale - scale) < scale * 0.02 && isInFrame(camera.view, viewport, bounds)) return;
			this.navigateTo({ scale, center: centerAt(bounds, scale) });
			return;
		}
		// Where a glide under way ends is what counts, or it would carry on past this
		const view = (this.isNavigating ? this.motion?.state.goal : null) ?? camera.view;
		const { scale } = camera.view;
		// A marble's start in view stays there when it can, so a pan along a new track never slides it under the corner group
		const starts = (this.project?.marbles ?? []).map((marble) => marble.start.position).filter((start) => isBoundsVisible(view, viewport, boundsAround(start, 0)));
		if (isReadable) {
			this.revealReadable(view, core ?? bounds, ids, alsoIds, also, starts, point, isWhole, isPattern, shape);
			return;
		}
		const withAlso = [...also, ...starts].reduce((union, item) => unionBounds(union, boundsAround(item, margin)), bounds);
		// In view means clear of the corner group and the bar, not merely on the canvas
		if (withAlso !== bounds && isInFrame(view, viewport, withAlso)) return;
		if (withAlso !== bounds && fitsAt(withAlso, scale, viewport)) {
			this.navigateTo({ scale, center: centerAt(withAlso, scale) });
			return;
		}
		if (isInFrame(view, viewport, bounds)) return;
		if (!fitsAt(bounds, scale, viewport) && !isZoomKept) {
			this.navigateTo(fitBounds(bounds, viewport, canvasPadding));
			return;
		}
		// At this zoom, what's asked about stays in view and the view leans toward the point as far as that allows
		this.navigateTo({ scale, center: centerAt(core != null ? leanToward(core, bounds, scale, viewport) : bounds, scale) });
	}

	/**
	 * Building's view (`buildingView`): `core` (the note, its piece and the hint) whole; the notes around it in `alsoIds`
	 * by their hit keys, each with the marble's path between it and the core, so the arcs the track comes from and the
	 * next pieces built keep a margin above and below; their pieces, releases and `also` after those. A whole selection
	 * too big to read whole opens on the stretch of it with the most parts; Zoom to Selection (⇧2) shows all of it
	 */
	private revealReadable(view: TView, core: TBounds, ids: readonly string[], alsoIds: readonly string[], also: readonly TVec2[], starts: readonly TVec2[], point: TVec2 | undefined, isWhole: boolean, isPattern: boolean, shape: readonly TResolvedPiece[] = []): void {
		const result = this.result;
		if (result == null) return;
		const hitOf = (key: string): THitResult | null => {
			const parsed = parseHitKey(key);
			return parsed == null ? null : (result.hits.find((hit) => hit.marbleId === parsed.marbleId && hit.hitId === parsed.hitId) ?? null);
		};
		const own = ids.map(hitOf).filter((hit) => hit != null);
		const from = Math.min(...own.map((hit) => hit.targetTime));
		const to = Math.max(...own.map((hit) => hit.targetTime));
		const notes = alsoIds.map(hitOf).filter((hit) => hit != null);
		// One note's dot and piece, and with a time span the marble's path between it and the nearer side
		const noteBounds = (hit: THitResult, start = 0, end = -1): TBounds => {
			const piece = result.pieces.find((item) => item.pieceId === hit.pieceId);
			const samples = result.marbles.find((marble) => marble.marbleId === hit.marbleId)?.samples ?? [];
			const path = end >= start ? boundsOf(samples.filter((sample) => sample.time >= start && sample.time <= end).map((sample) => sample.position)) : null;
			return [path, piece != null ? boundsOfPieces([piece]) : null, hit.dot != null ? boundsAround(hit.dot, 0.02) : null].reduce<TBounds>((union, item) => (item == null ? union : unionBounds(union, item)), boundsAround(hit.dot ?? piece?.position ?? { x: 0, y: 0 }, 0));
		};
		const earlier = notes.filter((hit) => own.length > 0 && hit.targetTime < from).sort((a, b) => b.targetTime - a.targetTime);
		const later = notes.filter((hit) => own.length > 0 && hit.targetTime > to).sort((a, b) => a.targetTime - b.targetTime);
		// Behind, each note first and then the arc from it, which may rise far above it and gives way to the next pieces
		const behind = earlier.flatMap((hit, index) => [noteBounds(hit), noteBounds(hit, hit.targetTime, earlier[index - 1]?.targetTime ?? from)]);
		const ahead = [...(point != null ? [boundsAround(point, 0.02)] : []), ...later.map((hit, index) => noteBounds(hit, later[index - 1]?.targetTime ?? to, hit.targetTime))];
		// Pieces, such as the Pattern of a note or the last piece before a note past what's built, and releases: after the notes
		const pieceIds = alsoIds.filter((id) => !notes.some((hit) => toHitKey(hit.marbleId, hit.hitId) === id));
		const pieces = boundsOfPieces(result.pieces.filter((piece) => pieceIds.includes(piece.pieceId)));
		const after = [...(pieces != null ? [pieces] : []), ...this.pointsOf(pieceIds).map((item) => boundsAround(item, 0.02)), ...also.map((item) => boundsAround(item, 0.02))];
		const readable = this.readableScale();
		const scales = { readable, least: (readable * LEAST_PLATFORM_PX) / READABLE_PLATFORM_PX };
		// Selected whole, each note and piece of it, so a selection too big to read whole opens on parts that show whole
		const parts = isWhole ? [...own.map((hit) => noteBounds(hit)), ...result.pieces.filter((piece) => ids.includes(piece.pieceId)).flatMap((piece) => boundsOfPieces([piece]) ?? [])] : undefined;
		// A Pattern is one thing: whole means its pieces with the marble's hops between them, which rise above the pieces.
		// One too big to read whole opens like any whole selection, on the stretch of it with the most pieces
		const first = own.find((hit) => hit.targetTime === from);
		const shown = isPattern && first != null ? unionBounds(core, noteBounds(first, from, to)) : core;
		const viewport = this.$viewport.get();
		const selection = this.studio.$selection.get().join();
		// A Pattern chosen by one of its pieces, on the wall, by Go to or from a problem, that is too big to read whole opens
		// on that piece rather than on the Pattern's start, so what was chosen is on screen; Zoom to Selection shows the rest
		const focus = isPattern && this.patternFocus?.selection === selection && !fitsAt(shown, scales.least, viewport) ? this.focusBounds(this.patternFocus.pieceIds, own, noteBounds) : null;
		const frame = focus != null ? { core: focus, behind: [], ahead: [], extra: parts ?? [], isWhole: false } : { core: shown, behind: [...behind, ...after], ahead, extra: starts.map((item) => boundsAround(item, 0.02)), isWhole, ...(parts != null ? { parts } : {}) };
		const next = buildingView(view, viewport, frame, scales);
		// Where it settles, no earlier or later piece shows cut at the top or bottom edge, a hint's ghost included, and
		// what it framed whole, the selection's parts and the ghost, stays clear of the corner group and the bar
		const target = next.view ?? view;
		const ghost = [...shape, ...(this.studio.patterns.$move.get()?.shape ?? [])].flatMap((piece) => boundsOfPieces([piece]) ?? []);
		const framed = [shown, ...(parts ?? []), ...ghost, ...(focus != null ? [focus] : [])].filter((item) => isInFrame(target, viewport, item));
		const kept = framed.length > 0 ? framed.reduce(unionBounds) : (focus ?? shown);
		const settled = uncutView(target, viewport, [...this.pieceBounds(result), ...ghost], kept);
		if (settled !== view) this.navigateTo(settled);
	}

	/** A live Pattern selected whole through some of its pieces, which its framing opens on */
	private patternFocus: { selection: string; pieceIds: string[] } | null = null;

	/** The chosen pieces with their notes' dots, or null when none of them is in the run */
	private focusBounds(pieceIds: readonly string[], own: readonly THitResult[], noteBounds: (hit: THitResult) => TBounds): TBounds | null {
		const pieces = boundsOfPieces((this.result?.pieces ?? []).filter((piece) => pieceIds.includes(piece.pieceId)));
		return own.filter((hit) => hit.pieceId != null && pieceIds.includes(hit.pieceId)).reduce<TBounds | null>((union, hit) => (union == null ? noteBounds(hit) : unionBounds(union, noteBounds(hit))), pieces);
	}

	private onWheel(event: WheelEvent, container: HTMLElement): void {
		event.preventDefault();
		const rect = container.getBoundingClientRect();
		const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
		// Line-based wheels report rows instead of pixels
		const unit = event.deltaMode === 1 ? 16 : 1;
		if (event.ctrlKey || event.metaKey) {
			// Pinch arrives as ctrl-wheel with small deltas; ⌘-scroll from a mouse wheel moves in larger steps
			const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.003));
			this.zoomBy(factor, anchor);
			return;
		}
		const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
		const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY;
		this.takeView();
		this.$camera.set((camera) => ({ ...camera, view: panBy(camera.view, -dx * unit, -dy * unit) }));
	}

	// MARK: - Pointer

	onPointerDown(event: React.PointerEvent<HTMLElement>): void {
		const point = localPoint(event);
		// A click places the piece itself; the hover what-if makes way for it
		this.clearHoverPreview();
		const tool = this.$tool.get();
		const isPan = event.button === 1 || tool === 'hand' || this.$spaceHeld.get();
		if (event.button !== 0 && event.button !== 1) return;
		event.currentTarget.setPointerCapture(event.pointerId);

		if (isPan) {
			this.takeView();
			this.$drag.set({ kind: 'pan', last: point });
			this.spacePanned = true;
			return;
		}
		const project = this.project;
		if (project == null) return;
		if (tool === 'path') {
			this.penDown(point);
			return;
		}

		const target = this.pickAt(point);
		if (this.$playNoteFor.get() != null) {
			this.finishPlayNote(target);
			return;
		}
		if (target != null && 'pieceId' in target) {
			const group = patternOfPiece(project, target.pieceId);
			if (group != null) {
				this.pressLivePiece(group, target.pieceId, target.kind, point, event.shiftKey);
				return;
			}
		}
		switch (target?.kind) {
			case 'rotate':
				this.startRotate(target.pieceId, point);
				return;
			case 'node':
			case 'nodeIn':
			case 'nodeOut':
				this.startNodeDrag(target.pieceId, target.index, target.kind === 'node' ? 'point' : target.kind === 'nodeIn' ? 'in' : 'out');
				return;
			case 'pathEnd':
			case 'pathBend': {
				const points = this.pathControls(target.pieceId);
				if (points == null) return;
				this.$drag.set({ kind: 'path', pieceId: target.pieceId, handle: target.kind === 'pathEnd' ? 'end' : 'bend', points, start: points, moved: false });
				return;
			}
			case 'release': {
				const release = project.marbles.find((marble) => marble.id === target.marbleId)?.start;
				if (release == null) return;
				const world = this.toWorld(point);
				const offset = { x: release.position.x - world.x, y: release.position.y - world.y };
				this.$drag.set({ kind: 'release', marbleId: target.marbleId, offset, position: release.position, moved: false });
				return;
			}
			case 'piece': {
				const selection = this.studio.$selection.get();
				// Like Figma, a click takes the whole Group; ⌘-click or a double click reaches the piece inside
				const plain = project.track.groups.filter((group) => !isPatternGroup(group)).find((group) => group.pieceIds.includes(target.pieceId));
				const now = performance.now();
				const isDeep = event.metaKey || (this.lastPiecePress?.id === target.pieceId && now - this.lastPiecePress.at < DOUBLE_PRESS_MS);
				this.lastPiecePress = { id: target.pieceId, at: now };
				const pressed = plain != null && !isDeep ? groupSelection(plain) : [target.pieceId];
				if (event.shiftKey) {
					const has = selection.includes(target.pieceId);
					this.studio.$selection.set(has ? selection.filter((id) => !pressed.includes(id)) : [...new Set([...selection, ...pressed])]);
					this.$drag.set({ kind: 'click', target, start: point });
					return;
				}
				if (isDeep ? plain != null || !selection.includes(target.pieceId) : !selection.includes(target.pieceId)) this.studio.$selection.set(pressed);
				this.startMove(target.pieceId, point);
				return;
			}
			case 'dot':
			case 'track':
				this.$drag.set({ kind: 'click', target, start: point });
				return;
		}
		const type = toolPieceType[tool];
		if (type != null) {
			this.startPlace(type, point);
			return;
		}
		if (tool === 'select') {
			const base = event.shiftKey ? this.studio.$selection.get() : [];
			this.$drag.set({ kind: 'marquee', from: point, to: point, base });
			return;
		}
		this.$drag.set({ kind: 'click', target: null, start: point });
	}

	private withLivePatterns(selection: string[]): string[] {
		const project = this.project;
		return project == null ? selection : withLivePatterns(project, selection);
	}

	private lastPiecePress: { id: string; at: number } | null = null;
	/** The live Pattern's piece last pressed, which Flatten leaves selected, as the whole Group's selection doesn't say */
	private lastLivePiece: string | null = null;

	/** A press on a live Pattern's piece selects its Group, as Blender's Array modifier has no pieces of its own to grab */
	private pressLivePiece(group: TPatternGroup, pieceId: string, kind: string, point: TVec2, isShift: boolean): void {
		this.lastLivePiece = pieceId;
		if (kind !== 'piece') {
			this.studio.patterns.tellLocked(group, pieceId);
			return;
		}
		const whole = groupSelection(group);
		const selection = this.studio.$selection.get();
		if (!isShift) this.studio.$selection.set(whole);
		else this.studio.$selection.set(selection.includes(whole[0] ?? '') ? selection.filter((id) => !whole.includes(id)) : [...new Set([...selection, ...whole])]);
		this.$drag.set({ kind: 'livePiece', group, pieceId, start: point });
	}

	onPointerMove(event: React.PointerEvent<HTMLElement>): void {
		const point = localPoint(event);
		const drag = this.$drag.get();
		const pen = this.$pen.get();
		if (pen != null && drag == null) {
			this.penMove(point, event.altKey);
			return;
		}
		if (drag == null) {
			const tool = this.$tool.get();
			const hover = this.$spaceHeld.get() || tool === 'hand' || tool === 'path' ? null : this.pickAt(point);
			if (!isSamePick(hover, this.$hover.get())) this.$hover.set(hover);
			this.updateHoverPreview(point, hover);
			return;
		}
		const project = this.project;
		switch (drag.kind) {
			case 'pan': {
				const dx = point.x - drag.last.x;
				const dy = point.y - drag.last.y;
				this.$camera.set((camera) => ({ ...camera, view: panBy(camera.view, dx, dy) }));
				this.$drag.set({ ...drag, last: point });
				return;
			}
			case 'rotate':
				this.moveRotate(drag, point, event.shiftKey);
				return;
			case 'move':
				this.moveMove(drag, point, event.altKey, event.shiftKey);
				return;
			case 'place':
				this.movePlace(drag, point, event.shiftKey);
				return;
			case 'node':
				this.moveNode(drag, point, event.altKey);
				return;
			case 'path': {
				const piece = this.result?.pieces.find((item) => item.pieceId === drag.pieceId);
				if (project == null || piece == null) return;
				const local = pathToLocal(piece, drag.start, this.toWorld(point));
				const points = drag.handle === 'end' ? withPathEnd(drag.start, local) : withPathBend(drag.start, local);
				this.$drag.set({ ...drag, points, moved: true });
				this.previewWhatIf(withPathPoints(project, drag.pieceId, points));
				return;
			}
			case 'release': {
				if (project == null) return;
				const world = this.toWorld(point);
				const position = { x: world.x + drag.offset.x, y: world.y + drag.offset.y };
				this.$drag.set({ ...drag, position, moved: true });
				this.previewWhatIf(withRelease(project, drag.marbleId, position));
				this.syncMarbles();
				return;
			}
			case 'marquee': {
				this.$drag.set({ ...drag, to: point });
				const ids = piecesInRect(rectFromPoints(drag.from, point), this.pickScene().pieces);
				this.studio.$selection.set(project != null ? withWholeGroups(project, [...new Set([...drag.base, ...ids])]) : [...new Set([...drag.base, ...ids])]);
				return;
			}
			case 'livePiece':
				if (drag.moved !== true && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 4) return;
				this.moveLivePattern(drag, point);
				return;
			case 'click': {
				// A placed hit's dot sits on its platform: pressing there and dragging still moves the platform
				const pieceId = drag.target?.kind === 'dot' ? this.placedPieceAt(drag.target.marbleId, drag.target.hitId) : null;
				if (pieceId == null || Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 4) return;
				const group = project != null ? patternOfPiece(project, pieceId) : null;
				if (group != null) {
					this.pressLivePiece(group, pieceId, 'piece', drag.start, false);
					return;
				}
				this.studio.$selection.set([pieceId]);
				this.startMove(pieceId, drag.start);
				return;
			}
		}
	}

	/** The unlocked platform playing a hit, if it has one */
	private placedPieceAt(marbleId: string, hitId: string): string | null {
		const id = this.result?.hits.find((hit) => hit.marbleId === marbleId && hit.hitId === hitId)?.pieceId ?? null;
		return id != null && !this.studio.$locked.get().includes(id) ? id : null;
	}

	onPointerUp(event: React.PointerEvent<HTMLElement>): void {
		const point = localPoint(event);
		const drag = this.$drag.get();
		if (this.$pen.get() != null && drag == null) {
			this.penUp();
			return;
		}
		this.$drag.set(null);
		if (drag == null) return;
		const project = this.project;
		switch (drag.kind) {
			case 'pan':
				return;
			case 'rotate': {
				if (project != null) this.commit(pieceAngleCommands(project, new Map([[drag.pieceId, drag.angle]])));
				this.studio.simulation.endPreview();
				return;
			}
			case 'move': {
				if (!drag.moved) {
					this.$override.set(null);
					this.playheadToPiece(drag.pieceId);
					return;
				}
				const move = drag.playsDrop === 'keeps' ? movedNote(drag, drag.current) : null;
				if (move != null) {
					// The preview stays up until the moved run lands, so the platform doesn't jump back in between
					void this.studio.simulation.moveDot(move).finally(() => {
						if (this.$drag.get() != null) return; // a newer drag owns the preview now
						this.$override.set(null);
						this.studio.simulation.endPreview();
					});
					return;
				}
				if (drag.candidate != null && this.commit([{ type: 'addPiece', piece: drag.candidate }]) && project != null) this.noticeOfDrop(project, drag);
				this.studio.simulation.endPreview();
				return;
			}
			case 'place': {
				const piece = drag.candidate;
				this.studio.simulation.endPreview();
				if (this.commit([{ type: 'addPiece', piece }])) {
					this.studio.$selection.set([piece.id]);
					this.$tool.set('select');
				}
				return;
			}
			case 'node': {
				if (drag.moved && drag.candidate != null) this.commit([{ type: 'addPiece', piece: drag.candidate }]);
				else this.$override.set(null);
				this.studio.simulation.endPreview();
				return;
			}
			case 'path': {
				if (drag.moved && project != null) {
					this.studio.execute([{ type: 'updatePiece', pieceId: drag.pieceId, patch: { path: { points: drag.points } } }]);
				}
				this.studio.simulation.endPreview();
				return;
			}
			case 'release': {
				const release = project?.marbles.find((marble) => marble.id === drag.marbleId)?.start;
				if (drag.moved && release != null) {
					this.studio.execute([{ type: 'updateMarble', marbleId: drag.marbleId, patch: { start: { ...release, position: drag.position } } }]);
				} else {
					this.studio.$selection.set([drag.marbleId]);
				}
				this.studio.simulation.endPreview();
				return;
			}
			case 'marquee': {
				const isClick = Math.hypot(point.x - drag.from.x, point.y - drag.from.y) < 3;
				if (isClick && !drag.base.length) this.studio.$selection.set([]);
				return;
			}
			case 'click': {
				const isClick = Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 4;
				if (!isClick) return;
				this.onClick(drag.target, point, event.shiftKey);
				return;
			}
			case 'livePiece': {
				const dot = drag.moved === true ? this.movedPatternDot(drag, point) : null;
				if (dot != null) void this.studio.patterns.endMove(drag.group, { dot });
				else this.studio.patterns.cancelMove();
				return;
			}
		}
	}

	/** How often a moved Pattern is asked again while the pointer moves, in milliseconds */
	private static readonly MOVE_ASK_MS = 120;
	private moveAskAt = 0;

	/**
	 * Dragging a live Pattern moves it whole: its pieces follow the pointer at once, and `propose` is asked, now and then,
	 * where it would really stand with the piece before sending the marble to its first note's new dot. Nothing changes until the release
	 */
	private moveLivePattern(drag: Extract<TTrackDrag, { kind: 'livePiece' }>, point: TVec2): void {
		const result = this.result;
		if (drag.moved !== true) this.$drag.set({ ...drag, moved: true });
		const dot = this.movedPatternDot(drag, point);
		if (result == null || dot == null) return;
		const offset = { x: this.toWorld(point).x - this.toWorld(drag.start).x, y: this.toWorld(point).y - this.toWorld(drag.start).y };
		const shifted = result.pieces.filter((piece) => drag.group.pieceIds.includes(piece.pieceId)).map((piece) => ({ ...piece, position: { x: piece.position.x + offset.x, y: piece.position.y + offset.y } }));
		this.studio.patterns.showMove(drag.group, shifted);
		const now = performance.now();
		if (now - this.moveAskAt < TrackCx.MOVE_ASK_MS) return;
		this.moveAskAt = now;
		void this.studio.patterns.askMove(drag.group, { dot });
	}

	/** Where the Pattern's first note's dot goes for the pointer at `point` */
	private movedPatternDot(drag: Extract<TTrackDrag, { kind: 'livePiece' }>, point: TVec2): TVec2 | null {
		const [first] = drag.group.pattern.hitIds;
		const dot = this.result?.hits.find((hit) => hit.marbleId === drag.group.marbleId && hit.hitId === first)?.dot;
		if (dot == null) return null;
		const [from, to] = [this.toWorld(drag.start), this.toWorld(point)];
		return { x: dot.x + to.x - from.x, y: dot.y + to.y - from.y };
	}

	onPointerLeave(): void {
		this.$marbleGhost.set(null);
		if (this.$drag.get() == null) this.$hover.set(null);
		this.clearHoverPreview();
		const pen = this.$pen.get();
		if (pen != null && !pen.isDragging) this.$pen.set({ ...pen, pointer: null });
	}

	private onClick(target: TPick | null, point: TVec2, shiftKey: boolean): void {
		const tool = this.$tool.get();
		if (target?.kind === 'dot') {
			const { marbleId, hitId } = target;
			const hit = this.result?.hits.find((item) => item.marbleId === marbleId && item.hitId === hitId);
			this.$hover.set(null);
			if (hit == null) return;
			if (this.isSceneryTool()) {
				this.addFollower(marbleId, hit.targetTime);
				return;
			}
			if (hit.status !== 'open') {
				const key = toHitKey(marbleId, hitId);
				const selection = this.studio.$selection.get();
				this.studio.$selection.set(!shiftKey ? [key] : selection.includes(key) ? selection.filter((item) => item !== key) : [...selection, key]);
				return;
			}
			this.clickOpenDot(hit, tool === 'platform');
			if (tool === 'platform') this.$tool.set('select');
			return;
		}
		if (target?.kind === 'track') {
			this.addFollower(target.marbleId, target.time);
			this.$hover.set(null);
			return;
		}
		if (target?.kind === 'piece' && !shiftKey) {
			this.studio.$selection.set([target.pieceId]);
			return;
		}
		if (target == null && tool === 'marble') {
			this.studio.addMarble(this.toWorld(point));
			this.$tool.set('select');
			return;
		}
		if (target == null) this.studio.$selection.set([]);
	}

	/**
	 * A click on an open note's dot selects it, so the bar is on it with its hint, or its rest when one comes first.
	 * With the Platform tool armed the piece is already chosen, so it's added at once.
	 */
	private clickOpenDot(hit: THitResult, isArmed: boolean): void {
		const project = this.project;
		const result = this.result;
		if (project == null || result == null) return;
		const action = dotClickAction(project, result, hit, this.longGapKeys(project).get(`${hit.marbleId}:${hit.hitId}`));
		if (isArmed && action.kind === 'preview') {
			this.placePlatform(hit);
			return;
		}
		const gap = action.kind === 'bridge' ? findLongGaps(project, hit.marbleId).find((item) => item.toHitId === hit.hitId) : null;
		this.studio.$selection.set(gap != null ? [toRangeKey(hit.marbleId, gap.from, gap.to)] : [toHitKey(hit.marbleId, hit.hitId)]);
	}

	/** What a pointer at `point` would act on, in canvas pixels */
	pickAt(point: TVec2): TPick | null {
		const found = pick(point, this.pickScene());
		// The armed piece's own ghost under the pointer isn't there to pick: a click goes to what lies below it
		const picked = found?.kind === 'piece' && this.project?.track.pieces.some((piece) => piece.id === found.pieceId) !== true ? null : found;
		if (picked != null || !this.isSceneryTool()) return picked;
		// Windmills can also start anywhere on a trajectory, not only at a hit
		return pickTrack(point, this.screenTrackPoints());
	}

	/** Piece type a click or Next places on a hit: always a platform, the only music piece */
	placementType(): string {
		return 'platform';
	}

	/** Whether a click at `time` on this marble's fall ties the armed piece to it, so the tooltip says what the click does */
	followsAt(marbleId: string, time: number): boolean {
		const hits = this.project?.marbles.find((marble) => marble.id === marbleId)?.hits ?? [];
		return anchorHit(hits, time) != null;
	}

	/** True for a scenery tool (windmill, bowl), which anchors its piece where the trajectory is clicked */
	isSceneryTool(): boolean {
		const type = toolPieceType[this.$tool.get()];
		return type != null && !isMusicalPiece(type);
	}

	/** Arms a tool; the path tool takes the piece it draws, a rail unless asked for a tunnel */
	armTool(tool: TTrackTool, pathType: TPathType = 'rail'): void {
		const pen = this.$pen.get();
		if (tool === 'path' && pathType !== this.$pathType.get()) {
			this.$pathType.set(pathType);
			// A path in progress takes the new type and the name that goes with it
			if (pen != null) {
				this.$pen.set({ ...pen, id: null });
				this.previewPen();
			}
		}
		this.$tool.set(tool);
		this.$libraryOpen.set(false);
	}

	// MARK: - Insert library

	/** A library item dragged out of the Insert popover, shown on the canvas while the pointer is over it */
	private insertDrag: TInsertDrag | null = null;

	/** A click on a library tile arms the tool that places it */
	armInsert(item: TInsertItem): void {
		// A Bowl goes where it catches the marble that plays last and has none; with none waiting it is placed by hand
		const bowlMarble = item === 'bowl' && this.project != null ? marblesWithoutBowl(this.project)[0] : undefined;
		if (bowlMarble != null) {
			this.$libraryOpen.set(false);
			void this.studio.assist.addBowl(bowlMarble);
			return;
		}
		const { tool, pathType } = insertTool(item);
		this.armTool(tool, pathType);
	}

	beginInsertDrag(item: TInsertItem): void {
		// Snap targets come from the run before the drop, like a move
		const dots = (this.result?.hits ?? []).flatMap((hit) =>
			hit.dot != null && hit.status === 'open' ? [{ marbleId: hit.marbleId, hitId: hit.hitId, dot: hit.dot, velocity: hit.velocity, screen: this.toScreen(hit.dot) }] : []
		);
		this.insertDrag = { item, piece: null, candidate: null, at: null, dots, tracks: this.screenTrackPoints() };
		this.$libraryOpen.set(false);
		this.$inserting.set(item);
	}

	/**
	 * Moves the dragged item to a client point. Over the wall a piece shows where it would land, with the
	 * snap, link and anchor rules of a move; ⌥ drops it free. Returns true when the canvas shows the piece.
	 */
	moveInsertDrag(client: TVec2, isFree: boolean): boolean {
		const drag = this.insertDrag;
		const project = this.project;
		const rect = this.container?.getBoundingClientRect();
		if (drag == null || project == null || rect == null) return false;
		const point = { x: client.x - rect.left, y: client.y - rect.top };
		const isOver = point.x >= 0 && point.y >= 0 && point.x <= rect.width && point.y <= rect.height;
		if (!isOver) {
			if (drag.candidate != null) {
				this.$override.set(null);
				this.studio.simulation.endPreview();
			}
			drag.candidate = null;
			drag.at = null;
			this.$insertSnap.set(null);
			return false;
		}
		const world = this.toWorld(point);
		drag.at = world;
		// A marble is no piece: its tile follows the pointer and the drop releases it there
		if (drag.item === 'marble') return false;
		const pose = { position: world, angle: 0 };
		// Rails and tunnels get their default run as an explicit path, so switching the type keeps the shape
		const path = isPathPieceType(drag.item) ? { points: resolvePiecePath(drag.item, undefined).map((item) => ({ ...item })) } : undefined;
		const piece = drag.piece ?? createFreePiece(drag.item, pose, project.track.pieces, path);
		drag.piece = piece;
		const snap = !isFree && this.studio.$snapping.get() ? this.findSnap(piece, pose, drag) : null;
		// A marble has one Bowl: dropped on its fall, the marble's own Bowl moves there
		const snapped = withSnap(project, piece, pose, snap);
		const candidate = layoutOf(snapped.type ?? '') === 'catcher' && tieOf(snapped) != null ? asMarbleBowl(project, snapped, snap?.kind === 'anchor' ? this.velocityAt(snap.marbleId, snap.time) : null) : snapped;
		const radius = this.marbleRadius(snap?.marbleId);
		this.$override.set(snap?.kind === 'link' ? displayPiece(candidate, { pose, dot: snap.dot, velocity: snap.velocity }, radius) : displayPiece(candidate, { pose }, radius));
		this.$insertSnap.set({ position: world, snap });
		drag.candidate = candidate;
		this.previewWhatIf(withPiece(project, candidate));
		return true;
	}

	/** Drops the dragged item where the pointer is over the wall, or cancels it */
	endInsertDrag(isDrop: boolean): void {
		const drag = this.insertDrag;
		this.insertDrag = null;
		this.$inserting.set(null);
		this.$insertSnap.set(null);
		if (drag == null) return;
		const candidate = drag.candidate;
		this.studio.simulation.endPreview();
		if (isDrop && drag.item === 'marble' && drag.at != null) {
			this.studio.addMarble(drag.at);
			this.$tool.set('select');
			return;
		}
		if (!isDrop || candidate == null) {
			this.$override.set(null);
			return;
		}
		if (this.commit([{ type: 'addPiece', piece: candidate }])) {
			this.studio.$selection.set([candidate.id]);
			this.$tool.set('select');
		}
	}

	private screenTracks: TScreenTrack[] | null = null;

	/** Trajectory points in screen space, thinned to about one per 8 ms, cached until the view changes */
	screenTrackPoints(): TScreenTrack[] {
		if (this.screenTracks != null) return this.screenTracks;
		const result = this.result;
		this.screenTracks = (result?.marbles ?? []).map((track) => {
			const points: TVec2[] = [];
			const times: number[] = [];
			track.samples.forEach((sample, index) => {
				if (index % 2 !== 0) return;
				points.push(this.toScreen(sample.position));
				times.push(sample.time);
			});
			return { marbleId: track.marbleId, points, times };
		});
		return this.screenTracks;
	}

	/** The marble's velocity at `time` on the shown run, or null */
	private velocityAt(marbleId: string, time: number): TVec2 | null {
		const project = this.project;
		const samples = this.result?.marbles.find((track) => track.marbleId === marbleId)?.samples ?? [];
		return project != null ? (trajectoryAt(samples, time, gravityOf(project))?.velocity ?? null) : null;
	}

	/** Adds a scenery piece the marble meets at `time`, chosen by clicking its trajectory or a dot */
	private addFollower(marbleId: string, time: number): void {
		const made = this.followerFor(marbleId, time);
		this.clearHoverPreview();
		if (made == null) return;
		const { piece } = made;
		if (!this.studio.execute([{ type: 'addPiece', piece }])) return;
		this.studio.$selection.set([piece.id]);
		this.$tool.set('select');
		if (!this.studio.$playing.get()) this.studio.$playhead.set(time);
	}

	/**
	 * The scenery piece the armed tool adds where the marble is at `time`. A windmill sits beside the fall, its arms
	 * clear of every marble's path, so adding one keeps the run; dragging it into the path afterward makes the marble
	 * turn it. Generated rail paths are laid out against the marble, since they hold it. With no hit to follow, such as on
	 * a marble without hits, the piece stays untied where it is put.
	 */
	private followerFor(marbleId: string, time: number): { piece: TPiece; pose: TPose | null } | null {
		const project = this.project;
		// The run without the armed piece's own what-if, in which a Bowl has already stopped the marble
		const result = this.studio.simulation.isPreviewing ? (this.whatIfBase ?? this.result) : this.result;
		const type = toolPieceType[this.$tool.get()] ?? 'windmill';
		const samples = result?.marbles.find((track) => track.marbleId === marbleId)?.samples ?? [];
		const at = project != null ? trajectoryAt(samples, time, gravityOf(project)) : null;
		if (project == null || result == null || at == null) return null;
		if (layoutOf(type) === 'rotor') {
			const free = createFreePiece(type, { position: at.position, angle: 0 }, project.track.pieces);
			const params = resolvePieceParams(type, free.params ?? {});
			const reach = (params['hubRadius'] ?? 0) + (params['bladeLength'] ?? 0);
			const position = clearRotorPosition(project, result, at, reach, marbleId);
			const pose = { position, angle: 0 };
			// Before the marble's first hit the piece follows the marble from its release, counted back from that hit
			const piece = asAnchored(project, free, pose, marbleId, time, at.position);
			return { piece: piece ?? asFree(free, pose), pose };
		}
		const [isOk, , follower] = followerAt(project, marbleId, type, time, at.position, at.velocity);
		if (isOk) return { piece: follower, pose: null };
		// Laid out against the marble the way a follower is
		const free = createFreePiece(type, { position: at.position, angle: 0 }, project.track.pieces);
		const met = displayPiece(free, { pose: { position: at.position, angle: 0 }, dot: at.position, velocity: at.velocity }, this.marbleRadius(marbleId));
		const pose = { position: met.position, angle: met.angle };
		const piece = asAnchored(project, free, pose, marbleId, time, at.position);
		return { piece: piece ?? asFree(free, pose), pose };
	}

	// MARK: - What-if

	/** The run before the latest what-if started, which the "Breaks 86 hits" count compares the preview with */
	private whatIfBase: TSimulationResult | null = null;
	/** The piece an armed tool would add under the pointer, simulated as a what-if before the click */
	private hoverPreview: { key: string; pieceId: string } | null = null;
	/** Screen point of the hover what-if, where its count shows */
	readonly $hoverPreview = createState<{ position: TVec2; label: string | null } | null>(null);
	/** Screen point of the marble the armed Marble tool would release, like Blender's Add at the cursor */
	readonly $marbleGhost = createState<TVec2 | null>(null);

	/** Simulates `project` as a what-if in place of the run, remembering the run it is compared with */
	private previewWhatIf(project: TProject, move: { marbleId: string; hitId: string; dot: TVec2 } | null = null): void {
		const simulation = this.studio.simulation;
		if (!simulation.isPreviewing) this.whatIfBase = simulation.isCurrent ? this.result : null;
		simulation.startPreview(project, move);
	}

	/**
	 * How many hits the shown what-if breaks compared with the run before it, or null while there is no what-if
	 * or its run has not arrived yet
	 */
	whatIfBreaks(result: TSimulationResult | null = this.result): number | null {
		const base = this.whatIfBase;
		if (!this.studio.simulation.isPreviewing || base == null || result == null || result === base) return null;
		return newlyBroken(base.hits, result.hits).length;
	}

	/**
	 * While an armed Windmill hovers over a trajectory or a dot, or the Platform tool over a
	 * trajectory, shows the piece a click would add and the run with it, like a drag's what-if
	 */
	private updateHoverPreview(point: TVec2, hover: TPick | null): void {
		const project = this.project;
		const result = this.result;
		const tool = this.$tool.get();
		this.$marbleGhost.set(tool === 'marble' && hover == null ? point : null);
		if (project == null || result == null || this.$pen.get() != null) {
			this.clearHoverPreview();
			return;
		}
		if (this.isSceneryTool() && (hover?.kind === 'track' || hover?.kind === 'dot')) {
			const time = hover.kind === 'track' ? hover.time : result.hits.find((hit) => hit.marbleId === hover.marbleId && hit.hitId === hover.hitId)?.targetTime;
			if (time == null) return this.clearHoverPreview();
			const key = `${tool}:${hover.marbleId}:${time.toFixed(3)}`;
			if (key === this.hoverPreview?.key) return;
			const made = this.followerFor(hover.marbleId, time);
			if (made == null) return this.clearHoverPreview();
			const marble = project.marbles.find((item) => item.id === hover.marbleId)?.name ?? 'Marble';
			this.showHoverPreview(key, made.piece, made.pose, hover.kind === 'track' ? hover.position : point, hover.kind === 'dot' ? `Moves with ${marble} at ${formatTime(time)}` : null);
			return;
		}
		const placed = toolPieceType[tool];
		if (placed != null && hover == null) {
			// The armed piece follows the pointer over the wall; near a trajectory a click changes the run, so the what-if runs there
			const pose = { position: this.toWorld(point), angle: 0 };
			const key = `${placed}:${Math.round(point.x)}:${Math.round(point.y)}`;
			if (key === this.hoverPreview?.key) return;
			const halfLength = ((resolvePieceParams(placed, {})['length'] ?? 0.09) / 2) * this.$camera.get().view.scale;
			const isNearRun = pickTrack(point, this.screenTrackPoints(), Math.max(TRACK_PICK_RADIUS, halfLength + 6)) != null;
			this.showHoverPreview(key, createFreePiece(placed, pose, project.track.pieces), pose, point, null, isNearRun);
			return;
		}
		this.clearHoverPreview();
	}

	private showHoverPreview(key: string, piece: TPiece, pose: TPose | null, position: TVec2, label: string | null, isWhatIf = true): void {
		const project = this.project;
		if (project == null) return;
		this.hoverPreview = { key, pieceId: piece.id };
		const marbleId = tieOf(piece)?.marbleId;
		this.$override.set(pose != null ? displayPiece(piece, { pose }, this.marbleRadius(marbleId)) : null);
		this.$hoverPreview.set({ position, label });
		if (isWhatIf) this.previewWhatIf(withPiece(project, piece));
		else this.studio.simulation.endPreview();
	}

	private clearHoverPreview(): void {
		if (this.hoverPreview == null) return;
		this.hoverPreview = null;
		this.$hoverPreview.set(null);
		if (this.$drag.get() == null) this.$override.set(null);
		this.studio.simulation.endPreview();
	}

	private longGapCache: { project: TProject; keys: Map<string, { fromHitId: string; duration: number }> } | null = null;

	/** Unbridged long gaps keyed by `marbleId:toHitId` */
	longGapKeys(project: TProject): Map<string, { fromHitId: string; duration: number }> {
		if (this.longGapCache?.project === project) return this.longGapCache.keys;
		const keys = new Map<string, { fromHitId: string; duration: number }>();
		for (const marble of project.marbles) {
			for (const gap of findLongGaps(project, marble.id)) {
				if (gap.bridgedBy == null) keys.set(`${marble.id}:${gap.toHitId}`, { fromHitId: gap.fromHitId, duration: gap.duration });
			}
		}
		this.longGapCache = { project, keys };
		return keys;
	}

	/** Piece selected by an assist, such as Next, whose pose arrives with the next run */
	private placedId: string | null = null;

	/** Pans to a piece an assist just placed once the run shows where it is, like Figma scrolling to a new layer */
	private revealPlaced(): void {
		const id = this.placedId;
		const piece = id != null ? this.result?.pieces.find((item) => item.pieceId === id) : undefined;
		if (piece == null || this.$drag.get() != null) return;
		this.placedId = null;
		this.revealNextStep(piece.contactPoint ?? piece.position);
	}

	/** A click on a piece on the wall moves the playhead to its hit, unless playing. Nothing else selecting does */
	private playheadToPiece(pieceId: string): void {
		const linked = this.project != null && !this.studio.$playing.get() ? linkedPieces(this.project).find((item) => item.piece.id === pieceId) : undefined;
		if (linked != null) this.studio.$playhead.set(linked.time + (linked.piece.params['entryDelay'] ?? 0));
	}

	private followSelection(selection: string[]): void {
		const only = selection.length === 1 ? selection[0] : undefined;
		this.placedId = only != null && this.result?.pieces.some((piece) => piece.pieceId === only) !== true ? only : null;
		if (this.studio.$playing.get()) return;
		if (selection.length > 1) {
			this.revealGroup(selection);
			return;
		}
		const project = this.project;
		if (selection.length !== 1 || project == null) return;
		// A run of the track before the last edit says where things were
		if (this.result?.revision !== project.revision) return;
		// Selecting in the timeline or the layers pans to it when it is off screen, like Final Cut's viewer
		const hitKey = parseHitKey(only ?? '');
		const hit = hitKey != null ? this.result?.hits.find((item) => item.marbleId === hitKey.marbleId && item.hitId === hitKey.hitId) : undefined;
		const piece = this.result?.pieces.find((item) => item.pieceId === only);
		this.revealPoint(hit?.dot ?? piece?.contactPoint ?? piece?.position ?? null, 0, 0);
	}

	/** A Group chosen in the timeline or Layers comes into view when none of its pieces is on screen */
	private revealGroup(selection: string[]): void {
		const chosen = new Set(selection);
		const points = (this.result?.pieces ?? []).filter((piece) => chosen.has(piece.pieceId)).map((piece) => piece.contactPoint ?? piece.position);
		if (!points.length) return;
		const camera = this.$camera.get();
		const viewport = this.$viewport.get();
		if (points.some((point) => isBoundsVisible(camera.view, viewport, { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y }, 0))) return;
		this.navigateTo({ ...camera.view, center: { x: points.reduce((sum, point) => sum + point.x, 0) / points.length, y: points.reduce((sum, point) => sum + point.y, 0) / points.length } });
	}

	// MARK: - Moving, placing and turning

	private piece(pieceId: string): TPiece | undefined {
		return this.project?.track.pieces.find((item) => item.id === pieceId);
	}

	private marbleRadius(marbleId?: string): number | undefined {
		return this.result?.marbles.find((track) => marbleId == null || track.marbleId === marbleId)?.radius;
	}

	/** Applies an edit and keeps the shown override until the run for it arrives */
	private commit(commands: Parameters<StudioCx['execute']>[0]): boolean {
		if (!commands.length || !this.studio.execute(commands)) {
			this.$override.set(null);
			return false;
		}
		if (this.$override.get() != null) this.settleRevision = this.project?.revision ?? null;
		return true;
	}

	private startMove(pieceId: string, point: TVec2): void {
		const piece = this.piece(pieceId);
		const resolved = this.result?.pieces.find((piece) => piece.pieceId === pieceId);
		if (piece == null || this.studio.$locked.get().includes(pieceId)) return;
		const pose = piecePose(piece, resolved, this.marbleRadius(tieOf(piece)?.marbleId));
		if (pose == null) {
			this.$drag.set({ kind: 'click', target: { kind: 'piece', pieceId }, start: point });
			return;
		}
		// Snap targets come from the run before the drag, since the dragged piece changes the run after it
		const dots = (this.result?.hits ?? []).flatMap((hit) =>
			hit.dot != null && (hit.status === 'open' || hit.pieceId === pieceId)
				? [{ marbleId: hit.marbleId, hitId: hit.hitId, dot: hit.dot, velocity: hit.velocity, screen: this.toScreen(hit.dot) }]
				: []
		);
		const link = tieOf(piece);
		const plays = link != null && soundsHit(piece.type ?? '', link) ? { marbleId: link.marbleId, hitId: link.hitId, dot: this.result?.hits.find((hit) => hit.marbleId === link.marbleId && hit.hitId === link.hitId)?.dot ?? null } : null;
		this.$drag.set({
			kind: 'move',
			pieceId,
			start: point,
			startWorld: this.toWorld(point),
			pose,
			current: pose,
			snap: null,
			candidate: null,
			moved: false,
			dots,
			tracks: this.screenTrackPoints(),
			plays,
			playsDrop: null,
			origin: resolved ?? null
		});
	}

	private moveMove(drag: TMoveDrag, point: TVec2, isFree: boolean, isAxis: boolean): void {
		const project = this.project;
		const piece = this.piece(drag.pieceId);
		if (project == null || piece == null) return;
		if (!drag.moved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 3) return;
		const world = this.toWorld(point);
		let dx = world.x - drag.startWorld.x;
		let dy = world.y - drag.startWorld.y;
		// Shift keeps the move on one axis, like Figma
		if (isAxis) {
			if (Math.abs(dx) > Math.abs(dy)) dy = 0;
			else dx = 0;
		}
		const pose = { position: { x: drag.pose.position.x + dx, y: drag.pose.position.y + dy }, angle: drag.pose.angle };
		const found = !isFree && this.studio.$snapping.get() ? this.findSnap(piece, pose, drag) : null;
		const reach = Math.max(KEEP_PLAYS_REACH, 120 / this.$camera.get().view.scale);
		const drop = drag.plays != null ? playsDrop(drag.plays, drag.pose.position, pose.position, found, { isFree, reach }) : null;
		// A platform near its note keeps playing it, wherever a trajectory runs past
		const snap = drop === 'keeps' ? null : found;
		const radius = this.marbleRadius(snap?.marbleId ?? drag.plays?.marbleId);
		// Near its note the platform stays linked and the platform before it sends the marble to the new spot
		const candidate = drop === 'keeps' ? piece : withSnap(project, piece, pose, snap);
		const display = snap?.kind === 'link' ? displayPiece(candidate, { pose, dot: snap.dot, velocity: snap.velocity }, radius) : displayPiece(candidate, { pose }, radius);
		this.$override.set(display);
		this.$drag.set({ ...drag, current: pose, snap, candidate, moved: true, playsDrop: drop });
		this.previewWhatIf(withPiece(project, candidate), drop === 'keeps' ? movedNote(drag, pose) : null);
	}

	/** A drop that changed which note a platform plays says so, with Undo */
	private noticeOfDrop(project: TProject, drag: TMoveDrag): void {
		const name = project.track.pieces.find((piece) => piece.id === drag.pieceId)?.name ?? 'The platform';
		if (drag.plays != null && drag.playsDrop === 'frees') this.studio.notifyEdit(`${name} no longer plays ${noteLabel(project, drag.plays.marbleId, drag.plays.hitId)}`);
		else if (drag.playsDrop === 'otherNote' && drag.snap?.kind === 'link') this.studio.notifyEdit(`${name} now plays ${noteLabel(project, drag.snap.marbleId, drag.snap.hitId)}`);
	}

	/**
	 * A hit dot the piece would link to, else a trajectory moment it would anchor to. Platforms link to a dot
	 * near their bar; any piece anchors near a trajectory, a moment ahead of where it touches it.
	 */
	private findSnap(piece: TPiece, pose: TPose, drag: { dots: TSnapDot[]; tracks: TScreenTrack[] }): TSnap | null {
		const project = this.project;
		const result = this.result;
		if (project == null || result == null) return null;
		const type = piece.type ?? 'platform';
		const scale = this.$camera.get().view.scale;
		const center = this.toScreen(pose.position);
		const halfLength = ((piece.params['length'] ?? 0.09) / 2) * scale;
		if (canLink(piece) && layoutOf(type) === 'box') {
			const tangent = { x: Math.cos(pose.angle) * halfLength, y: -Math.sin(pose.angle) * halfLength };
			const a = { x: center.x - tangent.x, y: center.y - tangent.y };
			const b = { x: center.x + tangent.x, y: center.y + tangent.y };
			const reach = Math.max(14, (this.marbleRadius() ?? 0.012) * scale + 10);
			let best: TSnapDot | null = null;
			let bestDistance = reach;
			for (const dot of drag.dots) {
				const distance = distanceToSegment(dot.screen, a, b);
				if (distance <= bestDistance) {
					best = dot;
					bestDistance = distance;
				}
			}
			if (best != null) return { kind: 'link', marbleId: best.marbleId, hitId: best.hitId, dot: best.dot, velocity: best.velocity };
		}
		// A windmill meets the marble with its blades, so it anchors wherever its blade circle crosses a trajectory
		const params = resolvePieceParams(type, piece.params ?? {});
		const bladeReach = layoutOf(type) === 'rotor' ? ((params['bladeLength'] ?? 0) + (params['hubRadius'] ?? 0)) * scale : 0;
		const reach = Math.max(14, Math.min(halfLength, 40), bladeReach);
		// A bar also anchors where either end crosses the trajectory, so long platforms at a close zoom snap too
		const tangent = { x: Math.cos(pose.angle) * halfLength, y: -Math.sin(pose.angle) * halfLength };
		const probes = layoutOf(type) === 'box' ? [center, { x: center.x - tangent.x, y: center.y - tangent.y }, { x: center.x + tangent.x, y: center.y + tangent.y }] : [center];
		let near: TPick | null = null;
		let nearDistance = Number.POSITIVE_INFINITY;
		for (const probe of probes) {
			const found = pickTrack(probe, drag.tracks, probe === center ? reach : TRACK_PICK_RADIUS);
			const distance = found?.kind === 'track' ? Math.hypot(found.position.x - probe.x, found.position.y - probe.y) : Number.POSITIVE_INFINITY;
			if (distance < nearDistance) {
				near = found;
				nearDistance = distance;
			}
		}
		if (near?.kind !== 'track') return null;
		const time = near.time - ANCHOR_LEAD;
		const track = result.marbles.find((item) => item.marbleId === near.marbleId);
		const at = track != null ? trajectoryAt(track.samples, time, gravityOf(project)) : null;
		if (at == null) return null;
		// Anchoring needs a hit of the marble to count the moment from
		return asAnchored(project, piece, pose, near.marbleId, time, at.position) != null ? { kind: 'anchor', marbleId: near.marbleId, time, marble: at.position } : null;
	}

	private startPlace(type: string, point: TVec2): void {
		const project = this.project;
		if (project == null) return;
		const at = this.toWorld(point);
		// Tunnels start level and windmills upright; a platform starts level until dragged
		const pose = { position: at, angle: 0 };
		const candidate = createFreePiece(type, pose, project.track.pieces);
		this.$override.set(displayPiece(candidate, { pose }, this.marbleRadius()));
		this.$drag.set({ kind: 'place', type, start: point, at, angle: 0, candidate, moved: false });
		this.previewWhatIf(withPiece(project, candidate));
	}

	private movePlace(drag: TPlaceDrag, point: TVec2, isSnap: boolean): void {
		const project = this.project;
		if (project == null) return;
		const dx = point.x - drag.start.x;
		const dy = point.y - drag.start.y;
		if (!drag.moved && Math.hypot(dx, dy) < 6) return;
		// Dragging orients the piece along the drag; Shift snaps to 15° like Figma's rotation snapping
		let angle = Math.atan2(-dy, dx);
		if (layoutOf(drag.type) === 'box') angle = normalizeSurfaceAngle(angle);
		if (isSnap) angle = snapAngle(angle, 15);
		const pose = { position: drag.at, angle };
		const candidate: TPiece = { ...drag.candidate, angle, place: { kind: 'free', position: drag.at } };
		this.$override.set(displayPiece(candidate, { pose }, this.marbleRadius()));
		this.$drag.set({ ...drag, angle, candidate, moved: true });
		this.previewWhatIf(withPiece(project, candidate));
	}

	private startRotate(pieceId: string, point: TVec2): void {
		const piece = this.piece(pieceId);
		const resolvedPiece = this.displayPieces().find((item) => item.pieceId === pieceId);
		if (piece == null || resolvedPiece == null) return;
		const startAngle = pieceAngle(piece);
		const { pivot } = this.screenGrip(resolvedPiece);
		const drag: TRotationDrag = { startAngle, startPointer: screenAngle(pivot, point) };
		this.$drag.set({ kind: 'rotate', pieceId, pivot, pivotWorld: rotationGrip(resolvedPiece).pivot, drag, angle: startAngle, startAngle, pointer: point, base: resolvedPiece });
	}

	private moveRotate(drag: TRotateDrag, point: TVec2, isSnap: boolean): void {
		const project = this.project;
		const piece = this.piece(drag.pieceId);
		if (project == null || piece == null) return;
		const angle = dragRotation(drag.drag, drag.pivot, point, isSnap);
		const position = freePosition(piece);
		const display =
			position != null
				? displayPiece(piece, { pose: { position, angle } }, this.marbleRadius())
				: rotateResolved(drag.base, drag.pivotWorld, angle - drag.startAngle);
		this.$override.set(display);
		this.$drag.set({ ...drag, angle, pointer: point });
		this.previewWhatIf(withPieceAngles(project, new Map([[drag.pieceId, angle]])));
	}

	private startNodeDrag(pieceId: string, index: number, handle: 'point' | 'in' | 'out'): void {
		const frame = this.railFrame(pieceId);
		if (frame == null) return;
		this.$drag.set({ kind: 'node', pieceId, index, handle, start: frame.nodes, nodes: frame.nodes, base: frame.base, candidate: null, moved: false });
	}

	private moveNode(drag: TNodeDrag, point: TVec2, isBroken: boolean): void {
		const project = this.project;
		const piece = this.piece(drag.pieceId);
		const node = drag.start[drag.index];
		if (project == null || piece == null || node == null) return;
		const world = this.toWorld(point);
		const cos = Math.cos(drag.base.angle);
		const sin = Math.sin(drag.base.angle);
		const dx = world.x - drag.base.position.x;
		const dy = world.y - drag.base.position.y;
		const local = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
		// ⌥ breaks the handle symmetry, like Figma
		const nodes =
			drag.handle === 'point'
				? withNodePoint(drag.start, drag.index, local)
				: withNodeHandle(drag.start, drag.index, drag.handle, { x: local.x - node.point.x, y: local.y - node.point.y }, !isBroken);
		const { nodes: rebased, shift } = rebaseNodes(nodes);
		const move = { x: shift.x * cos - shift.y * sin, y: shift.x * sin + shift.y * cos };
		const base = { position: { x: drag.base.position.x + move.x, y: drag.base.position.y + move.y }, angle: drag.base.angle };
		const link = tieOf(piece);
		const place: TPlace = link == null ? { kind: 'free', position: base.position } : link.kind === 'follows' && link.offset != null ? { ...link, offset: { x: link.offset.x + move.x, y: link.offset.y + move.y } } : link;
		const candidate: TPiece = { ...piece, path: railPath(rebased), place, angle: link == null ? base.angle : piece.angle };
		this.$override.set(displayPiece(candidate, { pose: base }, this.marbleRadius(link?.marbleId)));
		this.$drag.set({ ...drag, nodes, candidate, moved: true });
		this.previewWhatIf(withPiece(project, candidate));
	}

	// MARK: - Path tool

	private penDown(point: TVec2): void {
		const world = this.toWorld(point);
		const pen = this.$pen.get();
		if (pen == null) {
			this.$pen.set({ id: null, nodes: [{ point: world }], pointer: world, isDragging: true, downAt: point, tracks: this.screenTrackPoints() });
			return;
		}
		const first = pen.nodes[0];
		const last = pen.nodes[pen.nodes.length - 1];
		const isNear = (node: TPathNode | undefined): boolean => node != null && Math.hypot(this.toScreen(node.point).x - point.x, this.toScreen(node.point).y - point.y) <= 8;
		// Clicking the first or the last point finishes the rail
		if (pen.nodes.length >= 2 && (isNear(first) || isNear(last))) {
			this.finishPen();
			return;
		}
		this.$pen.set({ ...pen, nodes: [...pen.nodes, { point: world }], pointer: world, isDragging: true, downAt: point });
		this.previewPen();
	}

	private penMove(point: TVec2, isBroken: boolean): void {
		const pen = this.$pen.get();
		if (pen == null) return;
		const world = this.toWorld(point);
		if (!pen.isDragging) {
			this.$pen.set({ ...pen, pointer: world });
			this.previewPen();
			return;
		}
		if (Math.hypot(point.x - pen.downAt.x, point.y - pen.downAt.y) < 3) return;
		// Dragging from a new point pulls out its handles; ⌥ moves only the outgoing one
		const last = pen.nodes[pen.nodes.length - 1] as TPathNode;
		const out = { x: world.x - last.point.x, y: world.y - last.point.y };
		const node: TPathNode = { point: last.point, out, in: isBroken ? last.in : { x: -out.x, y: -out.y } };
		this.$pen.set({ ...pen, nodes: [...pen.nodes.slice(0, -1), node], pointer: world });
		this.previewPen();
	}

	private penUp(): void {
		const pen = this.$pen.get();
		if (pen != null) this.$pen.set({ ...pen, isDragging: false });
	}

	/** The rail in progress as an piece: placed nodes, plus the pointer as the next point while moving */
	private penPiece(pen: TPen, withPointer: boolean): TPiece | null {
		const project = this.project;
		const nodes = withPointer && pen.pointer != null && !pen.isDragging ? [...pen.nodes, { point: pen.pointer }] : pen.nodes;
		const first = nodes[0];
		if (project == null || first == null || nodes.length < 2) return null;
		const local = nodes.map((node) => ({ ...node, point: { x: node.point.x - first.point.x, y: node.point.y - first.point.y } }));
		const piece = createFreePiece(this.$pathType.get(), { position: first.point, angle: 0 }, project.track.pieces, railPath(local));
		return pen.id != null ? { ...piece, id: pen.id.id, name: pen.id.name } : piece;
	}

	private previewPen(): void {
		const project = this.project;
		let pen = this.$pen.get();
		if (project == null || pen == null) return;
		const piece = this.penPiece(pen, true);
		if (piece == null) return;
		if (pen.id == null) {
			pen = { ...pen, id: { id: piece.id, name: piece.name ?? 'Rail' } };
			this.$pen.set(pen);
		}
		const position = freePosition(piece);
		if (position != null) this.$override.set(displayPiece(piece, { pose: { position, angle: piece.angle } }, this.marbleRadius()));
		this.previewWhatIf(withPiece(project, piece));
	}

	/** Return, or a click on the first or last point: adds the rail, anchored when it starts on a trajectory */
	finishPen(): void {
		const pen = this.$pen.get();
		const project = this.project;
		this.$pen.set(null);
		this.studio.simulation.endPreview();
		const piece = pen != null ? this.penPiece(pen, false) : null;
		const position = freePosition(piece);
		if (project == null || piece == null || position == null || pen == null) {
			this.$override.set(null);
			return;
		}
		let rail = piece;
		const start = this.toScreen(position);
		const near = this.studio.$snapping.get() ? pickTrack(start, pen.tracks, 12) : null;
		if (near?.kind === 'track') {
			const time = near.time - ANCHOR_LEAD;
			const track = this.result?.marbles.find((item) => item.marbleId === near.marbleId);
			const at = track != null ? trajectoryAt(track.samples, time, gravityOf(project)) : null;
			if (at != null) rail = asAnchored(project, piece, { position, angle: piece.angle }, near.marbleId, time, at.position) ?? piece;
		}
		if (this.commit([{ type: 'addPiece', piece: rail }])) {
			this.studio.$selection.set([rail.id]);
			this.$tool.set('select');
		}
	}

	cancelPen(): void {
		if (this.$pen.get() == null) return;
		this.$pen.set(null);
		this.$override.set(null);
		this.studio.simulation.endPreview();
	}

	private undoPenPoint(): void {
		const pen = this.$pen.get();
		if (pen == null) return;
		if (pen.nodes.length <= 1) {
			this.cancelPen();
			return;
		}
		this.$pen.set({ ...pen, nodes: pen.nodes.slice(0, -1) });
		this.previewPen();
	}

	// MARK: - Step loop

	/** Rotates the selected pieces by `degrees`, as one edit */
	nudge(degrees: number): boolean {
		const project = this.project;
		if (project == null) return false;
		const targets = this.tiltTargets(project);
		const ids = targets.filter((id) => patternOfPiece(project, id) == null);
		const live = targets.map((id) => patternOfPiece(project, id)).find((group) => group != null);
		if (live != null) this.studio.patterns.tellLocked(live, this.lastLivePiece ?? undefined);
		if (live != null && !ids.length) return true;
		const angles = new Map<string, number>();
		for (const piece of project.track.pieces) {
			if (ids.includes(piece.id)) angles.set(piece.id, pieceAngle(piece) + toRadians(degrees));
		}
		if (!angles.size) return false;
		// A hold or a quick run of presses is one undo step
		const now = performance.now();
		const group = this.lastNudge != null && now - this.lastNudge.at < NUDGE_FOLD_MS ? this.lastNudge.group : undefined;
		const shown = new Map(this.displayPieces().map((piece) => [piece.pieceId, piece]));
		this.studio.execute(pieceAngleCommands(project, angles), { group });
		this.lastNudge = { at: now, group: this.studio.editGroup ?? 0 };
		this.showTilted(angles, shown);
		return true;
	}

	private lastNudge: { at: number; group: number } | null = null;
	/** Pieces ↑ ↓ tilted, drawn at their new angle until the run for that edit arrives, as a drag draws its piece */
	private tilted: { pieces: Map<string, TResolvedPiece>; revision: number } | null = null;

	private showTilted(angles: Map<string, number>, shown: Map<string, TResolvedPiece>): void {
		const project = this.project;
		if (project == null) return;
		const pieces = new Map(this.tilted?.pieces);
		for (const [id, angle] of angles) {
			const resolvedPiece = shown.get(id);
			const piece = project.track.pieces.find((item) => item.id === id);
			if (resolvedPiece == null || piece == null) continue;
			const link = tieOf(piece);
			const hit = link != null ? this.result?.hits.find((item) => item.marbleId === link.marbleId && item.hitId === link.hitId) : undefined;
			const pose = { position: resolvedPiece.position, angle };
			// Geometry only: its status and motion wait for the run
			const { position, angle: drawn, contactPoint, contactNormal, shapes, path, paths } = displayPiece(piece, hit?.dot != null ? { pose, dot: hit.dot, velocity: hit.velocity } : { pose }, this.marbleRadius(link?.marbleId));
			pieces.set(id, { ...resolvedPiece, position, angle: drawn, contactPoint, contactNormal, shapes, ...(path != null ? { path } : {}), ...(paths != null ? { paths } : {}) });
		}
		this.tilted = { pieces, revision: project.revision };
		this.syncPieces();
	}

	/** What ↑ ↓ tilt: the selected pieces and the platforms of the selected hits */
	private tiltTargets(project: TProject): string[] {
		const selection = this.studio.$selection.get();
		const ofHits = selection.flatMap((key) => {
			const parsed = parseHitKey(key);
			if (parsed == null) return [];
			const piece = project.track.pieces.find((piece) => tieOf(piece)?.marbleId === parsed.marbleId && tieOf(piece)?.hitId === parsed.hitId && soundsHit(piece.type, tieOf(piece)));
			return piece == null ? [] : [piece.id];
		});
		// A Bowl always stands upright: its physics has no angle
		const pieces = selectedPieceIds(project, selection).filter((id) => layoutOf(project.track.pieces.find((piece) => piece.id === id)?.type ?? '') !== 'catcher');
		return [...pieces, ...ofHits];
	}

	/** Deletes the selected pieces, and selected marbles while another marble remains */
	deleteSelection(): boolean {
		const project = this.project;
		if (project == null) return false;
		const selection = this.studio.$selection.get();
		const ids = selectedPieceIds(project, selection);
		const marbles = project.marbles.filter((marble) => selection.includes(marble.id)).map((marble) => marble.id);
		// A marble alone is Delete Marble's, in either tab, which says so with its Undo
		if (!ids.length && marbles.length === 1 && selection.length === 1) return false;
		const removable = marbles.slice(0, Math.max(0, project.marbles.length - 1));
		const commands = [
			...(ids.length ? [{ type: 'removePieces' as const, pieceIds: ids }] : []),
			...removable.map((marbleId) => ({ type: 'removeMarble' as const, marbleId }))
		];
		if (!commands.length || !this.studio.execute(commands)) return false;
		this.studio.$selection.set([]);
		return true;
	}

	/**
	 * Centers the view on `point` unless it and `margin` meters around it lie at least `inset` pixels inside
	 * the canvas
	 */
	/** A piece just placed and the dot it sends the marble to, with room for the build bar below: the next step stays in sight */
	private revealNextStep(point: TVec2): void {
		const project = this.project;
		const result = this.result;
		const next = project != null && result != null ? findStepTarget(project, result, this.studio.$selection.get())?.dot : null;
		if (next == null) {
			this.revealPoint(point);
			return;
		}
		const camera = this.$camera.get();
		const bounds = { minX: Math.min(point.x, next.x), minY: Math.min(point.y, next.y), maxX: Math.max(point.x, next.x), maxY: Math.max(point.y, next.y) };
		if (isBoundsVisible(camera.view, this.$viewport.get(), bounds, NEXT_STEP_INSET)) return;
		this.navigateTo({ ...camera.view, center: { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 } });
	}

	private revealPoint(point: TVec2 | null, inset = 60, margin = 0.03): void {
		if (point == null) return;
		const camera = this.$camera.get();
		const viewport = this.$viewport.get();
		const bounds = { minX: point.x - margin, minY: point.y - margin, maxX: point.x + margin, maxY: point.y + margin };
		if (isBoundsVisible(camera.view, viewport, bounds, inset)) return;
		this.navigateTo({ ...camera.view, center: { x: point.x, y: point.y } });
	}

	// MARK: - Keyboard

	private onKeyDown(event: KeyboardEvent): void {
		if (isEditingTarget(event) || this.studio.$workspace.get() !== 'track') return;
		if (this.studio.bar.handleMenuKey(event)) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (event.key === ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) {
			// Space and drag pans like Figma; a plain press still plays and pauses on release
			event.preventDefault();
			if (!event.repeat) {
				this.spacePanned = false;
				this.$spaceHeld.set(true);
			}
			return;
		}
		// The Layers tree owns its arrows and Return: they walk and rename rows there, and never tilt or place
		const isInTree = event.target instanceof Element && event.target.closest('[role="tree"]') != null;
		if (isInTree && (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'Enter')) return;
		const project = this.project;
		const selection = this.studio.$selection.get();
		const action = trackKeyAction(event, {
			hasPieces: project != null && (selectedPieceIds(project, selection).length > 0 || project.marbles.some((marble) => selection.includes(marble.id))),
			// A selected Song or Camera track is no Next target, so Return keeps its timeline meaning there
			hasSelection: selection.some((key) => parseSongKey(key) == null && key !== CAMERA_KEY),
			hasBar: this.studio.bar.isShown,
			canTilt: project != null && this.tiltTargets(project).length > 0,
			isDrawing: this.$pen.get() != null,
			hasNotes: selection.length > 0 && selection.every((key) => parseHitKey(key) != null)
		});
		if (action == null) return;
		if (this.runKeyAction(action)) event.preventDefault();
	}

	/** Runs a keyboard action; returns false when it did nothing, so the key falls through */
	runKeyAction(action: TTrackKeyAction): boolean {
		switch (action.type) {
			case 'follow':
				if (this.studio.$trackView.get() !== 'camera') this.toggleFollow();
				return true;
			case 'snap':
				this.studio.$snapping.set(!this.studio.$snapping.get());
				return true;
			case 'overlays':
				this.studio.toggleOverlays();
				return true;
			case 'view3d':
				this.studio.$trackView.set(this.studio.$trackView.get() === '2d' ? '3d' : '2d');
				return true;
			case 'zoom':
				this.zoomBy(action.factor);
				return true;
			case 'zoom100':
				this.zoomTo100();
				return true;
			case 'fit':
				if (action.target === 'all') this.fitAll();
				else this.fitSelection();
				return true;
			case 'tool':
				this.armTool(action.tool, action.pathType);
				return true;
			case 'library':
				this.$libraryOpen.set(!this.$libraryOpen.get());
				return true;
			case 'next':
				this.next();
				return true;
			case 'buildTrack':
				void this.studio.assist.buildTrack();
				return true;
			case 'barMenu':
				this.studio.bar.toggleMenu();
				return true;
			case 'escape':
				this.escape();
				return true;
			case 'delete':
				// While the bar shows, ⌫ is its Remove with the same hint first. With nothing to remove it does what it did
				if (!this.studio.isRollFocused && this.studio.bar.remove()) return true;
				return this.deleteSelection();
			case 'nudge':
				return this.nudge(action.degrees);
			case 'flip':
				return this.studio.bar.flip();
			case 'fix':
				// On what the bar stands on, Fix is its hint first
				if (!this.studio.bar.fix()) this.studio.assist.fixSelection();
				return true;
			case 'finishPath':
				this.finishPen();
				return true;
			case 'undoPathPoint':
				this.undoPenPoint();
				return true;
		}
	}

	/** Return and N: the bar's accept, which lands what it shows and moves on */
	next(): void {
		this.studio.bar.enter();
	}

	/** Play a Note…: the next click on a note's dot links this platform to that note */
	armPlayNote(pieceId: string): void {
		if (!this.result?.hits.some((hit) => hit.status === 'open')) {
			this.studio.notify('Every note already has a platform; Detach one to open its note');
			return;
		}
		this.$tool.set('select');
		this.$playNoteFor.set(pieceId);
	}

	private finishPlayNote(target: TPick | null): void {
		const pieceId = this.$playNoteFor.get();
		this.$playNoteFor.set(null);
		const project = this.project;
		const result = this.result;
		if (pieceId == null || target?.kind !== 'dot' || project == null || result == null) return;
		const [isOk, error, value] = linkPieceToHit(project, result, pieceId, target.marbleId, target.hitId);
		if (!isOk) this.studio.notify(error.message);
		else this.studio.execute(value.commands);
	}

	/** Drops a drag in progress without landing it, as Escape and a lost pointer do */
	cancelDrag(): void {
		const drag = this.$drag.get();
		if (drag == null) return;
		if (drag.kind === 'livePiece') this.studio.patterns.cancelMove();
		this.$drag.set(null);
		this.$override.set(null);
		this.studio.simulation.endPreview();
		this.syncMarbles();
	}

	/** Escape cancels a drag or a rail in progress, then leaves a tool, then clears the selection */
	escape(): void {
		if (this.studio.bar.escape()) return;
		if (this.$playNoteFor.get() != null) {
			this.$playNoteFor.set(null);
		} else if (this.insertDrag != null) {
			this.endInsertDrag(false);
		} else if (this.$libraryOpen.get()) {
			this.$libraryOpen.set(false);
		} else if (this.$drag.get() != null) {
			this.cancelDrag();
		} else if (this.$pen.get() != null) {
			this.cancelPen();
		} else if (this.$tool.get() !== 'select') {
			this.$tool.set('select');
		} else {
			this.studio.$selection.set([]);
		}
	}

	private onKeyUp(event: KeyboardEvent): void {
		if (event.key !== ' ' || !this.$spaceHeld.get()) return;
		this.$spaceHeld.set(false);
		if (!this.spacePanned) this.studio.$playing.set(!this.studio.$playing.get());
	}

	// MARK: - Renderer sync

	private isFlatShown(): boolean {
		return this.studio.$trackView.get() === '2d';
	}

	private syncTracks(): void {
		const result = this.result;
		const project = this.project;
		if (this.renderer == null || !this.isFlatShown()) return;
		const hidden = this.studio.$hidden.get();
		// With the Runs overlay off the wall draws none, as Blender hides an overlay
		const shown = this.studio.$overlays.get().runs ? (result?.marbles ?? []) : [];
		const tracks = shown.filter((track) => !hidden.includes(track.marbleId)).map((track) => {
			let buffers = this.trackCache.get(track);
			if (buffers == null) {
				buffers = trackBuffers(track);
				this.trackCache.set(track, buffers);
			}
			const color = project?.marbles.find((marble) => marble.id === track.marbleId)?.labelColor ?? '#3478f6';
			return { marbleId: track.marbleId, color, ...buffers };
		});
		this.renderer.setTracks(tracks);
	}

	private syncPieces(): void {
		if (this.renderer == null || !this.isFlatShown()) return;
		const playhead = this.studio.$playhead.get();
		const pieces = this.displayPieces();
		this.renderer.setPieces(
			pieces.map((piece) => ({
				piece,
				angle: pieceAngleAt(piece, playhead),
				colors: trackPieceColors(this.project, piece.pieceId, piece.type)
			}))
		);
		this.synced = { pieces, moving: pieces.filter((piece) => piece.motion != null) };
	}

	/** What the renderer was last given, with the windmills among it, the only pieces the playhead moves */
	private synced: { pieces: readonly TResolvedPiece[]; moving: TResolvedPiece[] } | null = null;

	/** A playhead tick: only the pieces that move turn, unless what the canvas shows changed since the last sync */
	private syncPieceAngles(): void {
		if (this.renderer == null || !this.isFlatShown()) return;
		if (this.synced?.pieces !== this.displayPieces()) {
			this.syncPieces();
			return;
		}
		const playhead = this.studio.$playhead.get();
		for (const piece of this.synced.moving) this.renderer.setPieceAngle(piece.pieceId, pieceAngleAt(piece, playhead));
	}

	syncMarbles(): void {
		const project = this.project;
		if (this.renderer == null || project == null || !this.isFlatShown()) return;
		const result = this.result;
		const playhead = this.studio.$playhead.get();
		const drag = this.$drag.get();
		const hidden = this.studio.$hidden.get();
		const marbles = project.marbles.flatMap((marble) => {
			if (hidden.includes(marble.id)) return [];
			const release = marble.start;
			const releasePosition = drag?.kind === 'release' && drag.marbleId === marble.id ? drag.position : release.position;
			const track = result?.marbles.find((item) => item.marbleId === marble.id);
			// Until the dragged release has a new result, keep the marble on the handle
			const isDragged = drag?.kind === 'release' && drag.marbleId === marble.id;
			const position = isDragged && playhead <= release.time ? releasePosition : marblePositionAt(track, playhead, releasePosition);
			return [{ marbleId: marble.id, color: marble.labelColor, radius: marble.radius, position }];
		});
		this.renderer.setMarbles(marbles);
	}

	private syncGuides(): void {
		const project = this.project;
		if (this.renderer == null || project == null || !this.isFlatShown()) return;
		const bounds = contentBounds(project, this.result);
		const height = bounds.maxY - bounds.minY;
		this.renderer.setFrameGuides(stageBand(project), bounds.minY - height - 1, bounds.maxY + height + 1);
	}
}

interface TShownInputs {
	result: TSimulationResult | null;
	project: TProject | null;
	override: TResolvedPiece | null;
	placing: TResolvedPiece | null;
	hidden: string[];
	tilted: { pieces: Map<string, TResolvedPiece>; revision: number } | null;
}

interface TPickInputs {
	project: TProject | null;
	result: TSimulationResult | null;
	shown: readonly TResolvedPiece[];
	hidden: string[];
	locked: string[];
	selection: string[];
	previewId: string | null;
	tool: TTrackTool;
	playNoteFor: string | null;
	camera: TTrackCamera;
	viewport: TViewport;
	drag: TTrackDrag | null;
}

function hasSameValues<T extends object>(a: T, b: T): boolean {
	return (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);
}

/** "Note 3 · C4", as the Plays row names a note */
export function noteLabel(project: TProject, marbleId: string, hitId: string): string {
	const hits = project.marbles.find((marble) => marble.id === marbleId)?.hits ?? [];
	const index = hits.findIndex((hit) => hit.id === hitId);
	const pitch = hits[index]?.pitch;
	return `Note ${index + 1}${pitch != null ? ` · ${noteName(pitch)}` : ''}`;
}

export interface TSnapDot {
	marbleId: string;
	hitId: string;
	dot: TVec2;
	velocity: TVec2 | null;
	screen: TVec2;
}

export interface TPen {
	/** Id and name of the rail being drawn, kept stable across previews */
	id: { id: string; name: string } | null;
	nodes: TPathNode[];
	/** Pointer on the wall while moving, drawn as the next segment */
	pointer: TVec2 | null;
	isDragging: boolean;
	downAt: TVec2;
	/** Trajectories when drawing started, for anchoring the rail's start */
	tracks: TScreenTrack[];
}

interface TMoveDrag {
	kind: 'move';
	pieceId: string;
	start: TVec2;
	startWorld: TVec2;
	pose: TPose;
	current: TPose;
	snap: TSnap | null;
	candidate: TPiece | null;
	moved: boolean;
	dots: TSnapDot[];
	tracks: TScreenTrack[];
	/** The note a platform plays at the start of the drag, with its dot, for the live timing and the ghost */
	plays: { marbleId: string; hitId: string; dot: TVec2 | null } | null;
	/** What a drop does to that note, once the pointer moved */
	playsDrop: TPlaysDrop | null;
	/** The piece where the drag began, drawn as a ghost while a platform that plays a note moves */
	origin: TResolvedPiece | null;
}

interface TInsertDrag {
	item: TInsertItem;
	/** The new piece, created when the pointer first reaches the wall so it keeps one id */
	piece: TPiece | null;
	candidate: TPiece | null;
	/** Wall point under the pointer, null while it is outside the canvas */
	at: TVec2 | null;
	dots: TSnapDot[];
	tracks: TScreenTrack[];
}

interface TPlaceDrag {
	kind: 'place';
	type: string;
	start: TVec2;
	at: TVec2;
	angle: number;
	candidate: TPiece;
	moved: boolean;
}

interface TRotateDrag {
	kind: 'rotate';
	pieceId: string;
	pivot: TVec2;
	pivotWorld: TVec2;
	drag: TRotationDrag;
	angle: number;
	startAngle: number;
	pointer: TVec2;
	base: TResolvedPiece;
}

interface TNodeDrag {
	kind: 'node';
	pieceId: string;
	index: number;
	handle: 'point' | 'in' | 'out';
	start: TPathNode[];
	nodes: TPathNode[];
	base: TPose;
	candidate: TPiece | null;
	moved: boolean;
}

export type TTrackDrag =
	/** A press on a live Pattern's piece, which moves the whole Pattern once dragged */
	| { kind: 'livePiece'; group: TPatternGroup; pieceId: string; start: TVec2; moved?: boolean }
	| { kind: 'pan'; last: TVec2 }
	| TRotateDrag
	| TMoveDrag
	| TPlaceDrag
	| TNodeDrag
	| { kind: 'release'; marbleId: string; offset: TVec2; position: TVec2; moved: boolean }
	| { kind: 'path'; pieceId: string; handle: 'end' | 'bend'; points: TVec2[]; start: TVec2[]; moved: boolean }
	| { kind: 'marquee'; from: TVec2; to: TVec2; base: string[] }
	| { kind: 'click'; target: TPick | null; start: TVec2 };

interface TRevealOptions {
	point?: TVec2 | undefined;
	isFramed?: boolean | undefined;
	isZoomKept?: boolean | undefined;
	isReadable?: boolean | undefined;
	isWhole?: boolean | undefined;
	isPattern?: boolean | undefined;
	also?: readonly TVec2[] | undefined;
	/** With `isReadable`: notes by their hit keys, pieces and marbles around what's asked about */
	alsoIds?: readonly string[] | undefined;
	shape?: TResolvedPiece[] | undefined;
}

/** Longest time a newly opened project's wall stays hidden while its first run frames it */
const OPENING_WAIT_MS = 400;

/** How far the run still to come goes toward gray on a dark wall */
const DARK_AHEAD_AMOUNT = 0.85;

/** CSS pixels kept between a popover and what it's about */
const POPOVER_CLEARANCE = 24;

/**
 * Each marble's release and where its free fall from there reaches its first note: what the run's first hits
 * will show, known before the run, so an opened project is framed once
 */
function openingPoints(project: TProject): TVec2[] {
	const gravity = gravityOf(project);
	const points: TVec2[] = [];
	for (const marble of project.marbles) {
		const release = marble.start;
		points.push(release.position);
		const first = marble.hits.reduce<number | null>((min, hit) => (min == null || hit.time < min ? hit.time : min), null);
		if (first == null) continue;
		const fall = Math.max(0, first - release.time);
		points.push({ x: release.position.x, y: release.position.y + 0.5 * gravity * fall * fall });
	}
	return points;
}

function withRelease(project: TProject, marbleId: string, position: TVec2): TProject {
	return { ...project, marbles: project.marbles.map((marble) => (marble.id === marbleId ? { ...marble, start: { ...marble.start, position } } : marble)) };
}

function withPathPoints(project: TProject, pieceId: string, points: TVec2[]): TProject {
	return {
		...project,
		track: { ...project.track, pieces: project.track.pieces.map((piece) => (piece.id === pieceId ? { ...piece, path: { points } } : piece)) }
	};
}

function localPoint(event: React.PointerEvent<HTMLElement>): TVec2 {
	const rect = event.currentTarget.getBoundingClientRect();
	return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function isSamePick(a: TPick | null, b: TPick | null): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

// ↑ ↓ presses this close together fold into one undo step
const NUDGE_FOLD_MS = 700;

const FOLLOW_KEY = 'midimarble-v4:follow';

function prefersReducedMotion(): boolean {
	return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Follow is view state: remembered per project on this device, never saved in the project file */
function readFollow(projectId: string): boolean {
	try {
		const stored = JSON.parse(localStorage.getItem(FOLLOW_KEY) ?? '{}') as unknown;
		return typeof stored === 'object' && stored != null && (stored as Record<string, unknown>)[projectId] === true;
	} catch {
		return false;
	}
}

function writeFollow(projectId: string, isOn: boolean): void {
	try {
		const stored = JSON.parse(localStorage.getItem(FOLLOW_KEY) ?? '{}') as Record<string, boolean>;
		const kept = Object.fromEntries(Object.entries(stored).filter(([id]) => id !== projectId));
		localStorage.setItem(FOLLOW_KEY, JSON.stringify(isOn ? { ...kept, [projectId]: true } : kept));
	} catch {
		// Storage can be unavailable; Follow then starts off next time
	}
}

/** Where a platform dragged near its note wants the marble: its dot moved as far as the platform */
function movedNote(drag: Pick<TMoveDrag, 'plays' | 'pose'>, pose: TPose): { marbleId: string; hitId: string; dot: TVec2 } | null {
	const { plays } = drag;
	if (plays?.dot == null) return null;
	return { marbleId: plays.marbleId, hitId: plays.hitId, dot: { x: plays.dot.x + pose.position.x - drag.pose.position.x, y: plays.dot.y + pose.position.y - drag.pose.position.y } };
}
