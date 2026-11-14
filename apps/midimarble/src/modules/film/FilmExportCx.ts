import { createState } from 'feature-state';
import type { StudioCx } from '@/modules/studio';
import { host } from '@/environment';
import { blender, renderFilm, type TExportedFilm } from '@/modules/blender';
import { soundtrackProject } from '@/modules/music';
import { estimateExport, filmFileName, getRenderPreset, rangeFileName, snapFilmRange, type TExportEstimate, type TFilmRange, type TMeasuredRender, type TRenderPreset } from '@/modules/scene';

const MEASURED_KEY = 'midimarble-v4:measured-export';
const RENDERS_FOLDER = 'renders';
/** A render this short says little about a frame's time: its first frames load the scene and compile shaders */
const MEASURE_MIN_FRAMES = 90;

/**
 * Film export: the settings of the export sheet and the render job it starts. The job keeps running when the
 * sheet closes; the toolbar activity view shows its progress like Xcode.
 */
export class FilmExportCx {
	readonly $isSheetOpen = createState(false);
	readonly $settings = createState<TExportSettings>({ preset: 'final', fileName: 'Film.mp4', chosenPath: null, range: null });
	readonly $job = createState<TExportJob>(IDLE_JOB);
	/** Per-frame times of the last film render of each quality on this Mac, for the estimate */
	readonly $measured = createState<Partial<Record<TRenderPreset, TMeasuredRender>>>(readMeasured());

	private abort: AbortController | null = null;

	constructor(private readonly studio: StudioCx) {}

	get isAvailable(): boolean {
		return blender.isAvailable();
	}

	get isRunning(): boolean {
		const phase = this.$job.get().phase;
		return phase === 'preparing' || phase === 'rendering' || phase === 'encoding';
	}

	openSheet(): void {
		const project = this.studio.project;
		if (project == null) return;
		if (!this.isRunning && this.$job.get().phase !== 'done') {
			// Like Logic's bounce of the cycle range, a Repeat Range that's on is what the sheet offers first
			const range = this.repeatRange();
			this.$settings.set((settings) => ({
				...settings,
				preset: chosenQuality(project.id) ?? 'draft',
				...withRange(settings.chosenPath == null ? { ...settings, fileName: filmFileName(project.title) } : settings, range)
			}));
		}
		this.$isSheetOpen.set(true);
	}

	/** The whole film or a stretch of it; the name follows, in a location the person chose too, so a stretch never replaces the film */
	chooseRange(range: TFilmRange | null): void {
		this.$settings.set((settings) => ({ ...settings, ...withRange(settings, range) }));
	}

	/** The Repeat Range while it's on, inside the film: the stretch the sheet can export */
	repeatRange(): TFilmRange | null {
		const repeat = this.studio.$repeatRange.get();
		const end = this.filmDuration();
		if (repeat == null || !repeat.isOn || repeat.projectId !== this.studio.project?.id || repeat.start >= end) return null;
		return { from: repeat.start, to: Math.min(repeat.end, end) };
	}

	/** How long the film runs, as the export renders it */
	filmDuration(): number {
		return this.studio.simulation.$result.get()?.duration ?? this.studio.project?.length ?? 0;
	}

	/** How long the export takes with these settings, before it starts: what the sheet shows and an agent's reply says */
	estimate(settings: TExportSettings = this.$settings.get()): TExportEstimate | null {
		const project = this.studio.project;
		if (project == null) return null;
		const preset = settings.preset;
		return estimateExport({
			duration: settings.range != null ? settings.range.to - settings.range.from : this.filmDuration(),
			frame: project.format,
			preset,
			measured: this.$measured.get()[preset],
			preview: this.studio.film.$preview.get(),
			background: this.studio.film.live.$pace.get()
		});
	}

	/** Another project opened: a path chosen for the last one never receives this one's film */
	forgetChosenPath(): void {
		this.updateSettings({ chosenPath: null });
	}

	closeSheet(): void {
		this.$isSheetOpen.set(false);
		// A finished or failed job is dismissed with the sheet; a running one continues in the toolbar
		if (!this.isRunning) this.$job.set(IDLE_JOB);
	}

	updateSettings(patch: Partial<TExportSettings>): void {
		this.$settings.set((settings) => ({ ...settings, ...patch }));
	}

	/** The person's choice in the sheet, which it opens on next time for this project */
	chooseQuality(preset: TRenderPreset): void {
		this.updateSettings({ preset });
		const project = this.studio.project;
		if (project == null) return;
		try {
			localStorage.setItem(`${CHOSEN_QUALITY_KEY}${project.id}`, preset);
		} catch {
			// Storage can be unavailable; the sheet then opens on Draft again
		}
	}

	/** Save panel for the film; the package's Renders folder is the default location */
	async chooseLocation(): Promise<void> {
		const packagePath = this.studio.$path.get();
		if (packagePath == null) return;
		const path = await host.chooseFilmPath(`${packagePath}/${RENDERS_FOLDER}/${this.$settings.get().fileName}`);
		if (path == null) return;
		this.updateSettings({ fileName: filmFileName(path), chosenPath: path });
	}

	async start(): Promise<void> {
		const project = this.studio.project;
		const packagePath = this.studio.$path.get();
		if (project == null || packagePath == null || this.isRunning) return;
		// A stretch starts and ends on the frames it renders, so its sound and Text line up with them to the sample
		const asked = this.$settings.get();
		const settings = { ...asked, range: snapFilmRange(asked.range, getRenderPreset(asked.preset).fps) };
		const output = resolveFilmOutput(packagePath, settings);
		const abort = new AbortController();
		this.abort = abort;
		const startedAt = Date.now();
		const estimate = this.estimate(settings);
		// The scene's own pace as this film starts, which its measured time is set against next time
		const background = this.studio.film.live.$pace.get();
		this.$job.set({ ...IDLE_JOB, phase: 'preparing', step: 'Preparing the film…', startedAt, outsidePackage: output.outsidePackage, preset: settings.preset, range: settings.range, estimateSeconds: estimate?.seconds ?? null, estimateBasis: estimate?.basis ?? 'none' });

		// Blender renders the film alone: background preview frames at the same time nearly doubled each frame
		this.studio.film.live.pauseForFilm(true);
		try {
			const isPrepared = await this.studio.film.prepareRender();
			// Canceled while preparing: Cancel already said so, and the job may be another export's by now
			if (abort.signal.aborted) return;
			if (!isPrepared) {
				this.fail(this.studio.film.$error.get() ?? "Blender couldn't prepare the film. Export again; if it fails twice, quit and reopen MidiMarble.");
				return;
			}
			this.$job.set({ ...this.$job.get(), step: 'Adding the song…' });
			const [isRenderedOk, renderedErr, result] = await renderFilm(packagePath, project, {
				resolveSourceUrl: this.studio.resolveSourceUrl,
				soundtrack: soundtrackProject(project, this.studio.$mix.get()),
				preset: settings.preset,
				range: settings.range,
				outputPath: output.relativePath,
				// The worker writes inside the package; a location outside it receives a copy when the film is done
				destinationPath: output.outsidePackage ? (settings.chosenPath ?? undefined) : undefined,
				signal: abort.signal,
				onStarted: (started) => {
					if (import.meta.env.DEV) console.debug('[export] started', started);
					this.$job.set({ ...this.$job.get(), phase: 'rendering', step: null, frames: started.frames, frame: 0 });
				},
				onProgress: (progress) => {
					this.$job.set({
						...this.$job.get(),
						phase: progress.progress >= 0.95 || progress.phase === 'encoding' ? 'encoding' : 'rendering',
						frame: progress.frame,
						frames: progress.frames,
						msPerFrame: progress.msPerFrame,
						progress: progress.progress
					});
				}
			});
			this.abort = null;
			if (!isRenderedOk) {
				if (abort.signal.aborted) this.$job.set({ ...this.$job.get(), phase: 'canceled' });
				else this.fail(renderedErr.message);
				return;
			}
			if (import.meta.env.DEV) console.debug('[export] done', result);
			this.remember(settings.preset, result, background);
			this.$job.set({ ...this.$job.get(), phase: 'done', progress: 1, result, finishedAt: Date.now() });
		} finally {
			// Only the export still current lets the background frames go on, not one canceled while another started
			if (this.abort == null || this.abort === abort) this.studio.film.live.pauseForFilm(false);
		}
	}

	cancel(): void {
		this.abort?.abort();
		if (this.$job.get().phase === 'preparing') this.$job.set({ ...this.$job.get(), phase: 'canceled' });
	}

	private fail(message: string): void {
		this.abort = null;
		this.$job.set({ ...this.$job.get(), phase: 'failed', error: message });
	}

	private remember(preset: TRenderPreset, result: TExportedFilm, background: TMeasuredRender['background']): void {
		if (!(result.msPerFrame > 0) || result.frames < MEASURE_MIN_FRAMES) return;
		const measured = { ...this.$measured.get(), [preset]: { preset, engine: result.engine, msPerFrame: result.msPerFrame, pixels: result.width * result.height, background } };
		this.$measured.set(measured);
		try {
			localStorage.setItem(MEASURED_KEY, JSON.stringify(measured));
		} catch {
			// Storage can be unavailable; the next estimate then comes from the preview
		}
	}
}


export interface TExportSettings {
	preset: TRenderPreset;
	/** File name of the film, ending in `.mp4` */
	fileName: string;
	/** Absolute path from the save panel, if one was chosen */
	chosenPath: string | null;
	/** The stretch of the film to export; null for the whole film */
	range: TFilmRange | null;
}

export interface TExportJob {
	phase: 'idle' | 'preparing' | 'rendering' | 'encoding' | 'done' | 'failed' | 'canceled';
	/** What happens before frames render, such as updating the scene */
	step: string | null;
	startedAt: number | null;
	finishedAt: number | null;
	frame: number | null;
	frames: number | null;
	msPerFrame: number | null;
	/** 0 to 1; rendering covers 0 to 0.95, encoding the rest */
	progress: number;
	result: TExportedFilm | null;
	error: string | null;
	/** The save panel pointed outside the package; the film was written to the package's Renders folder */
	outsidePackage: boolean;
	preset: TRenderPreset | null;
	/** The stretch exported; null for the whole film */
	range: TFilmRange | null;
	/** Seconds the export was estimated to take as it started, and from what */
	estimateSeconds: number | null;
	estimateBasis: TExportEstimate['basis'];
}

/** A first film should be quick to check, so the sheet opens on Draft until the person chooses for this project */
const CHOSEN_QUALITY_KEY = 'midimarble-v4:export-quality:';

function chosenQuality(projectId: string): TRenderPreset | null {
	try {
		const chosen = localStorage.getItem(`${CHOSEN_QUALITY_KEY}${projectId}`);
		return chosen === 'draft' || chosen === 'final' ? chosen : null;
	} catch {
		return null;
	}
}

const IDLE_JOB: TExportJob = {
	phase: 'idle',
	step: null,
	startedAt: null,
	finishedAt: null,
	frame: null,
	frames: null,
	msPerFrame: null,
	progress: 0,
	result: null,
	error: null,
	outsidePackage: false,
	preset: null,
	range: null,
	estimateSeconds: null,
	estimateBasis: 'none'
};

/**
 * Package-relative output path. The worker writes films only inside the package, so a path chosen elsewhere
 * keeps its file name and lands in the Renders folder.
 */
export function resolveFilmOutput(packagePath: string, settings: Pick<TExportSettings, 'fileName' | 'chosenPath'>): { relativePath: string; outsidePackage: boolean } {
	const prefix = `${packagePath.replace(/\/+$/, '')}/`;
	if (settings.chosenPath?.startsWith(prefix) === true) {
		return { relativePath: settings.chosenPath.slice(prefix.length), outsidePackage: false };
	}
	return { relativePath: `${RENDERS_FOLDER}/${filmFileName(settings.fileName)}`, outsidePackage: settings.chosenPath != null };
}

function readMeasured(): Partial<Record<TRenderPreset, TMeasuredRender>> {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(MEASURED_KEY) ?? '{}');
		return value != null && typeof value === 'object' ? (value as Partial<Record<TRenderPreset, TMeasuredRender>>) : {};
	} catch {
		return {};
	}
}

/** The range with the file name it gets: a stretch's own name, kept in the folder a chosen location names */
function withRange(settings: Pick<TExportSettings, 'fileName' | 'chosenPath'>, range: TFilmRange | null): Pick<TExportSettings, 'fileName' | 'chosenPath' | 'range'> {
	const fileName = rangeFileName(settings.fileName, range);
	const folder = settings.chosenPath?.slice(0, settings.chosenPath.lastIndexOf('/') + 1);
	return { range, fileName, chosenPath: folder == null ? null : `${folder}${fileName}` };
}
