import { describe, expect, it } from 'vitest';
import { formatClock } from '@/modules/project';
import { estimateExport, exportTimeLeft, filmFileName, filmFrameCount, filmSize, formatEstimate, getRenderPreset, remainingExportSeconds, renderPresetOption } from '@/modules/scene';
import { resolveFilmOutput } from './FilmExportCx';

const portrait = { width: 9, height: 16 };

describe('filmSize function', () => {
	it('should keep the preset short side and an even long side', () => {
		expect(filmSize(portrait, 'final')).toEqual({ width: 1080, height: 1920 });
		expect(filmSize(portrait, 'draft')).toEqual({ width: 720, height: 1280 });
		expect(filmSize({ width: 16, height: 9 }, 'final')).toEqual({ width: 1920, height: 1080 });
	});
});

describe('estimateExport function', () => {
	it('should count frames from frame 0 through the end', () => {
		expect(filmFrameCount(10, 30)).toBe(301);
		expect(estimateExport({ duration: 10, frame: portrait, preset: 'final' }).frames).toBe(301);
	});

	it('should scale the preview time by pixels to the film size', () => {
		const estimate = estimateExport({
			duration: 10,
			frame: portrait,
			preset: 'final',
			preview: { renderMs: 450, width: 540, height: 960 }
		});
		expect(estimate.basis).toBe('preview');
		expect(estimate.msPerFrame).toBeCloseTo(1800);
		expect(estimate.seconds).toBeCloseTo(301 * 1.8 * 1.05);
	});

	it('should prefer a measured render with the same engine over the preview', () => {
		const estimate = estimateExport({
			duration: 2,
			frame: portrait,
			preset: 'final',
			measured: { preset: 'final', engine: 'eevee', msPerFrame: 900, pixels: 1080 * 1920 },
			preview: { renderMs: 450, width: 540, height: 960 }
		});
		expect(estimate.basis).toBe('measured');
		expect(estimate.msPerFrame).toBeCloseTo(900);
	});

	it('should report no estimate without a measurement or a preview', () => {
		const estimate = estimateExport({ duration: 2, frame: portrait, preset: 'final', measured: { preset: 'final', engine: 'cycles', msPerFrame: 100, pixels: 1 } });
		expect(estimate).toMatchObject({ basis: 'none', seconds: null });
	});

	it("should scale the last render by this scene's background frames against that render's", () => {
		const measured = { preset: 'final' as const, engine: 'eevee' as const, msPerFrame: 3000, pixels: 1080 * 1920, background: { frameMs: 300, width: 360, height: 640 } };
		// The same scene: the last render's time per frame
		expect(estimateExport({ duration: 10, frame: portrait, preset: 'final', measured, background: { frameMs: 300, width: 360, height: 640 } })).toMatchObject({ basis: 'scene', msPerFrame: 3000 });
		// Fog made the background frames 2.5 times slower: the film takes 2.5 times as long
		const foggy = estimateExport({ duration: 10, frame: portrait, preset: 'final', measured, background: { frameMs: 750, width: 360, height: 640 } });
		expect(foggy.msPerFrame).toBeCloseTo(7500);
		expect(foggy.seconds).toBeCloseTo(301 * 7.5 * 1.05);
		// Without background frames, the last render alone
		expect(estimateExport({ duration: 10, frame: portrait, preset: 'final', measured })).toMatchObject({ basis: 'measured', msPerFrame: 3000 });
	});

	it('should estimate a draft from the Eevee preview until a draft has rendered, then from that draft', () => {
		const preview = { renderMs: 450, width: 540, height: 960 };
		const first = estimateExport({ duration: 10, frame: portrait, preset: 'draft', preview });
		expect(first.basis).toBe('preview');
		expect(first.frames).toBe(301);
		expect(first.msPerFrame).toBeCloseTo(450 * ((720 * 1280) / (540 * 960)));
		const measured = estimateExport({
			duration: 10,
			frame: portrait,
			preset: 'draft',
			measured: { preset: 'draft', engine: 'eevee', msPerFrame: 300, pixels: 720 * 1280 },
			preview
		});
		expect(measured).toMatchObject({ basis: 'measured', msPerFrame: 300 });
	});
});

describe('draft preset', () => {
	it('should render in Eevee, as Final does, and set Draft apart by its size in the picker', () => {
		expect(getRenderPreset('draft').engine).toBe('eevee');
		expect(renderPresetOption(getRenderPreset('draft'))).toBe('Draft · 720p');
		expect(renderPresetOption(getRenderPreset('final'))).toBe('Final · 1080p');
	});
});

describe('export progress formatting', () => {
	it('should estimate the remaining time from the frames left', () => {
		expect(remainingExportSeconds({ frame: 100, frames: 300, msPerFrame: 500 })).toBeCloseTo(105);
		expect(remainingExportSeconds({ frame: null, frames: 300, msPerFrame: null })).toBeNull();
	});

	it("should tell the time left from the estimate until the render's own pace is steady", () => {
		const job = { frames: 300, msPerFrame: 9000, estimateSeconds: 900, elapsedSeconds: 60 };
		expect(exportTimeLeft({ ...job, frame: null })).toEqual({ seconds: 840, basis: 'estimate' });
		// The first frames load the scene and compile shaders, so they don't count yet
		expect(exportTimeLeft({ ...job, frame: 2 })).toEqual({ seconds: 840, basis: 'estimate' });
		expect(exportTimeLeft({ ...job, frame: 100, msPerFrame: 3000 })).toEqual({ seconds: 630, basis: 'pace' });
		expect(exportTimeLeft({ ...job, frame: 1, estimateSeconds: null })).toBeNull();
		expect(exportTimeLeft({ ...job, frame: null, elapsedSeconds: 2000 })?.seconds).toBe(0);
	});

	it('should format rough estimates and clock durations', () => {
		expect(formatEstimate(20)).toBe('Less than a minute');
		expect(formatEstimate(250)).toBe('About 4 minutes');
		expect(formatEstimate(4800)).toBe('About 1 h 20 min');
		expect(formatClock(42)).toBe('0:42');
		expect(formatClock(3729)).toBe('1:02:09');
	});
});

describe('film output', () => {
	it('should make a safe mp4 file name', () => {
		expect(filmFileName('/Users/me/Movies/Jingle: Bells.mp4')).toBe('Jingle Bells.mp4');
		expect(filmFileName('')).toBe('Film.mp4');
	});

	it('should keep a path inside the package and fall back to Renders outside it', () => {
		expect(resolveFilmOutput('/p/Song.marble', { fileName: 'A.mp4', chosenPath: '/p/Song.marble/renders/A.mp4' })).toEqual({ relativePath: 'renders/A.mp4', outsidePackage: false });
		expect(resolveFilmOutput('/p/Song.marble', { fileName: 'B.mp4', chosenPath: '/Users/me/Movies/B.mp4' })).toEqual({ relativePath: 'renders/B.mp4', outsidePackage: true });
		expect(resolveFilmOutput('/p/Song.marble', { fileName: 'C', chosenPath: null })).toEqual({ relativePath: 'renders/C.mp4', outsidePackage: false });
	});
});
