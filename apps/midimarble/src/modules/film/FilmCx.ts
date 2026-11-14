import { convertFileSrc } from '@tauri-apps/api/core';
import { createState } from 'feature-state';
import { Err, Ok, type TResult } from 'tuple-result';
import { blender, type TAgentScriptReport, type TCopySkinResult, type TPreviewClipResult, type TPreviewFrameResult } from '@/modules/blender';
import { buildSceneDescription, rangeFileName, renderFps, type TFilmRange } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import type { TProject } from '@/modules/project';
import type { TCameraAngles } from '@/modules/camera';
import type { TBlenderObject, TDecorSource } from '@/modules/scene';
import { clipPlan, renderContactSheet, type TClipPlan } from './clip-sheet';
import { LIVE_PREVIEW_WIDTH, sceneSignature } from './live-preview';
import { FilmDragCx } from './FilmDragCx';
import { LivePreviewCx } from './LivePreviewCx';

const PREVIEW_DEBOUNCE_MS = 220;
/** Enough pixels for the export sheet's small still on a Retina screen */
const OPENING_FRAME_WIDTH = 216;
/** How long an agent's clip waits for its frames: fog and many Decor items make each take longer */
const CLIP_WAIT_MS = 120_000;
/** Where an agent's clips go, in the package */
const CLIP_FOLDER = 'agent/clips';
/** How often an unchanged scene asks Blender what the user added there */
const INSPECT_EVERY_MS = 2000;
/** Width of a theme's still in the Theme picker: its peek over Film's preview on a Retina screen */
const THEME_STILL_WIDTH = 432;

/**
 * Keeps the package's Blender scene in step with Track and renders the current playhead.
 * The worker runs in the background; the user opens the same scene in Blender for detailed work.
 */
export class FilmCx {
	readonly $status = createState<TFilmStatus>('idle');
	readonly $preview = createState<TFilmPreview | null>(null);
	/** The film's first frame, shown in the export sheet */
	readonly $openingFrame = createState<TOpeningFrameStill | null>(null);
	readonly $error = createState<string | null>(null);
	readonly $blenderVersion = createState<string | null>(null);
	/** Link state of app-owned holders by piece ID, from `inspect` after each sync */
	readonly $links = createState<Record<string, TFilmLink>>({});
	/** What the next click on the preview places: a Text, or Decor chosen in Insert */
	readonly $placing = createState<'text' | TDecorSource | null>(null);
	/** A Text just placed, whose Text field takes focus with its contents selected; the inspector clears it */
	readonly $editingText = createState<string | null>(null);
	/** Turn and Tilt of a camera drag in the preview, drawn by the app's look until Blender's still has caught up */
	readonly $orbit = createState<TCameraAngles | null>(null);
	/** What the worker reported last; empty until the app talks to Blender */
	readonly $blenderObjects = createState<TBlenderObject[]>([]);
	/** Background Blender frames for playback, renewed after every scene sync */
	readonly live: LivePreviewCx;
	/** A tile dragged out of Insert or a skin picker onto the preview */
	readonly drag: FilmDragCx;
	/** The Theme picker's Blender stills of this film at a time, by theme key, for the project they were rendered from */
	readonly $themeStills = createState<TThemeStills | null>(null);
	/** The still of the theme hovered in the Theme picker, shown over the preview as Final Cut's viewer shows a skimmed effect */
	readonly $themePeek = createState<string | null>(null);
	/** The last run of the agent's `agent/scene.py`, from the sync that ran it */
	readonly $agentScript = createState<TAgentScriptReport | null>(null);

	private syncedKey: string | null = null;
	private idPixels: TIdPixels | null = null;
	private previewTimer: ReturnType<typeof setTimeout> | undefined;
	private generation = 0;
	/** Counts the projects closed, so a preview asked for one never renders or lands on the next */
	private opened = 0;
	private startedFor: string | null = null;
	private queue: Promise<unknown> = Promise.resolve();
	/** Applies that changed the Blender scene without changing the description (discarded Blender changes, a reset camera) */
	private forcedApplies = 0;
	private inspectedAt = 0;
	/** The render generation when a camera drag ended; the first still rendered after it ends the drag's app look */
	private orbitEndedAt: number | null = null;
	/** Counts the Theme picker's requests, so a closed or newer one stops an older one between stills */
	private themeStillsTurn = 0;
	/** A skin's own file is open in a Blender window: coming back to the app syncs, so its save shows */
	private isFileOpen = false;

	constructor(private readonly studio: StudioCx) {
		this.drag = new FilmDragCx(studio);
		this.live = new LivePreviewCx({ getPlayhead: () => studio.$playhead.get(), isPlaying: () => studio.$playing.get() });
	}

	/** Starts Blender for the open package if needed, syncs the scene and renders the playhead */
	async activate(): Promise<void> {
		if (await this.detect()) this.requestPreview(0);
	}

	/** Renders the film's first frame for the export sheet, in the same queue as every other render; the last one stays until it's done */
	async renderOpeningFrame(): Promise<void> {
		if (!(await this.detect())) return;
		await this.enqueue(async () => {
			const project = this.studio.project;
			const packagePath = this.studio.$path.get();
			if (project == null || packagePath == null || !(await this.sync())) return;
			const [isFrameOk, , frame] = await blender.previewFrame(packagePath, { time: 0, width: OPENING_FRAME_WIDTH });
			if (isFrameOk) this.$openingFrame.set({ url: convertFileSrc(frame.path), width: frame.width, height: frame.height });
		});
	}

	/** Finds Blender without starting it, so the title bar knows whether it is installed in Track too */
	async detect(): Promise<boolean> {
		if (!blender.isAvailable()) {
			this.$status.set('unavailable');
			return false;
		}
		const install = await blender.detect();
		if (!install.available) {
			this.$status.set('missing');
			return false;
		}
		this.$blenderVersion.set(install.version);
		if (this.$status.get() === 'missing' || this.$status.get() === 'unavailable') this.$status.set('idle');
		return true;
	}

	/** Saves and stops the worker, then starts it again and renders the playhead */
	async restart(): Promise<void> {
		clearTimeout(this.previewTimer);
		await this.enqueue(async () => {
			const packagePath = this.startedFor;
			this.startedFor = null;
			this.syncedKey = null;
			this.$error.set(null);
			this.$status.set('idle');
			if (packagePath != null) await this.saveAndStop(packagePath);
		});
		await this.activate();
	}

	/** The worker's log in the package's bridge folder, once a worker was started for it */
	logPath(): string | null {
		return this.startedFor != null ? `${this.startedFor}/.bridge/worker.log` : null;
	}

	/** Schedules a preview render, coalescing rapid playhead and project changes */
	requestPreview(delay = PREVIEW_DEBOUNCE_MS): void {
		clearTimeout(this.previewTimer);
		const status = this.$status.get();
		if (status === 'unavailable' || status === 'missing') return;
		this.previewTimer = setTimeout(() => {
			const opened = this.opened;
			void this.enqueue(() => (opened === this.opened ? this.renderPreview() : Promise.resolve()));
		}, delay);
	}

	/** A camera drag ended: Blender renders the new angle, and the app's look holds until that still is there */
	endOrbit(): void {
		this.orbitEndedAt = this.generation;
		const status = this.$status.get();
		if (status === 'unavailable' || status === 'missing') this.clearOrbit();
		else this.requestPreview(0);
	}

	/**
	 * Opens the scene in Blender's window with `select` selected and framed there: `names` objects by name (Made in
	 * Blender), `ids` app layers by selection key (a body's skin, a Decor item)
	 */
	async openInBlender(select: { names?: string[]; ids?: string[] } = {}): Promise<void> {
		const packagePath = this.studio.$path.get();
		if (packagePath == null) return;
		await this.enqueue(async () => {
			await this.sync();
			const [isShownOk, shownErr] = await blender.show(packagePath);
			if (!isShownOk) this.fail(shownErr.message);
			else if ((select.names?.length ?? 0) + (select.ids?.length ?? 0) > 0) {
				const [isSelectedOk, selectedErr] = await blender.selectObjects(packagePath, select);
				if (!isSelectedOk && import.meta.env.DEV) console.warn('[film] select', selectedErr);
			}
			// The background worker was replaced by a window; the next request reapplies the scene
			this.syncedKey = null;
			this.startedFor = packagePath;
		});
	}

	/**
	 * Opens a package `.blend`, a skin's own file, in a Blender window of its own, as Blender's Asset Browser opens an
	 * asset's file. Saving there is the way back: on returning to the app the film syncs, and every body wearing it follows.
	 */
	async openFile(path: string): Promise<boolean> {
		const packagePath = this.studio.$path.get();
		if (packagePath == null || !(await this.detect())) return false;
		return this.enqueue(async () => {
			if (!(await this.ensureStarted(packagePath))) return false;
			const [isOpenedOk, openedErr] = await blender.openFile(packagePath, path);
			if (!isOpenedOk) {
				this.studio.notify(`Blender couldn't open the skin: ${openedErr.message}`, 'error');
				return false;
			}
			if (!this.isFileOpen && typeof window !== 'undefined') window.addEventListener('focus', () => this.resyncAfterFile());
			this.isFileOpen = true;
			return true;
		});
	}

	/** Back from a skin's own file: the worker reloads a file whose save changed it, which rebuilds every skin made from it */
	private resyncAfterFile(): void {
		this.syncedKey = null;
		this.forcedApplies++;
		this.requestPreview(0);
	}

	/** Writes the skin `id` wears in Blender as an asset at `path`, once the scene is in step (Make a Copy) */
	copySkin(args: Parameters<typeof blender.copySkin>[1]): Promise<TResult<TCopySkinResult, Error>> {
		return this.enqueue(async () => {
			const packagePath = this.studio.$path.get();
			if (packagePath == null || !(await this.sync())) return Err(new Error(this.$error.get() ?? "Blender isn't ready. Wait for the film to update, then try again."));
			const [isCopiedOk, copiedErr, copied] = await blender.copySkin(packagePath, args);
			return isCopiedOk ? Ok(copied) : Err(new Error(copiedErr.message));
		});
	}

	/** Syncs the film and runs `agent/scene.py` with it now, for an agent's `blender.runScript`; null without Blender */
	async runAgentScript(): Promise<TAgentScriptReport | null> {
		if (!(await this.detect())) return null;
		const isSynced = await this.enqueue(() => this.sync({ force: true }));
		if (isSynced) this.requestPreview(0);
		return isSynced ? (this.$agentScript.get() ?? { ran: false }) : null;
	}

	/** Piece ID under a point of the preview, from the object ID image, in 0..1 image coordinates */
	async pick(u: number, v: number): Promise<string | null> {
		const preview = this.$preview.get();
		if (preview == null) return null;
		let pixels = this.idPixels?.url === preview.idUrl ? this.idPixels : null;
		if (pixels == null) {
			const [isLoadedOk, loadedErr, loaded] = await loadIdPixels(preview.idUrl);
			if (!isLoadedOk) {
				if (import.meta.env.DEV) console.warn('[film] object ID image', loadedErr);
				return null;
			}
			pixels = loaded;
			this.idPixels = loaded;
		}
		const x = Math.min(pixels.width - 1, Math.max(0, Math.floor(u * pixels.width)));
		const y = Math.min(pixels.height - 1, Math.max(0, Math.floor(v * pixels.height)));
		const offset = (y * pixels.width + x) * 4;
		const hex = `#${[pixels.data[offset] ?? 0, pixels.data[offset + 1] ?? 0, pixels.data[offset + 2] ?? 0]
			.map((channel) => channel.toString(16).padStart(2, '0'))
			.join('')}`;
		return preview.ids[hex] ?? null;
	}

	/** Discards Blender changes of unlinked holders and lets the app drive them again */
	async relink(ids: string[]): Promise<boolean> {
		return this.enqueue(async () => {
			const applied = await this.sync({ relink: ids });
			if (applied) this.requestPreview(0);
			return applied;
		});
	}

	/** Syncs the scene so a film render sees the project as it is now */
	prepareRender(): Promise<boolean> {
		return this.enqueue(() => this.sync());
	}

	/** One frame of the film from Blender, with the scene as it is now, for an agent to look at */
	renderStill(time: number, width: number): Promise<TResult<TPreviewFrameResult, Error>> {
		return this.enqueue(async () => {
			const isSynced = await this.sync();
			const packagePath = this.studio.$path.get();
			if (!isSynced || packagePath == null) return Err(new Error(this.$error.get() ?? "Blender couldn't prepare the frame. Wait for the track to update, then try again."));
			this.$status.set('rendering');
			const [isFrameOk, frameErr, frame] = await blender.previewFrame(packagePath, { time, width });
			this.$status.set(isFrameOk ? 'ready' : 'error');
			return isFrameOk ? Ok(frame) : Err(new Error(frameErr.message));
		});
	}

	/**
	 * An agent's clip: the film's frames from `from` to `to`, at the clip's cheaper tier of the film's look, as a contact
	 * sheet with each frame's time and, with FFmpeg, a silent MP4 the person can watch, both in the project's
	 * `agent/clips/`. The worker renders them itself, where the scene and its shaders already are, and no new background
	 * job starts meanwhile
	 */
	async renderClip(range: TFilmRange, fps?: number): Promise<TResult<TFilmClip, Error>> {
		const packagePath = this.studio.$path.get();
		if (packagePath == null) return Err(new Error('The project has no package yet, so no frames. Run file.save with args.path.'));
		const [isRenderedOk, renderedErr, rendered] = await this.enqueue(async (): Promise<TResult<{ plan: TClipPlan; frames: TPreviewClipResult['frames'] }, Error>> => {
			if (!(await this.sync())) return Err(new Error(this.$error.get() ?? "Blender couldn't prepare the film. Wait for the track to update, then try again."));
			const timeline = this.live.frameTimeline;
			if (timeline == null) return Err(new Error("Blender hasn't shown this film yet. Try again in a moment."));
			const plan = clipPlan(range, timeline, fps);
			this.live.hold(true);
			try {
				const [isClipOk, clipErr, clip] = await blender.previewClip(packagePath, { times: plan.times, width: LIVE_PREVIEW_WIDTH, timeoutMs: CLIP_WAIT_MS });
				return isClipOk ? Ok({ plan, frames: clip.frames }) : Err(new Error(clipErr.message));
			} finally {
				this.live.hold(false);
			}
		});
		if (!isRenderedOk) return Err(renderedErr);
		const { plan, frames: shown } = rendered;
		if (shown.length === 0) return Err(new Error('No frame rendered. preview_frame still shows single frames; film.restartBlender may help.'));
		const name = `${CLIP_FOLDER}/${rangeFileName('Clip', range).replace(/\.mp4$/, '')}`;
		const [isSheetOk, sheetErr, sheet] = await renderContactSheet(shown);
		if (!isSheetOk) return Err(sheetErr);
		const [isWrittenOk, writtenErr, sheetPath] = await blender.writePackageFile(packagePath, `${name}.jpg`, sheet);
		if (!isWrittenOk) return Err(new Error(writtenErr.message));
		const [isMovieOk, movieErr, movie] = await blender.encodeClip(packagePath, { frames: shown.map((frame) => frame.path), fps: plan.fps, outputPath: `${name}.mp4` });
		return Ok({
			sheetPath,
			moviePath: isMovieOk ? movie.path : null,
			...(isMovieOk ? {} : { movieError: movieErr.message }),
			times: shown.map((frame) => frame.time),
			missing: plan.indices.length - shown.length,
			fps: plan.fps,
			isLowered: plan.isLowered
		});
	}

	/**
	 * Blender stills of this film at `time` in other themes, for the Theme picker, like Final Cut's skimming of an effect
	 * on your own clip: one at a time in the render queue, small and with the preview's lighting, each kept by theme until
	 * the film or the time changes. The worker shows each theme's scene only while it renders its still, then the film's
	 * own again; the background job doesn't start meanwhile.
	 */
	async renderThemeStills(project: TProject, variants: readonly { key: string; project: TProject }[], time: number): Promise<void> {
		const turn = ++this.themeStillsTurn;
		const kept = this.$themeStills.get();
		if (kept == null || kept.project !== project || kept.time !== time) this.$themeStills.set({ project, time, urls: {} });
		if (!(await this.detect())) return;
		await this.enqueue(async () => {
			const result = this.studio.simulation.$result.get();
			const packagePath = this.studio.$path.get();
			if (turn !== this.themeStillsTurn || result == null || packagePath == null || this.studio.project !== project || !(await this.sync())) return;
			this.live.hold(true);
			try {
				for (const variant of variants) {
					const stills = this.$themeStills.get();
					if (turn !== this.themeStillsTurn || stills?.project !== project) break;
					if (stills.urls[variant.key] != null) continue;
					const [isAppliedOk] = await blender.applyScene(packagePath, buildSceneDescription(variant.project, result, { fps: renderFps(variant.project) }));
					// The worker shows another scene now; the next sync puts the film's own back
					this.syncedKey = null;
					if (!isAppliedOk) break;
					const [isFrameOk, , frame] = await blender.previewFrame(packagePath, { time, width: THEME_STILL_WIDTH });
					const current = this.$themeStills.get();
					if (isFrameOk && current?.project === project) this.$themeStills.set({ ...current, urls: { ...current.urls, [variant.key]: convertFileSrc(frame.path) } });
				}
			} finally {
				if (this.syncedKey == null) await this.sync();
				this.live.hold(false);
			}
		});
	}

	/** The Theme picker closed: the stills not rendered yet aren't, and the preview shows the film again */
	stopThemeStills(): void {
		this.themeStillsTurn++;
		this.$themePeek.set(null);
	}

	/** Reads link states of app-owned objects from Blender */
	async refreshLinks(): Promise<void> {
		const packagePath = this.startedFor;
		if (packagePath == null) return;
		this.inspectedAt = Date.now();
		const [isInspectOk, inspectErr, inspected] = await blender.inspect(packagePath);
		if (!isInspectOk) {
			if (import.meta.env.DEV) console.warn('[film] inspect', inspectErr);
			return;
		}
		const links: Record<string, TFilmLink> = {};
		for (const holder of inspected.holders) links[holder.mmId] = { link: holder.link, reason: holder.reason };
		this.$links.set(links);
		const objects = inspected.madeInBlender ?? [];
		if (JSON.stringify(objects) !== JSON.stringify(this.$blenderObjects.get())) this.$blenderObjects.set(objects);
	}

	/**
	 * Saves and stops the worker of the package that was open. Its preview and objects go at once; the worker stops behind
	 * what Blender is doing for it, so nothing in flight starts it again or lands on the next project
	 */
	async close(): Promise<void> {
		clearTimeout(this.previewTimer);
		this.live.close();
		this.opened++;
		this.forgetScene();
		await this.enqueue(async () => {
			const packagePath = this.startedFor;
			this.startedFor = null;
			this.forgetScene();
			if (packagePath != null) await this.saveAndStop(packagePath);
		});
	}

	private forgetScene(): void {
		this.syncedKey = null;
		this.idPixels = null;
		this.$preview.set(null);
		this.$links.set({});
		this.$blenderObjects.set([]);
		this.$status.set('idle');
	}

	/** A save that fails says so, as what was changed in Blender since its last save goes with the worker */
	private async saveAndStop(packagePath: string): Promise<void> {
		const [isSavedOk, savedErr] = await blender.save(packagePath);
		if (!isSavedOk) this.studio.notifyFailed("Blender couldn't save the film's scene, so what was changed in Blender since its last save is lost.", savedErr);
		const [isStoppedOk, stoppedErr] = await blender.stop(packagePath);
		if (!isStoppedOk && import.meta.env.DEV) console.warn('[film] stop', stoppedErr);
	}

	// MARK: - Internals

	private enqueue<GValue>(task: () => Promise<GValue>): Promise<GValue> {
		const run = this.queue.then(task, task);
		this.queue = run.catch(() => undefined);
		return run;
	}

	private async ensureStarted(packagePath: string): Promise<boolean> {
		if (this.startedFor === packagePath) {
			const status = await blender.status(packagePath);
			if (status.running) return true;
		}
		this.$status.set('starting');
		const [isStartedOk, startedErr] = await blender.start(packagePath);
		if (!isStartedOk) {
			this.fail(startedErr.message);
			return false;
		}
		this.startedFor = packagePath;
		this.syncedKey = null;
		return true;
	}

	private async sync(options: { relink?: string[]; force?: boolean } = {}): Promise<boolean> {
		const project = this.studio.project;
		const result = this.studio.simulation.$result.get();
		const packagePath = this.studio.$path.get();
		if (project == null || result == null || packagePath == null) return false;
		if (!(await this.ensureStarted(packagePath))) return false;
		const fps = renderFps(project);
		const key = `${packagePath}:${result.revision}:${fps}`;
		const isForced = (options.relink?.length ?? 0) > 0 || options.force === true;
		if (this.syncedKey === key && !isForced) {
			// An object added in Blender since the last look shows up in Layers once the app next talks to Blender
			if (Date.now() - this.inspectedAt > INSPECT_EVERY_MS) void this.refreshLinks();
			return true;
		}
		this.$status.set('syncing');
		const build = buildSceneDescription(project, result, { fps });
		const [isAppliedOk, appliedErr, applied] = await blender.applyScene(packagePath, build, options);
		if (!isAppliedOk) {
			this.fail(appliedErr.message);
			return false;
		}
		if (import.meta.env.DEV) console.debug('[film] apply_scene', applied);
		if (applied.camera === 'takenOver') this.leaveCameraToBlender();
		this.$agentScript.set(applied.agentScript?.ran === true ? applied.agentScript : null);
		this.syncedKey = key;
		if (isForced) this.forcedApplies++;
		this.live.sceneApplied(packagePath, sceneSignature(build, String(this.forcedApplies)), applied);
		void this.refreshLinks();
		return true;
	}

	/** The person edited the baked camera in Blender: Follow Marbles goes off, so the next sync leaves their edit alone */
	private leaveCameraToBlender(): void {
		const camera = this.studio.project?.film.camera;
		if (camera == null || !camera.auto) return;
		// Part of the step that was there, as nobody asked for it here: an Undo of its own would turn Follow back on and drop the edit
		this.studio.execute([{ type: 'updateFilm', film: { camera: { ...camera, auto: false } } }], { amend: true });
		this.studio.notify('The camera was changed in Blender, so Follow Marbles is off and the edit stays. Turning it on follows the marbles again and discards the edit.');
	}

	private async renderPreview(): Promise<void> {
		const generation = ++this.generation;
		const opened = this.opened;
		if (!(await this.sync())) {
			this.clearOrbit();
			return;
		}
		const packagePath = this.studio.$path.get();
		if (packagePath == null || generation !== this.generation) return;
		const time = this.studio.$playhead.get();
		this.$status.set('rendering');
		const [isFrameOk, frameErr, frame] = await blender.previewFrame(packagePath, { time, width: 540 });
		if (opened !== this.opened) return;
		if (!isFrameOk) {
			this.fail(frameErr.message);
			return;
		}
		this.$error.set(null);
		this.$preview.set(toPreview(frame, this.studio.simulation.$result.get()?.revision ?? 0));
		this.$status.set('ready');
		if (this.orbitEndedAt != null && generation > this.orbitEndedAt) this.clearOrbit();
	}

	clearOrbit(): void {
		this.orbitEndedAt = null;
		this.$orbit.set(null);
	}

	private fail(message: string): void {
		this.clearOrbit();
		this.$error.set(message);
		this.$status.set('error');
	}
}

export type TFilmStatus = 'idle' | 'unavailable' | 'missing' | 'starting' | 'syncing' | 'rendering' | 'ready' | 'error';

export interface TFilmPreview {
	url: string;
	idUrl: string;
	ids: Record<string, string>;
	width: number;
	height: number;
	time: number;
	revision: number;
	renderMs: number;
}

export interface TFilmClip {
	/** Absolute path of the contact sheet, a JPEG */
	sheetPath: string;
	/** Absolute path of the silent MP4, null on a Mac without FFmpeg */
	moviePath: string | null;
	movieError?: string;
	/** Seconds of each frame shown */
	times: number[];
	/** Frames that hadn't rendered when the wait ran out */
	missing: number;
	fps: number;
	/** The fps asked was lowered so the frames fit one sheet */
	isLowered: boolean;
}

export interface TThemeStills {
	project: TProject;
	time: number;
	/** Asset URLs by theme key */
	urls: Record<string, string>;
}

export interface TOpeningFrameStill {
	url: string;
	width: number;
	height: number;
}

export interface TFilmLink {
	link: 'linked' | 'unlinked';
	/** Why a holder is unlinked: `marked`, `transform` or `keyframes` */
	reason: string | null;
}

interface TIdPixels {
	url: string;
	width: number;
	height: number;
	data: Uint8ClampedArray;
}

function toPreview(frame: TPreviewFrameResult, revision: number): TFilmPreview {
	// Note: no query string for cache busting. Tauri's asset protocol reads it as part of the file path, and
	// the worker writes every render under a new file name anyway.
	return {
		url: convertFileSrc(frame.path),
		idUrl: convertFileSrc(frame.idPath),
		ids: frame.ids,
		width: frame.width,
		height: frame.height,
		time: frame.time,
		revision,
		renderMs: frame.renderMs
	};
}

/**
 * Decodes the object ID image from its bytes. Drawing an asset-protocol `<img>` into a canvas can taint it,
 * so the pixels are read from a fetched blob, which is never cross-origin.
 */
async function loadIdPixels(url: string): Promise<TResult<TIdPixels, Error>> {
	try {
		const response = await fetch(url);
		if (!response.ok) return Err(new Error(`What's under the pointer couldn't be read from the frame (status ${response.status}). Click again.`));
		const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
		const canvas = document.createElement('canvas');
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		const context = canvas.getContext('2d', { willReadFrequently: true });
		if (context == null) return Err(new Error("What's under the pointer couldn't be read from the frame. Click again."));
		context.drawImage(bitmap, 0, 0);
		bitmap.close();
		return Ok({ url, width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data });
	} catch (error) {
		return Err(error instanceof Error ? error : new Error(String(error)));
	}
}
