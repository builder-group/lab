import { describe, expect, it } from 'vitest';
import { worldToScreen, type TBounds, type TView } from '@/modules/scene';
import { buildingView, canvasPadding, catchUpView, type TBuildingFrame } from './building-view';

// The wall at a 1024 px window: 448 × 442 px, with platforms 3 cm long
const viewport = { width: 448, height: 442 };
const perPx = 1 / 0.03;
const scales = { readable: 28 * perPx, least: 25 * perPx };
const view: TView = { center: { x: 0, y: 0 }, scale: scales.readable };

const box = (x: number, y: number, half = 0.02): TBounds => ({ minX: x - half, maxX: x + half, minY: y - half, maxY: y + half });
const frameOf = (patch: Partial<TBuildingFrame>): TBuildingFrame => ({ core: box(0, 0), behind: [], ahead: [], extra: [], isWhole: false, ...patch });
const screenY = (at: TView, y: number): number => worldToScreen(at, viewport, { x: 0, y }).y;

describe('buildingView', () => {
	it('fits a whole selection whole while a platform is still 25 px or more, with no Zoom to Selection', () => {
		const core = { minX: -0.1, maxX: 0.1, minY: -0.33, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true }), scales);
		expect(next.view?.scale).toBeGreaterThanOrEqual(scales.least);
		expect(next.whole).toBeNull();
	});

	it('stays at 25 px on the start of a whole selection too big for it, and offers the view that fits it whole', () => {
		const core = { minX: -0.2, maxX: 0.2, minY: -0.6, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true }), scales);
		expect(next.view?.scale).toBeCloseTo(scales.least);
		// The selection's top, where it starts, just under the top margin
		expect(screenY(next.view as TView, core.maxY)).toBeCloseTo(canvasPadding.top, 0);
		expect(next.whole?.scale).toBeLessThan(scales.least);
	});

	it('fits a Pattern selected whole however small, clear of the corner group and the bar, as Figma does with a frame', () => {
		const core = { minX: -0.2, maxX: 0.2, minY: -0.6, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true, isPattern: true }), scales);
		const shown = next.view as TView;
		expect(shown.scale).toBeLessThan(scales.least);
		expect(screenY(shown, core.maxY)).toBeGreaterThanOrEqual(canvasPadding.top - 0.5);
		expect(screenY(shown, core.minY)).toBeLessThanOrEqual(viewport.height - canvasPadding.bottom + 0.5);
		expect(next.whole).toBeNull();
	});

	it('ends the opening of a whole selection too big to read whole at its last whole piece above the bar', () => {
		const parts = [0, 1, 2, 3, 4, 5].map((index) => box(index % 2 === 0 ? -0.05 : 0.05, -index * 0.1));
		const core = parts.reduce((all, part) => ({ minX: Math.min(all.minX, part.minX), maxX: Math.max(all.maxX, part.maxX), minY: Math.min(all.minY, part.minY), maxY: Math.max(all.maxY, part.maxY) }));
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true, parts }), scales);
		const opened = next.view as TView;
		expect(opened.scale).toBeCloseTo(scales.least);
		const bottom = viewport.height - canvasPadding.bottom;
		// The first four show whole above the bar; the fifth starts below it, never cut under it
		for (const part of parts.slice(0, 4)) {
			expect(screenY(opened, part.maxY)).toBeGreaterThanOrEqual(canvasPadding.top - 0.5);
			expect(screenY(opened, part.minY)).toBeLessThanOrEqual(bottom + 0.5);
		}
		expect(screenY(opened, parts[4]?.maxY ?? 0)).toBeGreaterThan(bottom);
		expect(next.whole?.scale).toBeLessThan(scales.least);
	});

	it('offers nothing more when every part of a whole selection shows whole, though the margins round its dots did not fit', () => {
		const parts = [0, 1, 2].map((index) => box(index % 2 === 0 ? -0.05 : 0.05, -index * 0.1));
		// The selection's own bounds carry a wider margin than its parts, as the wall's reveal gives its dots
		const core = { minX: -0.2, maxX: 0.2, minY: -0.45, maxY: 0.05 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true, parts }), scales);
		expect(next.view?.scale).toBeCloseTo(scales.least);
		expect(next.whole).toBeNull();
	});

	it('keeps the next pieces above the bar and the nearest note behind in view, giving up what is farther behind', () => {
		const ahead = [box(0.02, -0.12), box(-0.02, -0.2)];
		const behind = [box(-0.03, 0.08), box(0, 0.2), box(0.03, 0.4)];
		const next = buildingView(view, viewport, frameOf({ ahead, behind }), scales).view as TView;
		for (const item of ahead) expect(screenY(next, item.minY)).toBeLessThanOrEqual(viewport.height - 56);
		expect(screenY(next, behind[0]?.maxY ?? 0)).toBeGreaterThanOrEqual(canvasPadding.top);
		expect(screenY(next, behind[2]?.maxY ?? 0)).toBeLessThan(0);
	});

	it('stays where it is when everything is already in view at a readable zoom', () => {
		const frame = frameOf({ ahead: [box(0, -0.06)], behind: [box(0, 0.06)] });
		expect(buildingView(view, viewport, frame, scales).view).toBeNull();
	});
});

describe('catchUpView', () => {
	it('stays while the newest piece built is in frame', () => {
		expect(catchUpView(view, viewport, [box(0, 0.05), box(0, 0)], scales)).toBeNull();
	});

	it('pages on to the newest piece with the last ones built above it, at the same zoom', () => {
		const recent = [box(0, -0.2), box(0.02, -0.24), box(-0.02, -0.28), box(0, -0.32)];
		const next = catchUpView(view, viewport, recent, scales) as TView;
		expect(next.scale).toBe(view.scale);
		for (const item of recent) {
			expect(screenY(next, item.maxY)).toBeGreaterThanOrEqual(canvasPadding.top - 0.5);
			expect(screenY(next, item.minY)).toBeLessThanOrEqual(viewport.height - canvasPadding.bottom);
		}
		// Room below the newest for the next pieces
		expect(viewport.height - canvasPadding.bottom - screenY(next, recent[3]?.minY ?? 0)).toBeGreaterThan(60);
	});

	it('cuts no earlier piece at the top edge while following', () => {
		const recent = [box(0, -0.11), box(0, -0.2), box(0, -0.32)];
		const next = catchUpView(view, viewport, recent, scales) as TView;
		for (const item of recent) expect(screenY(next, item.minY) <= 0.5 || screenY(next, item.maxY) >= -0.5).toBe(true);
		expect(screenY(next, recent[1]?.maxY ?? 0)).toBeGreaterThanOrEqual(0);
	});

	it('comes to a readable zoom from one too small to read', () => {
		const next = catchUpView({ ...view, scale: scales.least / 3 }, viewport, [box(0, -2)], scales);
		expect(next?.scale).toBe(scales.readable);
	});
});
