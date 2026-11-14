import { createState } from 'feature-state';
import { createCameraPose, sampleCameraTrack, type TCameraPose, FilmCameraCache, type TFilmCamera } from '@/modules/camera';
import { AppLookScene, TrackRenderer, MARBLE_Z, pickPiece, pieceScreenOutline, hitboxOutlines } from '@/modules/canvas';
import { isPointInPolygon, isRoundDecor, blenderObjectBox, decorBox, decorList, madeInBlenderLayer, decorExtent, decorItem, decorWallPose, type TDecorItem, snowfallOf, snowFlakes, type TFlake, distanceToBox, type TWallBox, defaultTitleColor, previewScreenTitleLayout, titleOpacity, type TScreenTitleLayout, pieceOutline, pieceKind } from '@/modules/scene';
import { timedSpan, type TVec2, toDecorKey, toMadeInBlenderKey } from '@/modules/project';
import { shownDepth, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { imageToWall } from './image-to-wall';

/**
 * Film app's look: the scene in the app's look, as Track's Camera view draws it, through the film's follow camera at
 * the playhead, for wherever Blender's frames aren't there (browser, not installed, starting, not rendered yet). Film's
 * own layers lie over it plainly: titles, Decor and wall Text. The canvas is exactly the film frame.
 */
export class AppLookPreviewCx {
	/** Bumps after every draw, so the overlay of titles, Decor and selection reprojects */
	readonly $frame = createState(0);
	private flakes: { key: string; flakes: TFlake[] } | null = null;
	/** The project's camera is manual, so the app's look follows the automatic camera */
	readonly $isManualCamera = createState(false);

	private renderer: TrackRenderer | null = null;
	private look: AppLookScene | null = null;
	private size = { width: 1, height: 1 };
	private readonly cameras = new FilmCameraCache();
	private pose: TCameraPose | null = null;
	private readonly scratchPose = createCameraPose();
	private visible: { result: TSimulationResult | null; hidden: string[]; pieces: readonly TResolvedPiece[] } | null = null;
	private shown: readonly TResolvedPiece[] = [];

	constructor(readonly studio: StudioCx) {}

	mount(container: HTMLElement, canvas: HTMLCanvasElement): () => void {
		const renderer = new TrackRenderer(canvas);
		this.renderer = renderer;
		this.look = new AppLookScene(renderer, container);
		renderer.setCamera({ mode: 'camera', view: { center: { x: 0, y: 0 }, scale: 1000 } });
		const observer = new ResizeObserver(() => {
			const rect = container.getBoundingClientRect();
			this.size = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
			renderer.setViewport(this.size, Math.min(window.devicePixelRatio || 1, 3));
			this.draw();
		});
		observer.observe(container);
		const studio = this.studio;
		const cleanups = [
			studio.$history.listen(() => this.draw()),
			studio.simulation.$result.listen(() => this.draw()),
			studio.$playhead.listen(() => this.draw()),
			studio.$hidden.listen(() => this.draw()),
			studio.film.$blenderObjects.listen(() => this.draw()),
			studio.film.$orbit.listen(() => this.draw())
		];
		this.draw();
		return () => {
			observer.disconnect();
			for (const cleanup of cleanups) cleanup();
			renderer.dispose();
			this.renderer = null;
			this.look = null;
			this.pose = null;
		};
	}

	/** How far out from the wall the film runs the marble's path */
	private pathZ(): number {
		return this.cameras.base?.build.description.marbles[0]?.pathDepth ?? MARBLE_Z;
	}

	/** CSS pixel position in the frame of a wall point at depth `z`, through the film camera */
	toScreen(point: TVec2, z = this.pathZ()): TVec2 {
		return this.renderer?.project(point, z) ?? { x: Number.NaN, y: Number.NaN };
	}

	/** Wall point under a point of the frame in 0..1 image coordinates */
	toWall(u: number, v: number): TVec2 | null {
		return this.pose != null ? imageToWall(this.pose, this.aspect(), u, v) : null;
	}

	/** Pieces in the app's look: the run's pieces without the hidden ones, the same array until the run or the eyes change */
	pieces(): readonly TResolvedPiece[] {
		const result = this.studio.simulation.$result.get();
		const hidden = this.studio.$hidden.get();
		if (this.visible?.result !== result || this.visible.hidden !== hidden) {
			this.visible = { result, hidden, pieces: (result?.pieces ?? []).filter((piece) => !hidden.includes(piece.pieceId)) };
		}
		return this.visible.pieces;
	}

	/** The pieces the last draw found in the frame, for what the overlays draw over it: most of a run is out of it at any moment */
	shownPieces(): readonly TResolvedPiece[] {
		return this.shown;
	}

	private isInFrame(piece: TResolvedPiece): boolean {
		const { minX, maxX, minY, maxY } = wallReach(piece);
		let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
		for (const z of [0, Math.max(this.pathZ(), shownDepth(piece))]) {
			for (const x of [minX, maxX]) {
				for (const y of [minY, maxY]) {
					const at = this.toScreen({ x, y }, z);
					// Past the camera's reach it can't say, so it stays
					if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return true;
					[left, right, top, bottom] = [Math.min(left, at.x), Math.max(right, at.x), Math.min(top, at.y), Math.max(bottom, at.y)];
				}
			}
		}
		return right >= -FRAME_MARGIN && left <= this.size.width + FRAME_MARGIN && bottom >= -FRAME_MARGIN && top <= this.size.height + FRAME_MARGIN;
	}

	/** Titles with their frame position, on-screen size and angle and their opacity at the playhead */
	titles(): TAppLookTitle[] {
		const project = this.studio.project;
		if (project == null || this.pose == null) return [];
		const time = this.studio.$playhead.get();
		const shownColor = defaultTitleColor(project.film);
		// Each Text by its Decor key, so a click selects it: on the wall turned with it, on the screen where its style puts it
		return project.film.decor.flatMap((decor): TAppLookTitle[] => {
			if (decor.text == null || decor.hidden === true) return [];
			const opacity = titleOpacity(time, timedSpan(project, decor), project.length);
			// On the screen: a fixed place and size in the frame, plain unless it asks for a plate
			if (decor.text.screen != null) {
				const screen = previewScreenTitleLayout(decor.text.screen.style, decor.text.size, this.size, project.format, project.film.quality);
				return [{ titleId: toDecorKey(decor.id), text: decor.text.body, color: decor.text.color ?? shownColor, center: screen.center, fontSize: screen.fontSize, angle: 0, opacity, screen, hasPlate: decor.text.screen.plate === true }];
			}
			const center = this.toScreen(decor.position, 0);
			const step = 0.01;
			const along = this.toScreen({ x: decor.position.x + Math.cos(decor.rotation) * step, y: decor.position.y + Math.sin(decor.rotation) * step }, 0);
			const pixelsPerMeter = Math.hypot(along.x - center.x, along.y - center.y) / step;
			if (!Number.isFinite(pixelsPerMeter) || !Number.isFinite(center.x)) return [];
			return [
				{
					titleId: toDecorKey(decor.id),
					text: decor.text.body,
					color: decor.text.color ?? shownColor,
					center,
					fontSize: decor.text.size * decor.scale * pixelsPerMeter,
					angle: (Math.atan2(along.y - center.y, along.x - center.x) * 180) / Math.PI,
					opacity
				}
			];
		});
	}

	/**
	 * Decor at the playhead, each with the wall-to-screen matrix it is drawn through, so it stays flat on the wall as the
	 * camera moves. Drawn plainly: Blender draws the real look.
	 */
	decor(): TAppLookDecor[] {
		const project = this.studio.project;
		if (project == null || this.pose == null) return [];
		const time = this.studio.$playhead.get();
		const result = this.studio.simulation.$result.get();
		return decorList(project.film).flatMap((decor) => {
			const opacity = decor.hidden === true ? 0 : titleOpacity(time, timedSpan(project, decor), project.length);
			// A Text draws with the titles, as letters; what follows the camera draws over the frame
			const pose = decorWallPose(decor, result, time);
			if (opacity <= 0 || pose == null || decor.text != null) return [];
			const extent = decorExtent(decor);
			const matrix = this.wallMatrix(pose.position, pose.rotation, decor.scale, Math.hypot(extent.x, extent.y));
			if (matrix == null) return [];
			return [{ key: toDecorKey(decor.id), item: decorItem(decor.source), matrix, opacity, extent: { x: extent.x / decor.scale, y: extent.y / decor.scale } }];
		});
	}

	/** Particles at the playhead: what `AppLookEffects` draws over the frame */
	frameEffects(): TAppLookEffect[] {
		const project = this.studio.project;
		if (project == null || this.pose == null) return [];
		const time = this.studio.$playhead.get();
		return decorList(project.film).flatMap((decor): TAppLookEffect[] => {
			const effect = decorItem(decor.source)?.effect;
			const opacity = decor.hidden === true ? 0 : titleOpacity(time, timedSpan(project, decor), project.length);
			if (effect !== 'snowfall' || opacity <= 0) return [];
			const snow = snowfallOf(decor);
			const key = `${decor.id} ${snow.density}`;
			if (this.flakes?.key !== key) this.flakes = { key, flakes: snowFlakes(decor.id, snow.density) };
			return [{ kind: 'snowfall', key: toDecorKey(decor.id), opacity, flakes: this.flakes.flakes, color: snow.color, size: snow.size, speed: snow.speed }];
		});
	}

	/**
	 * Selected outside the frame, such as in Layers, a piece comes into view the only way the film's camera can show it:
	 * the playhead goes to when it plays. A piece no marble times stays where it is.
	 */
	revealPiece(id: string): void {
		const piece = this.pieces().find((item) => item.pieceId === id);
		const time = piece?.hitTime ?? piece?.entryTime;
		if (piece == null || time == null) return;
		const isInFrame = this.selectionOutline(piece).some((point) => point.x >= 0 && point.x <= this.size.width && point.y >= 0 && point.y <= this.size.height);
		if (!isInFrame) this.studio.seek(time);
	}

	/** Made in Blender objects as faint outlines at the playhead: their look shows only in the Blender preview */
	blenderOutlines(): { key: string; points: TVec2[]; opacity: number }[] {
		const project = this.studio.project;
		if (project == null || this.pose == null) return [];
		const time = this.studio.$playhead.get();
		return this.studio.film.$blenderObjects.get().flatMap((object) => {
			const layer = madeInBlenderLayer(project.film, object.name);
			const opacity = layer.hidden === true ? 0 : titleOpacity(time, timedSpan(project, layer), project.length);
			if (opacity <= 0) return [];
			return [{ key: toMadeInBlenderKey(object.name), points: this.boxOutline(blenderObjectBox(object)), opacity }];
		});
	}

	/** A selected decoration's outline in CSS pixels */
	decorOutline(key: string): TVec2[] | null {
		const entry = this.decorBoxes().find((item) => item.key === key);
		if (entry == null) return null;
		return entry.isRound ? this.roundOutline(entry.box) : this.boxOutline(entry.box);
	}

	/** The Decor layer under a wall point, the last placed first */
	decorAt(point: TVec2): string | null {
		const boxes = this.decorBoxes();
		for (let index = boxes.length - 1; index >= 0; index--) {
			const entry = boxes[index];
			if (entry != null && distanceToBox(entry.box, point.x, point.y) === 0) return entry.key;
		}
		return null;
	}

	private decorBoxes(): { key: string; box: TWallBox; isRound?: boolean }[] {
		const project = this.studio.project;
		if (project == null) return [];
		const time = this.studio.$playhead.get();
		const result = this.studio.simulation.$result.get();
		const shown = decorList(project.film).flatMap((decor) => {
			const pose = decor.hidden !== true && titleOpacity(time, timedSpan(project, decor), project.length) > 0 ? decorWallPose(decor, result, time) : null;
			return pose != null ? [{ ...decor, ...pose }] : [];
		});
		return [
			...this.studio.film.$blenderObjects
				.get()
				.filter((object) => {
					const layer = madeInBlenderLayer(project.film, object.name);
					return layer.hidden !== true && titleOpacity(time, timedSpan(project, layer), project.length) > 0;
				})
				.map((object) => ({ key: toMadeInBlenderKey(object.name), box: blenderObjectBox(object) })),
			...shown.map((decor) => ({ key: toDecorKey(decor.id), box: decorBox(decor), isRound: decor.text == null && isRoundDecor(decor.source) }))
		];
	}

	/** A round item's outline: the circle around it on the wall, through the camera, as Figma outlines an ellipse */
	private roundOutline(box: TWallBox): TVec2[] {
		const radius = Math.max(box.halfX, box.halfY);
		return Array.from({ length: 32 }, (_, index) => {
			const angle = (index / 32) * Math.PI * 2;
			return this.toScreen({ x: box.x + Math.cos(angle) * radius, y: box.y + Math.sin(angle) * radius }, 0);
		});
	}

	private boxOutline(box: TWallBox): TVec2[] {
		const [cos, sin] = [Math.cos(box.angle), Math.sin(box.angle)];
		return [
			[-box.halfX, -box.halfY],
			[box.halfX, -box.halfY],
			[box.halfX, box.halfY],
			[-box.halfX, box.halfY]
		].map(([x = 0, y = 0]) => this.toScreen({ x: box.x + x * cos - y * sin, y: box.y + x * sin + y * cos }, 0));
	}

	/** SVG matrix from a decoration's own meters (x right, y down) to CSS pixels, through the film camera at its spot; null when `reach` in meters around it stays out of the frame */
	private wallMatrix(center: TVec2, angle: number, scale: number, reach: number): string | null {
		const step = 0.01;
		const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
		const origin = this.toScreen(center, 0);
		const along = this.toScreen({ x: center.x + cos * step, y: center.y + sin * step }, 0);
		const up = this.toScreen({ x: center.x - sin * step, y: center.y + cos * step }, 0);
		if (![origin.x, origin.y, along.x, along.y, up.x, up.y].every(Number.isFinite)) return null;
		const pixels = (Math.max(Math.hypot(along.x - origin.x, along.y - origin.y), Math.hypot(up.x - origin.x, up.y - origin.y)) / step) * reach + FRAME_MARGIN;
		if (origin.x < -pixels || origin.x > this.size.width + pixels || origin.y < -pixels || origin.y > this.size.height + pixels) return null;
		const a = ((along.x - origin.x) / step) * scale;
		const b = ((along.y - origin.y) / step) * scale;
		const c = (-(up.x - origin.x) / step) * scale;
		const d = (-(up.y - origin.y) / step) * scale;
		return `matrix(${a} ${b} ${c} ${d} ${origin.x} ${origin.y})`;
	}

	/**
	 * Selection outline of a piece in CSS pixels: rails and tunnels by their outline, solid pieces by everything the
	 * camera sees of them from the wall to their front, a few pixels out like the Track canvas
	 */
	selectionOutline(piece: TResolvedPiece): TVec2[] {
		return pieceScreenOutline(piece, (point, z) => this.toScreen(point, z), this.pathZ());
	}

	/** A piece's hitbox in CSS pixels at the playhead: its colliders' outlines in the plane the marble moves in */
	hitboxOutline(piece: TResolvedPiece): TVec2[][] {
		const time = this.studio.$playhead.get();
		return hitboxOutlines(piece, time).map((outline) => outline.map((corner) => this.toScreen(corner, this.pathZ())));
	}

	/** Title or piece under a CSS pixel point of the frame, titles first like the Blender ID pass shows them on top */
	pick(point: TVec2, titleBoxes: Map<string, TVec2[]>): string | null {
		for (const title of this.titles()) {
			const box = titleBoxes.get(title.titleId);
			if (title.opacity > 0 && box != null && isPointInPolygon(point, box)) return title.titleId;
		}
		const piece = pickPiece(this.pieces(), point, (at, z) => this.toScreen(at, z), this.pathZ());
		if (piece != null) return piece;
		const wall = this.toWall(point.x / this.size.width, point.y / this.size.height);
		return wall != null ? this.decorAt(wall) : null;
	}

	private aspect(): number {
		const frame = this.studio.project?.format;
		return frame != null ? frame.width / frame.height : 9 / 16;
	}

	private filmCamera(): TFilmCamera | null {
		const project = this.studio.project;
		const result = this.studio.simulation.$result.get();
		if (project == null || result == null) return null;
		const camera = this.cameras.at(project, result, this.studio.film.$orbit.get());
		this.$isManualCamera.set(camera.isManual);
		return camera;
	}

	private draw(): void {
		const renderer = this.renderer;
		const project = this.studio.project;
		if (renderer == null || this.look == null || project == null) return;
		const track = this.filmCamera()?.track ?? null;
		const playhead = this.studio.$playhead.get();
		this.pose = track != null ? sampleCameraTrack(track, playhead, this.scratchPose) : null;
		renderer.setFilm(this.pose != null ? { pose: this.pose, aspect: this.aspect(), frame: { x: 0, y: 0, ...this.size } } : null);
		const pieces = this.pieces();
		this.look.update({ project, result: this.studio.simulation.$result.get(), pieces, hidden: this.studio.$hidden.get(), playhead, pathZ: this.pathZ() });
		renderer.render();
		this.shown = this.pose != null ? pieces.filter((piece) => this.isInFrame(piece)) : pieces;
		this.$frame.set((value) => value + 1);
	}
}

/** CSS pixels past the frame's edge an overlay shape still draws, for its line widths and a soft edge */
const FRAME_MARGIN = 40;

const wallReaches = new WeakMap<TResolvedPiece, { minX: number; maxX: number; minY: number; maxY: number }>();

/** How far a piece can reach on the wall at any angle; a run's pieces never change in place, so once per piece */
function wallReach(piece: TResolvedPiece): { minX: number; maxX: number; minY: number; maxY: number } {
	const known = wallReaches.get(piece);
	if (known != null) return known;
	const outline = pieceOutline(piece);
	const { x, y } = piece.position;
	// A bar can turn, so around its center. A rail stays where it lies.
	const turns = pieceKind(piece) === 'box';
	const radius = turns ? Math.max(0, ...outline.map((corner) => Math.hypot(corner.x - x, corner.y - y))) : 0;
	const reach = turns
		? { minX: x - radius, maxX: x + radius, minY: y - radius, maxY: y + radius }
		: {
				minX: Math.min(x, ...outline.map((corner) => corner.x)),
				maxX: Math.max(x, ...outline.map((corner) => corner.x)),
				minY: Math.min(y, ...outline.map((corner) => corner.y)),
				maxY: Math.max(y, ...outline.map((corner) => corner.y))
			};
	wallReaches.set(piece, reach);
	return reach;
}

export type TAppLookEffect = { kind: 'snowfall'; key: string; opacity: number; flakes: readonly TFlake[]; color: string; size: number; speed: number };

export interface TAppLookDecor {
	key: string;
	/** Null for an asset */
	item: TDecorItem | null;
	/** SVG transform from the item's own meters to CSS pixels */
	matrix: string;
	opacity: number;
	/** Half width and height in the item's own meters */
	extent: { x: number; y: number };
}

export interface TAppLookTitle {
	titleId: string;
	text: string;
	color: string;
	center: TVec2;
	/** Letter height in CSS pixels */
	fontSize: number;
	/** Screen angle in degrees, clockwise */
	angle: number;
	opacity: number;
	/** Caption, Song Name and End Card: their place and size as the encoder draws them */
	screen?: TScreenTitleLayout;
	/** A screen title with the encoder's soft dark plate and shadow */
	hasPlate?: boolean;
}
