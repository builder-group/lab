import { describe, expect, it, vi } from 'vitest';
import { toGroupKey, toHitKey, toRangeKey, type TProject } from '@/modules/project';
import { fittedHeight, HEADER_WIDTH, MIN_HEIGHT, playheadScroll, selectionSpan, sliderToZoom, spanScroll, TIME_INSET, TIME_ORIGIN, zoomToSlider, tieSpans } from './timeline-layout';

describe('playheadScroll function', () => {
	const view = TIME_ORIGIN + 800;

	it('should stay put while the playhead shows past the Layers column', () => {
		expect(playheadScroll(0, 80, 0, view)).toBeNull();
		expect(playheadScroll(9, 80, 0, view)).toBeNull();
		expect(playheadScroll(12, 80, 400, view)).toBeNull();
	});

	it('should bring a playhead Go to Beginning left off the rows back to the start', () => {
		expect(playheadScroll(0, 80, 1360, view)).toBe(0);
	});

	it('should page to a playhead that runs off the right', () => {
		expect(playheadScroll(22, 80, 0, view)).toBe(22 * 80 - 24);
	});
});

describe('selectionSpan and spanScroll functions', () => {
	const view = TIME_ORIGIN + 800;
	const project = {
		marbles: [{ id: 'm', hits: [{ id: 'a', time: 3.5 }, { id: 'b', time: 4 }, { id: 'c', time: 6.25 }] }],
		track: { pieces: [{ id: 'p-a', place: { kind: 'plays', marbleId: 'm', hitId: 'a' } }, { id: 'p-c', place: { kind: 'plays', marbleId: 'm', hitId: 'c' } }], groups: [{ id: 'zig', pieceIds: ['p-a', 'p-c'] }] }
	} as unknown as TProject;

	it('should span a Group by the notes its pieces play, and a rest by its ends', () => {
		expect(selectionSpan(project, [toGroupKey('zig')])).toEqual({ from: 3.5, to: 6.25 });
		expect(selectionSpan(project, [toHitKey('m', 'b')])).toEqual({ from: 4, to: 4 });
		expect(selectionSpan(project, [toRangeKey('m', 4, 6.25)])).toEqual({ from: 4, to: 6.25 });
		expect(selectionSpan(project, ['scene'])).toBeNull();
	});

	it('should bring a block cut off at the left edge into the middle with the playhead, and leave one in view alone', () => {
		const scrolled = spanScroll({ from: 13.5, to: 16.25 }, 16.25, 80, 16.25 * 80 - 24, view);
		expect(scrolled).toBeCloseTo(((13.5 + 16.25) / 2) * 80 - 400);
		expect(spanScroll({ from: 3.5, to: 6.25 }, 6.25, 80, 0, view)).toBeNull();
	});
});

describe('tieSpans function', () => {
	it('should give one stretch per song, ended by a hit of its own or of another song', () => {
		const spans = tieSpans([
			{ time: 3, songId: 'a' },
			{ time: 1, songId: 'a' },
			{ time: 4 },
			{ time: 5, songId: 'a' },
			{ time: 6, songId: 'b' },
			{ time: 7, songId: 'b' }
		]);

		expect(spans).toEqual([
			{ songId: 'a', from: 1, to: 3 },
			{ songId: 'a', from: 5, to: 5 },
			{ songId: 'b', from: 6, to: 7 }
		]);
	});

	it('should have nothing to draw for own hits', () => {
		expect(tieSpans([{ time: 1 }, { time: 2 }])).toEqual([]);
	});
});

describe('zoom slider', () => {
	it('should map the zoom range to the ends of the slider', () => {
		expect(zoomToSlider(20)).toBe(0);
		expect(zoomToSlider(800)).toBe(1);
	});

	it('should map a slider position back to the same zoom', () => {
		expect(sliderToZoom(zoomToSlider(80))).toBeCloseTo(80);
	});
});

describe('time origin', () => {
	it('should leave room for the whole playhead head at 0:00', () => {
		// The head is 13 px wide and centered on the time
		expect(TIME_INSET).toBeGreaterThanOrEqual(7);
		expect(TIME_ORIGIN).toBe(HEADER_WIDTH + TIME_INSET);
	});
});

describe('fittedHeight function', () => {
	it('should keep the transport and a row in a window that opens tiny or hidden', () => {
		vi.stubGlobal('window', { innerHeight: 2 });
		expect(fittedHeight(400)).toBe(MIN_HEIGHT);
		vi.unstubAllGlobals();
	});
});
