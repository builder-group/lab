import type { TProject } from '@/modules/project';

export type TRenderPreset = 'draft' | 'final';

/** Engine a film renders with; the draft preset always uses Workbench */
export type TFilmEngine = 'eevee' | 'cycles' | 'workbench';

export interface TRenderPresetInfo {
	id: TRenderPreset;
	label: string;
	/** Short side of the film in pixels; the long side follows the project frame */
	shortSide: number;
	fps: number;
	engine: TFilmEngine;
	/** What sets the preset apart in the picker, beside its size: `Flat Light`, `60 fps` */
	detail?: string;
}

/**
 * Export qualities from words.md: Draft to check motion in seconds, in flat colors without lighting (Workbench), and
 * Final for the film (Eevee). Blender itself is there for other renderers and sizes.
 */
export const renderPresets: readonly TRenderPresetInfo[] = [
	{ id: 'draft', label: 'Draft', shortSide: 720, fps: 30, engine: 'workbench', detail: 'Flat Light' },
	{ id: 'final', label: 'Final', shortSide: 1080, fps: 30, engine: 'eevee' }
];

export function getRenderPreset(id: TRenderPreset): TRenderPresetInfo {
	return renderPresets.find((preset) => preset.id === id) ?? (renderPresets[1] as TRenderPresetInfo);
}

export function renderFps(project: Pick<TProject, 'film'>): number {
	return getRenderPreset(project.film.quality).fps;
}

/** Quality picker entry: `Draft · 720p · Flat Light`, `Final · 1080p` */
export function renderPresetOption(preset: TRenderPresetInfo): string {
	const size = `${preset.label} · ${preset.shortSide}p`;
	return preset.detail != null ? `${size} · ${preset.detail}` : size;
}

/** Film size in pixels for a frame aspect, with even sides as video encoders expect */
export function filmSize(frame: { width: number; height: number }, preset: TRenderPreset): { width: number; height: number } {
	const { shortSide } = getRenderPreset(preset);
	const isPortrait = frame.height >= frame.width;
	const longSide = even((shortSide * Math.max(frame.width, frame.height)) / Math.min(frame.width, frame.height));
	return isPortrait ? { width: shortSide, height: longSide } : { width: longSide, height: shortSide };
}

/** Frames of a film from frame 0 through the frame showing `duration` */
export function filmFrameCount(duration: number, fps: number): number {
	return Math.max(1, Math.round(duration * fps) + 1);
}

/** A per-frame time measured by an earlier film render */
export interface TMeasuredRender {
	preset: TRenderPreset;
	engine: TFilmEngine;
	msPerFrame: number;
	/** Pixels per frame of that render */
	pixels: number;
	/** Film's background frames of the scene that render exported, as they were then, which `estimateExport` scales by */
	background?: TBackgroundPace | null;
}

/** How long Film's background render took a frame of a scene lately, and its frames' size: the scene's own cost */
export interface TBackgroundPace {
	frameMs: number;
	width: number;
	height: number;
}

export interface TExportEstimate {
	frames: number;
	msPerFrame: number | null;
	seconds: number | null;
	/**
	 * `scene` from this scene's background frames against the last render's, `measured` from an earlier film render
	 * with this engine, `preview` scaled from the playhead preview, `typical` from Workbench times measured on the
	 * reference fixtures
	 */
	basis: 'scene' | 'measured' | 'preview' | 'typical' | 'none';
}

// Encoding and muxing after the last frame, relative to the render time
const ENCODE_OVERHEAD = 0.05;
// Draft (Workbench) films at 720x1280 measured 53 ms per frame for reference-20 and 70 ms for Jingle Bells
const WORKBENCH_TYPICAL_MS = 70;
const WORKBENCH_TYPICAL_PIXELS = 720 * 1280;

/**
 * Estimated export time: frame count times the per-frame time. The last film render of this quality on this Mac
 * grounds it, as the same Blender on the same machine made it; what the scene costs since is read from Film's
 * background frames, which render the same look small: a scene whose background frames take twice as long as the
 * ones of the last render's scene takes about twice as long to export, as fog or many Decor items do. Without
 * background frames the last render scales by pixel count alone; without a render the playhead's Eevee preview
 * scales to the film size. Workbench is not comparable with Eevee frames and falls back to its typical time.
 */
export function estimateExport(options: {
	duration: number;
	frame: { width: number; height: number };
	preset: TRenderPreset;
	measured?: TMeasuredRender | null;
	preview?: { renderMs: number; width: number; height: number } | null;
	background?: TBackgroundPace | null;
}): TExportEstimate {
	const { preset, measured, preview, background } = options;
	const { engine, fps } = getRenderPreset(preset);
	const frames = filmFrameCount(options.duration, fps);
	const size = filmSize(options.frame, preset);
	const pixels = size.width * size.height;
	let msPerFrame: number | null = null;
	let basis: TExportEstimate['basis'] = 'none';
	const then = measured?.background;
	if (measured != null && measured.engine === engine && engine !== 'workbench' && measured.pixels > 0 && then != null && isPace(then) && background != null && isPace(background)) {
		// Per pixel, a film frame costs what it did against a background frame at the last render
		const ratio = measured.msPerFrame / measured.pixels / (then.frameMs / (then.width * then.height));
		msPerFrame = ratio * (background.frameMs / (background.width * background.height)) * pixels;
		basis = 'scene';
	} else if (measured != null && measured.engine === engine && measured.pixels > 0) {
		msPerFrame = measured.msPerFrame * (pixels / measured.pixels);
		basis = 'measured';
	} else if (engine === 'workbench') {
		msPerFrame = WORKBENCH_TYPICAL_MS * (pixels / WORKBENCH_TYPICAL_PIXELS);
		basis = 'typical';
	} else if (preview != null && preview.renderMs > 0 && preview.width * preview.height > 0) {
		msPerFrame = preview.renderMs * (pixels / (preview.width * preview.height));
		basis = 'preview';
	}
	const seconds = msPerFrame == null ? null : ((frames * msPerFrame) / 1000) * (1 + ENCODE_OVERHEAD);
	return { frames, msPerFrame, seconds, basis };
}

function isPace(pace: TBackgroundPace): boolean {
	return pace.frameMs > 0 && pace.width * pace.height > 0;
}

/** Frames done before a render's own pace counts: its first frames load the scene and compile shaders */
export const STEADY_FRAMES = 3;

/**
 * Seconds left of a running render: from its own pace once `STEADY_FRAMES` are done, else what the estimate before it
 * started has left after the time gone, or null without either
 */
export function exportTimeLeft(job: { frame: number | null; frames: number | null; msPerFrame: number | null; estimateSeconds: number | null; elapsedSeconds: number }): { seconds: number; basis: 'pace' | 'estimate' } | null {
	if (job.frames != null && job.frame != null && job.frame >= STEADY_FRAMES) {
		const seconds = remainingExportSeconds({ frame: job.frame, frames: job.frames, msPerFrame: job.msPerFrame });
		if (seconds != null) return { seconds, basis: 'pace' };
	}
	if (job.estimateSeconds == null) return null;
	return { seconds: Math.max(0, job.estimateSeconds - job.elapsedSeconds), basis: 'estimate' };
}

/** Remaining seconds of a running render from its rate so far, or null before the first frame */
export function remainingExportSeconds(progress: { frame: number | null; frames: number; msPerFrame: number | null }): number | null {
	if (progress.msPerFrame == null || progress.frame == null) return null;
	const left = Math.max(0, progress.frames - progress.frame);
	return ((left * progress.msPerFrame) / 1000) * (1 + ENCODE_OVERHEAD);
}

/** Rough duration for estimates, like Finder's copy sheet: `Less than a minute`, `About 4 minutes`, `About 1 h 20 min` */
export function formatEstimate(seconds: number): string {
	if (seconds < 60) return 'Less than a minute';
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return minutes === 1 ? 'About 1 minute' : `About ${minutes} minutes`;
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest === 0 ? `About ${hours} h` : `About ${hours} h ${rest} min`;
}

/** File name without folders, made safe and ending in `.mp4` */
export function filmFileName(name: string): string {
	const base = (name.split('/').pop() ?? '').replace(/\.mp4$/i, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
	return `${base.length > 0 ? base : 'Film'}.mp4`;
}

function even(value: number): number {
	return Math.round(value / 2) * 2;
}
