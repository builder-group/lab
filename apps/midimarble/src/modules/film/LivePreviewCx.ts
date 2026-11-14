import { createState } from 'feature-state';
import { Err, Ok, type TResult } from 'tuple-result';
import { blender, type TApplySceneResult } from '@/modules/blender';
import type { TBackgroundPace } from '@/modules/scene';
import { frameIndexAt, LIVE_PREVIEW_FPS, LIVE_PREVIEW_LEAD, LIVE_PREVIEW_WIDTH, previewFrameOrder, previewTimeline, type TLivePreviewFrames } from './live-preview';

const STORAGE_KEY = 'mm.renderedPreview';
const POLL_MS = 400;
/** Milliseconds without an edit, a scrub or playback before the job renders again, like Final Cut's background render */
const IDLE_MS = 1500;
/** A finished job restarts at most this often for frames it has not rendered yet */
const RESTART_MS = 3000;
/** A running job whose status has not changed for this long is taken as stopped; its first Eevee frames can take a while */
const SILENT_MS = 60_000;

/**
 * Blender's look of Film in the background, like Final Cut's and After Effects' background render: after each scene
 * sync a separate Blender process renders small frames with Fast lighting from where the playhead rests, ahead first,
 * then outward. Film plays them where they exist and draws the app's look where not. The job pauses
 * while the person presses, drags, scrubs, edits or plays, and goes on from where the playhead rests a moment after. It
 * never chases playback, which it can't keep up with, so what's rendered stays one stretch around the latest pause.
 */
export class LivePreviewCx {
	/** Whether Film shows Blender's look: the View menu's Rendered Preview, on by default; off also saves CPU and battery */
	readonly $enabled = createState(readIsRenderedPreview());
	/** Frames of the current scene on disk */
	readonly $frames = createState<TLivePreviewFrames | null>(null);
	/** Whether the job is rendering now, for the Blender chip and the render bar's tooltip */
	readonly $isRendering = createState(false);
	/**
	 * How long the job took a frame lately, the scene's own cost, for the export estimate. It stays through a scene
	 * change until the new scene's frames say, as most edits change the cost little
	 */
	readonly $pace = createState<TBackgroundPace | null>(null);

	private packagePath: string | null = null;
	private signature: string | null = null;
	private timeline: { fps: number; startTime: number; total: number } | null = null;
	private isActive = false;
	private isRunning = false;
	private isStarting = false;
	private isWorking = false;
	private isHeld = false;
	/** A film is exporting: no background job runs, as Blender's frames for the film are the ones that matter now */
	private isFilmExporting = false;
	private lastStartAt = -Infinity;
	private failedSignature: string | null = null;
	private pid: number | null = null;
	/** Frames an agent's clip waits for, rendered before any other, whether Film is open or not */
	private clipFrames: number[] = [];
	private pollTimer: ReturnType<typeof setInterval> | undefined;
	private idleTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly source: { getPlayhead: () => number; isPlaying: () => boolean }) {}

	/** The scene Blender has now; a new signature starts a new job and the old frames stop showing */
	sceneApplied(packagePath: string, signature: string, applied: Pick<TApplySceneResult, 'fps' | 'frameStart' | 'frameEnd'>): void {
		if (this.signature === signature && this.packagePath === packagePath) return;
		this.stopJob();
		this.packagePath = packagePath;
		this.signature = signature;
		this.timeline = previewTimeline(applied);
		const { fps, startTime, total } = this.timeline;
		this.$frames.set({ signature, folder: '', fps, startTime, total, rendered: new Set() });
		void this.refresh();
		this.ensureJob(true);
	}

	/** Film is open; outside it the job stops and its frames stay for later */
	setActive(isActive: boolean): void {
		this.isActive = isActive;
		if (isActive) this.ensureJob(true);
		else this.stopJob();
	}

	setEnabled(isEnabled: boolean): void {
		this.$enabled.set(isEnabled);
		writeIsRenderedPreview(isEnabled);
		if (isEnabled) this.ensureJob(true);
		else this.stopJob();
	}

	/** The person is working: the job holds still, keeping its scene and shaders, and goes on from the playhead a moment after they stop */
	pauseForWork(): void {
		clearTimeout(this.idleTimer);
		this.idleTimer = setTimeout(() => this.resume(), IDLE_MS);
		if (this.isWorking) return;
		this.isWorking = true;
		this.updateIsRendering();
		if (this.isRunning) this.sendTarget(this.target());
	}

	/**
	 * The worker shows another scene for a while, such as a theme's still for the Theme picker: no job starts, so none
	 * copies that scene under this one's signature. A running job keeps its own copy and goes on
	 */
	hold(isHeld: boolean): void {
		this.isHeld = isHeld;
		if (!isHeld) this.ensureJob(true);
	}

	/**
	 * A film export started or ended. While it runs the background job stops, as Blender rendering both at once nearly
	 * doubled each film frame; an agent's clip still renders when asked. It goes on from the playhead after
	 */
	pauseForFilm(isExporting: boolean): void {
		this.isFilmExporting = isExporting;
		if (isExporting) this.stopJob();
		else this.ensureJob(true);
	}

	/** Frames per second, the time of frame 0 and the frame count of the scene's frames, once a scene is applied */
	get frameTimeline(): { fps: number; startTime: number; total: number } | null {
		return this.timeline;
	}

	/**
	 * Renders frames of the current scene before any other, for an agent's clip, whether Film is open or not, as the
	 * job renders every frame: same look, same files. Answers once they are all on disk, or with those there when
	 * `limitMs` runs out
	 */
	async renderFrames(indices: number[], limitMs: number): Promise<TResult<{ folder: string; rendered: ReadonlySet<number> }, Error>> {
		const packagePath = this.packagePath;
		const signature = this.signature;
		if (packagePath == null || signature == null || !blender.isAvailable()) return Err(new Error("Blender hasn't shown this film yet. Open Film or run preview_frame once, then try again."));
		if (signature === this.failedSignature) return Err(new Error("Blender's background render failed for this scene. preview_frame still shows single frames; film.restartBlender may help."));
		this.clipFrames = indices;
		try {
			const deadline = Date.now() + limitMs;
			if (this.isRunning) this.sendTarget(this.target());
			for (;;) {
				const [isListedOk, listedErr, listed] = await blender.previewFrames(packagePath, signature);
				if (signature !== this.signature) return Err(new Error('The film changed while its frames rendered. Try again once it has settled.'));
				if (!isListedOk) return Err(new Error(listedErr.message));
				const rendered = new Set(listed.frames);
				if (indices.every((index) => rendered.has(index)) || Date.now() > deadline) return Ok({ folder: listed.folder, rendered });
				if (listed.status?.state === 'failed' && listed.status.pid === this.pid) return Err(new Error(`Blender's background render failed: ${listed.status.error ?? 'no reason given'}.`));
				// A job that ended, or none yet: one for the clip
				if (!this.isRunning && !this.isStarting) {
					await this.start();
					if (signature === this.signature && !this.isRunning) return Err(new Error("Blender's background render didn't start. preview_frame still shows single frames."));
					continue;
				}
				await new Promise((resolve) => setTimeout(resolve, POLL_MS));
			}
		} finally {
			this.clipFrames = [];
			// Back to the playhead's frames, or done when Film isn't open
			if (this.isRunning) {
				if (this.canRender()) this.sendTarget(this.target());
				else this.stopJob();
			}
		}
	}

	/** Stops the job and forgets the scene, when the project closes */
	close(): void {
		clearTimeout(this.idleTimer);
		this.isWorking = false;
		this.stopJob();
		this.packagePath = null;
		this.signature = null;
		this.timeline = null;
		this.failedSignature = null;
		this.$frames.set(null);
		// The next project's estimate reads its own scene's pace, never this one's
		this.$pace.set(null);
	}

	// MARK: - Internals

	private canRender(): boolean {
		return this.isActive && this.$enabled.get() && this.packagePath != null && this.signature != null && this.signature !== this.failedSignature && blender.isAvailable();
	}

	/** The idle timer ran out: the job goes on from where the playhead rests; during playback it waits for the stop */
	private resume(): void {
		if (this.source.isPlaying()) return;
		this.isWorking = false;
		this.updateIsRendering();
		if (this.isRunning) this.sendTarget(this.target());
		else this.ensureJob(true);
	}

	/**
	 * What the job renders next: a clip's frames first, then from the playhead while Film shows them. The person's
	 * work pauses it, but not a clip, which an agent waits for and which takes seconds
	 */
	private target(): { order: number[]; paused: boolean } {
		const timeline = this.timeline;
		const clip = this.clipFrames;
		if (this.isWorking && clip.length === 0) return { order: [], paused: true };
		if (timeline == null) return { order: clip, paused: false };
		const around = this.canRender() ? previewFrameOrder(frameIndexAt(this.source.getPlayhead(), timeline.fps, timeline.startTime), timeline.total, LIVE_PREVIEW_LEAD) : [];
		const inClip = new Set(clip);
		return { order: [...clip, ...around.filter((index) => !inClip.has(index))], paused: false };
	}

	/** Starts the job when frames are missing; `force` skips the restart throttle */
	private ensureJob(force: boolean): void {
		const timeline = this.timeline;
		const frames = this.$frames.get();
		if (!this.canRender() || timeline == null || frames == null || this.isRunning || this.isStarting || this.isWorking || this.isHeld || this.isFilmExporting) return;
		if (!force && Date.now() - this.lastStartAt < RESTART_MS) return;
		if (frames.rendered.size >= timeline.total && frames.folder !== '') return;
		void this.start();
	}

	private async start(): Promise<void> {
		const packagePath = this.packagePath;
		const signature = this.signature;
		if (packagePath == null || signature == null) return;
		this.isStarting = true;
		this.lastStartAt = Date.now();
		const [isStartedOk, startedErr, started] = await blender.startPreviewRender(packagePath, {
			signature,
			fps: LIVE_PREVIEW_FPS,
			width: LIVE_PREVIEW_WIDTH,
			...this.target()
		});
		this.isStarting = false;
		if (signature !== this.signature || (!this.canRender() && this.clipFrames.length === 0)) {
			if (isStartedOk) void blender.cancelPreviewRender(packagePath, signature);
			// The scene changed while Blender saved the old one
			this.ensureJob(true);
			return;
		}
		if (!isStartedOk) {
			if (import.meta.env.DEV) console.warn('[live preview] start', startedErr);
			return;
		}
		this.timeline = { fps: started.fps, startTime: started.startTime, total: started.frames };
		this.pid = started.pid;
		this.setRunning(true);
		this.startPolling();
		// The person went back to work, or an agent asked for a clip, while Blender saved the scene
		if (this.isWorking || this.clipFrames.length > 0) this.sendTarget(this.target());
	}

	private sendTarget(target: { order: number[]; paused: boolean }): void {
		const packagePath = this.packagePath;
		const signature = this.signature;
		if (packagePath == null || signature == null) return;
		void blender.targetPreviewRender(packagePath, signature, target).then(([isTargetOk, targetErr]) => {
			if (!isTargetOk && import.meta.env.DEV) console.warn('[live preview] target', targetErr);
		});
	}

	private stopJob(): void {
		clearInterval(this.pollTimer);
		this.pollTimer = undefined;
		if (this.isRunning && this.packagePath != null && this.signature != null) void blender.cancelPreviewRender(this.packagePath, this.signature);
		this.setRunning(false);
	}

	private setRunning(isRunning: boolean): void {
		this.isRunning = isRunning;
		this.updateIsRendering();
	}

	private updateIsRendering(): void {
		this.$isRendering.set(this.isRunning && !this.isWorking);
	}

	private startPolling(): void {
		clearInterval(this.pollTimer);
		this.pollTimer = setInterval(() => void this.refresh(), POLL_MS);
	}

	/** Reads the frames on disk and the job's status */
	private async refresh(): Promise<void> {
		const packagePath = this.packagePath;
		const signature = this.signature;
		const timeline = this.timeline;
		if (packagePath == null || signature == null || timeline == null || !blender.isAvailable()) return;
		const [isListedOk, listedErr, listed] = await blender.previewFrames(packagePath, signature);
		if (signature !== this.signature) return;
		if (!isListedOk) {
			if (import.meta.env.DEV) console.warn('[live preview] frames', listedErr);
			return;
		}
		const current = this.$frames.get();
		if (current == null || current.folder !== listed.folder || current.rendered.size !== listed.frames.length) {
			this.$frames.set({ signature, folder: listed.folder, ...timeline, rendered: new Set(listed.frames) });
		}
		// Only this run's status counts; the folder keeps the status of an earlier run until the new one writes
		const status = listed.status?.pid === this.pid ? listed.status : null;
		// Any run of this scene tells its cost
		const frameMs = listed.status?.frameMs;
		if (frameMs != null && frameMs > 0 && listed.status != null && frameMs !== this.$pace.get()?.frameMs) this.$pace.set({ frameMs, width: listed.status.width, height: listed.status.height });
		// A job stopped without a last word (the worker restarted) leaves a status that no longer updates
		const isSilent = Date.now() - Math.max(this.lastStartAt, (status?.updatedAt ?? 0) * 1000) > SILENT_MS;
		if (this.isRunning && ((status != null && status.state !== 'rendering') || isSilent)) {
			clearInterval(this.pollTimer);
			this.pollTimer = undefined;
			this.setRunning(false);
			if (status?.state === 'failed' || isSilent) {
				// Starting a job that can't run again and again would save the scene each time for nothing
				this.failedSignature = signature;
				if (import.meta.env.DEV) console.warn('[live preview] failed', status?.error ?? 'no status');
			} else {
				this.ensureJob(false);
			}
		}
	}
}

function readIsRenderedPreview(): boolean {
	try {
		return localStorage.getItem(STORAGE_KEY) !== 'off';
	} catch {
		return true;
	}
}

function writeIsRenderedPreview(isRendered: boolean): void {
	try {
		localStorage.setItem(STORAGE_KEY, isRendered ? 'on' : 'off');
	} catch {
		// A blocked storage keeps the choice for this session only
	}
}
