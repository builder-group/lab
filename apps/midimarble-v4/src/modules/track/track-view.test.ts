import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHistory, createMarble, createProject, type TProject } from '@/modules/project';
import { worldToScreen, type TView } from '@/modules/scene';
import type { TSimulationResult } from '@/modules/simulation';
import { StudioCx } from '@/modules/studio';
import { createFreePiece, displayPiece } from '@/modules/building';
import { TrackCx } from './TrackCx';
import { canvasPadding, READABLE_SCALES } from './building-view';

// Where the wall's view goes as a person opens a project and builds: one TrackCx on a headless canvas, its glides run
// frame by frame

vi.mock('three', async (original) => {
	const three = await original<typeof import('three')>();
	class HeadlessRenderer {
		setClearColor(): void {}
		setPixelRatio(): void {}
		setSize(): void {}
		render(): void {}
		dispose(): void {}
	}
	return { ...three, WebGLRenderer: HeadlessRenderer };
});

const viewport = { width: 448, height: 442 };
let frames: FrameRequestCallback[] = [];
let isReducedMotion = false;

function runFrame(): void {
	const due = frames;
	frames = [];
	for (const frame of due) frame(performance.now() + 16);
}

function runFrames(): void {
	for (let frame = 0; frame < 2000 && frames.length > 0; frame++) runFrame();
}

/** Eight platforms zigzagging down 1.5 m from a release at the top: too tall to read whole at 448 × 442 */
function mounted(): { cx: StudioCx; trackCx: TrackCx; project: TProject; result: TSimulationResult } {
	const created = createProject({ title: 'Song' });
	const marble = createMarble(0, { x: 0, y: 0 });
	const pieces = Array.from({ length: 8 }, (_, index) => createFreePiece('platform', { position: { x: index % 2 === 0 ? -0.05 : 0.05, y: -0.1 - index * 0.2 }, angle: 0 }, []));
	const project: TProject = { ...created, marbles: [marble], track: { ...created.track, pieces } };
	const result = {
		revision: project.revision,
		duration: project.length,
		marbles: [{ marbleId: marble.id, samples: [] }],
		pieces: pieces.map((piece) => displayPiece(piece, { pose: { position: piece.place.kind === 'free' ? piece.place.position : { x: 0, y: 0 }, angle: 0 } })),
		contacts: [],
		hits: [],
		stats: { computeMs: 0, reusedUntil: 0, steps: 0 }
	} as unknown as TSimulationResult;
	const cx = new StudioCx();
	cx.$history.set(createHistory(project));
	cx.simulation.$result.set(result);
	const trackCx = new TrackCx(cx);
	const rect = { top: 0, left: 0, right: viewport.width, bottom: viewport.height, ...viewport };
	const container = { dataset: {}, addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => rect, parentElement: { querySelectorAll: () => [] } } as unknown as HTMLElement;
	trackCx.mount(container, {} as HTMLCanvasElement);
	trackCx.$viewport.set(viewport);
	cx.simulation.$result.set({ ...result });
	runFrames();
	return { cx, trackCx, project, result };
}

/** A build that started with the first `count` pieces, its later ones built since */
function startBuild(cx: StudioCx, trackCx: TrackCx, count: number): void {
	cx.assist.$building.set({} as never);
	const pieces = cx.project?.track.pieces ?? [];
	(trackCx as unknown as { buildCatch: { before: Set<string>; isOn: boolean } }).buildCatch = { before: new Set(pieces.slice(0, count).map((piece) => piece.id)), isOn: true };
}

const screenY = (view: TView, y: number): number => worldToScreen(view, viewport, { x: 0, y }).y;

beforeEach(() => {
	frames = [];
	isReducedMotion = false;
	const context = new Proxy({}, { get: () => () => {}, set: () => true });
	const raf = (callback: FrameRequestCallback): number => frames.push(callback);
	vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
	vi.stubGlobal('window', { matchMedia: () => ({ matches: isReducedMotion, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: raf });
	vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#efeae1' }));
	vi.stubGlobal('ResizeObserver', class {
		observe(): void {}
		disconnect(): void {}
	});
	vi.stubGlobal('requestAnimationFrame', raf);
	vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('the Track view', () => {
	it('should open a project on its release under the corner group, at the least zoom that reads', () => {
		// Act
		const { trackCx } = mounted();

		// Assert
		const view = trackCx.$camera.get().view;
		expect(view.scale).toBeCloseTo(READABLE_SCALES.least);
		// The release's margin sits just under the corner group
		expect(screenY(view, 0.03)).toBeCloseTo(canvasPadding.top, 0);
	});

	it('should frame the start at the end of a build once the run of its last edit arrives', () => {
		// Prepare
		const { cx, trackCx, project, result } = mounted();
		const opened = trackCx.$camera.get().view;
		startBuild(cx, trackCx, 8);
		trackCx.$camera.set((camera) => ({ ...camera, view: { ...opened, center: { x: 0, y: -2 } } }));
		cx.$history.set(createHistory({ ...project, revision: project.revision + 1 }));

		// Act
		cx.assist.$building.set(null);
		trackCx.showBuilt();
		runFrames();

		// Assert: the run of the last edit isn't in yet
		expect(trackCx.$camera.get().view.center.y).toBe(-2);

		// Act
		cx.simulation.$result.set({ ...result, revision: project.revision + 1 });
		runFrames();

		// Assert
		expect(trackCx.$camera.get().view).toEqual(opened);
	});

	it('should follow a build while its newest piece leaves the frame, until the person pans', () => {
		// Prepare
		const { cx, trackCx, result } = mounted();
		const opened = trackCx.$camera.get().view;
		startBuild(cx, trackCx, 2);

		// Act
		cx.simulation.$result.set({ ...result });
		runFrames();

		// Assert: the newest piece, 1.5 m down, is in view under the earlier ones
		const followed = trackCx.$camera.get().view;
		expect(followed.center.y).toBeLessThan(opened.center.y);
		expect(screenY(followed, -1.5)).toBeLessThan(viewport.height - canvasPadding.bottom);

		// Act
		trackCx.panView(0, -200);
		const panned = trackCx.$camera.get().view;
		cx.simulation.$result.set({ ...result });
		trackCx.showBuilt();
		runFrames();

		// Assert: neither the following nor the end of the build moves it
		expect(trackCx.$camera.get().view).toEqual(panned);
	});

	it('should glide to where it frames, or jump there under Reduce Motion', () => {
		for (const isReduced of [false, true]) {
			// Prepare
			isReducedMotion = isReduced;
			const { cx, trackCx, result } = mounted();
			startBuild(cx, trackCx, 2);

			// Act
			cx.simulation.$result.set({ ...result });
			runFrame();
			const first = trackCx.$camera.get().view;
			runFrames();

			// Assert
			const settled = trackCx.$camera.get().view;
			if (isReduced) expect(first).toEqual(settled);
			else expect(first.center.y).toBeGreaterThan(settled.center.y);
		}
	});
});
