import { describe, expect, it } from 'vitest';
import { worldToScreen, type TBounds, type TView } from '@/modules/scene';
import { buildingView, canvasPadding, type TBuildingFrame } from './building-view';

// The wall at a 1024 px window: 448 × 442 px, with platforms 3 cm long
const viewport = { width: 448, height: 442 };
const perPx = 1 / 0.03;
const scales = { readable: 28 * perPx, least: 25 * perPx, floor: 12 * perPx };
const view: TView = { center: { x: 0, y: 0 }, scale: scales.readable };

const box = (x: number, y: number, half = 0.02): TBounds => ({ minX: x - half, maxX: x + half, minY: y - half, maxY: y + half });
const frameOf = (patch: Partial<TBuildingFrame>): TBuildingFrame => ({ core: box(0, 0), behind: [], ahead: [], extra: [], isWhole: false, ...patch });
const screenY = (at: TView, y: number): number => worldToScreen(at, viewport, { x: 0, y }).y;

describe('buildingView', () => {
	it('fits a whole selection whole while a platform is still 12 px or more, with no Fit All', () => {
		const core = { minX: -0.2, maxX: 0.2, minY: -0.5, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true }), scales);
		expect(next.view?.scale).toBeGreaterThanOrEqual(scales.floor);
		expect(next.whole).toBeNull();
	});

	it('stays at the floor on the start of a whole selection too big for it, and offers the view that fits it whole', () => {
		const core = { minX: -0.2, maxX: 0.2, minY: -2, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true }), scales);
		expect(next.view?.scale).toBeCloseTo(scales.floor);
		// The selection's top, where it starts, just under the top margin
		expect(screenY(next.view as TView, core.maxY)).toBeCloseTo(canvasPadding.top, 0);
		expect(next.whole?.scale).toBeLessThan(scales.floor);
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
