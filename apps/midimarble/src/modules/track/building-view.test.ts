import { describe, expect, it } from 'vitest';
import { worldToScreen, type TBounds, type TView } from '@/modules/scene';
import { buildingView, canvasPadding, catchUpView, READABLE_SCALES, readableScale, type TBuildingFrame, uncutView } from './building-view';

// The wall at a 1024 px window: 448 × 442 px, with platforms 3 cm long
const viewport = { width: 448, height: 442 };
const perPx = 1 / 0.03;
const scales = { readable: 28 * perPx, least: 25 * perPx };
const view: TView = { center: { x: 0, y: 0 }, scale: scales.readable };

const box = (x: number, y: number, half = 0.02): TBounds => ({ minX: x - half, maxX: x + half, minY: y - half, maxY: y + half });
const frameOf = (patch: Partial<TBuildingFrame>): TBuildingFrame => ({ core: box(0, 0), behind: [], ahead: [], extra: [], isWhole: false, ...patch });
const screenY = (at: TView, y: number): number => worldToScreen(at, viewport, { x: 0, y }).y;

/**
 * The parts that show whole in the padded canvas sit in its middle, as Figma's ⇧2 centers what it frames: as much room
 * above the first as below the last. A stretch that runs to the selection's end used to open just under the corner group
 * with the rest of the wall empty below; round 27's reviews found that half-empty view worse than Figma's
 */
function expectCentered(at: TView, parts: readonly TBounds[]): void {
	const bottom = viewport.height - canvasPadding.bottom;
	const shown = parts.filter((part) => screenY(at, part.maxY) >= canvasPadding.top - 0.5 && screenY(at, part.minY) <= bottom + 0.5);
	expect(shown.length).toBeGreaterThan(0);
	const above = Math.min(...shown.map((part) => screenY(at, part.maxY))) - canvasPadding.top;
	const below = bottom - Math.max(...shown.map((part) => screenY(at, part.minY)));
	expect(Math.abs(above - below)).toBeLessThan(1);
}

describe('READABLE_SCALES', () => {
	it('puts a default platform at 28 px readable and 25 px at the least, and brings any zoom between them', () => {
		expect(READABLE_SCALES.readable).toBeCloseTo(scales.readable);
		expect(READABLE_SCALES.least).toBeCloseTo(scales.least);
		expect(readableScale(scales.least / 10)).toBe(READABLE_SCALES.least);
		expect(readableScale(scales.readable * 10)).toBe(READABLE_SCALES.readable);
		expect(readableScale(26 * perPx)).toBe(26 * perPx);
	});
});

describe('buildingView', () => {
	it('fits a whole selection whole while a platform is still 25 px or more', () => {
		const core = { minX: -0.1, maxX: 0.1, minY: -0.33, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true }), scales);
		expect(next.view?.scale).toBeGreaterThanOrEqual(scales.least);
	});

	it('never frames a selection below the readable size, however big it is', () => {
		for (const height of [0.4, 1, 3, 12]) {
			const parts = Array.from({ length: 8 }, (_, index) => box(index % 2 === 0 ? -0.1 : 0.1, (-index * height) / 7));
			const core = { minX: -1, maxX: 1, minY: -height - 0.02, maxY: 0.02 };
			for (const frame of [frameOf({ core, isWhole: true }), frameOf({ core, isWhole: true, parts }), frameOf({ core: box(0, 0), behind: parts, ahead: parts })]) {
				const scale = buildingView({ ...view, scale: scales.least / 4 }, viewport, frame, scales).view?.scale ?? 0;
				// 25 px for a 3 cm platform
				expect(scale * 0.03).toBeGreaterThanOrEqual(25 - 1e-6);
			}
		}
	});

	it('stays at 25 px on the start of a whole selection too big for it, its top just under the corner group', () => {
		const core = { minX: -0.2, maxX: 0.2, minY: -0.6, maxY: 0 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true }), scales);
		expect(next.view?.scale).toBeCloseTo(scales.least);
		expect(screenY(next.view as TView, core.maxY)).toBeCloseTo(canvasPadding.top, 0);
	});

	it('opens a whole selection too big to read whole on its first parts under the corner group, the next ones below', () => {
		const parts = [0, 1, 2, 3, 4, 5].map((index) => box(index % 2 === 0 ? -0.05 : 0.05, -index * 0.1));
		const core = parts.reduce((all, part) => ({ minX: Math.min(all.minX, part.minX), maxX: Math.max(all.maxX, part.maxX), minY: Math.min(all.minY, part.minY), maxY: Math.max(all.maxY, part.maxY) }));
		const opened = buildingView(view, viewport, frameOf({ core, isWhole: true, parts }), scales).view as TView;
		expect(opened.scale).toBeCloseTo(scales.least);
		const bottom = viewport.height - canvasPadding.bottom;
		expect(screenY(opened, parts[0]?.maxY ?? 0)).toBeCloseTo(canvasPadding.top, 0);
		// The first four show whole above the bar
		for (const part of parts.slice(0, 4)) expect(screenY(opened, part.minY)).toBeLessThanOrEqual(bottom + 0.5);
	});

	it('opens a Pattern whose first piece falls far to the rest on the rest, read together and centered, rather than on that piece and the fall', () => {
		// One piece, a fall of 0.57 m, then five pieces 0.07 m apart: the Zigzag of round 26's stills
		const parts = [box(-0.11, -0.19), ...[0, 1, 2, 3, 4].map((index) => box(index % 2 === 0 ? 0 : -0.11, -0.76 - index * 0.07))];
		const core = { minX: -0.15, maxX: 0.04, minY: -1.1, maxY: -0.15 };
		const opened = buildingView(view, viewport, frameOf({ core, isWhole: true, parts }), scales).view as TView;
		expect(opened.scale).toBeCloseTo(scales.least);
		for (const part of parts.slice(1)) {
			expect(screenY(opened, part.maxY)).toBeGreaterThanOrEqual(canvasPadding.top - 0.5);
			expect(screenY(opened, part.minY)).toBeLessThanOrEqual(viewport.height - canvasPadding.bottom + 0.5);
		}
		expectCentered(opened, parts.slice(1));
	});

	it('opens no stretch with an earlier piece of it cut under the corner group', () => {
		// After the fall, more pieces than fit: the run from the second would leave the first half under the corner group
		const parts = [box(-0.11, -0.19), ...[0, 1, 2, 3, 4, 5, 6].map((index) => box(index % 2 === 0 ? 0 : -0.11, -0.76 - index * 0.07))];
		const core = { minX: -0.15, maxX: 0.04, minY: -1.25, maxY: -0.15 };
		const opened = buildingView(view, viewport, frameOf({ core, isWhole: true, parts }), scales).view as TView;
		for (const part of parts) {
			const top = screenY(opened, part.maxY);
			const bottom = screenY(opened, part.minY);
			// Each part is under the top margin or wholly off above the wall
			expect(top >= canvasPadding.top - 0.5 || bottom <= 0.5).toBe(true);
		}
		// More of it follows below, so the stretch starts under the corner group rather than in the middle
		expect(screenY(opened, parts[1]?.maxY ?? 0)).toBeCloseTo(canvasPadding.top, 0);
	});

	it('opens a track on its top from its release, however the pieces lie below', () => {
		const parts = [box(0, 0), ...[0, 1, 2, 3, 4].map((index) => box(index % 2 === 0 ? 0 : -0.11, -0.6 - index * 0.07))];
		const core = { minX: -0.15, maxX: 0.04, minY: -0.92, maxY: 0.02 };
		const opened = buildingView(view, viewport, frameOf({ core, isWhole: true, parts, isFromTop: true }), scales).view as TView;
		expect(screenY(opened, 0.02)).toBeCloseTo(canvasPadding.top, 0);
	});

	it('opens a track above a report standing over the bar, still from its top under the corner group', () => {
		const parts = [box(0, 0), ...[0, 1, 2, 3, 4, 5, 6].map((index) => box(index % 2 === 0 ? 0 : -0.11, -0.1 - index * 0.07))];
		const core = { minX: -0.15, maxX: 0.04, minY: -0.6, maxY: 0.02 };
		const padding = { ...canvasPadding, bottom: canvasPadding.bottom + 120 };
		const opened = buildingView(view, viewport, frameOf({ core, isWhole: true, parts, isFromTop: true }), scales, padding).view as TView;
		expect(opened.scale).toBeCloseTo(scales.least);
		expect(screenY(opened, 0.02)).toBeCloseTo(canvasPadding.top, 0);
		// What opens whole stays above the report: the first parts down to the last that fits over it
		const shown = parts.filter((part) => screenY(opened, part.minY) <= viewport.height - padding.bottom + 0.5);
		expect(shown.length).toBeGreaterThan(1);
		expect(shown.length).toBeLessThan(parts.length);
	});

	it('shows a whole selection centered when every part of it shows whole, though the margins round its dots did not fit', () => {
		const parts = [0, 1, 2].map((index) => box(index % 2 === 0 ? -0.05 : 0.05, -index * 0.1));
		// The selection's own bounds carry a wider margin than its parts, as the wall's reveal gives its dots
		const core = { minX: -0.2, maxX: 0.2, minY: -0.45, maxY: 0.05 };
		const next = buildingView(view, viewport, frameOf({ core, isWhole: true, parts }), scales);
		expect(next.view?.scale).toBeCloseTo(scales.least);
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

	it('keeps every earlier piece out of the band under the corner group, a long rail built before included', () => {
		const recent = [box(0, -0.1), box(0.02, -0.16), box(-0.02, -0.22), box(0, -0.4)];
		// A rail built a while ago, wide and just above what's framed
		const rail: TBounds = { minX: -0.15, maxX: 0.15, minY: -0.07, maxY: -0.05 };
		const next = catchUpView(view, viewport, recent, scales, [rail]) as TView;
		for (const item of [...recent.slice(0, -1), rail]) {
			const top = screenY(next, item.maxY);
			const bottom = screenY(next, item.minY);
			expect(top >= canvasPadding.top - 0.5 || bottom <= 0.5).toBe(true);
		}
		// The newest stays under the margin and above the bar
		expect(screenY(next, recent[3]?.maxY ?? 0)).toBeGreaterThanOrEqual(canvasPadding.top - 0.5);
		expect(screenY(next, recent[3]?.minY ?? 0)).toBeLessThanOrEqual(viewport.height - canvasPadding.bottom);
	});

	it('comes to a readable zoom from one too small to read', () => {
		const next = catchUpView({ ...view, scale: scales.least / 3 }, viewport, [box(0, -2)], scales);
		expect(next?.scale).toBe(scales.readable);
	});
});

describe('buildingView of a whole selection that fits', () => {
	it('centers it, as Figma ⇧2 does, though it was in view in the top half', () => {
		const core = { minX: -0.05, maxX: 0.05, minY: -0.15, maxY: 0 };
		// In frame at this zoom, but high: its top just under the corner group, the lower half of the wall empty
		const high: TView = { scale: scales.readable, center: { x: 0, y: -0.15 } };
		const next = buildingView(high, viewport, frameOf({ core, isWhole: true }), scales).view as TView;
		const middle = (screenY(next, core.maxY) + screenY(next, core.minY)) / 2;
		expect(Math.abs(middle - (canvasPadding.top + (viewport.height - canvasPadding.bottom)) / 2)).toBeLessThan(2);
		expect(buildingView(next, viewport, frameOf({ core, isWhole: true }), scales).view).toBeNull();
	});
});

describe('uncutView', () => {
	const half = viewport.height / 2 / scales.readable;
	const top = canvasPadding.top / scales.readable;
	// Each piece on screen is whole under the top margin and above the bottom edge, or off
	const isUncut = (at: TView, pieces: readonly TBounds[]): boolean =>
		pieces.every((item) => {
			const upper = screenY(at, item.maxY);
			const lower = screenY(at, item.minY);
			return lower <= 0 || upper >= viewport.height || (upper >= canvasPadding.top - 1e-6 && lower <= viewport.height - 8 + 1e-6);
		});

	it('leaves a view alone where no piece is cut', () => {
		const pieces = [box(0, 0), box(0, -0.1)];
		expect(uncutView(view, viewport, pieces, box(0, 0))).toBe(view);
	});

	it('moves an earlier piece cut by the top edge off above or whole under the corner group, keeping what was framed', () => {
		const kept = box(0, 0);
		// Straddling the top edge
		const earlier = box(0.05, half - 0.005, 0.015);
		const next = uncutView(view, viewport, [earlier, kept], kept);
		expect(isUncut(next, [earlier, kept])).toBe(true);
		expect(screenY(next, kept.maxY)).toBeGreaterThanOrEqual(canvasPadding.top);
		expect(Math.abs(next.center.y - view.center.y)).toBeLessThan(half);
	});

	it('moves a piece in the band under the corner group, and one cut by the bottom edge', () => {
		const kept = box(0, 0);
		const underCorner = box(0, half - top / 2, 0.01);
		const atBottom = box(0, -half + 0.002, 0.01);
		for (const pieces of [[underCorner, kept], [atBottom, kept]]) expect(isUncut(uncutView(view, viewport, pieces, kept), pieces)).toBe(true);
	});

	it('keeps a long rail too tall to show whole out of the count', () => {
		const rail = { minX: -0.01, maxX: 0.01, minY: -2, maxY: 2 };
		expect(uncutView(view, viewport, [rail, box(0, 0)], box(0, 0))).toBe(view);
	});
});
