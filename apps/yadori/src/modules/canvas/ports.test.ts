import { describe, expect, it } from 'vitest';
import type { TPartShape, TSide } from './geometry';
import { PORT_REACH_PIXELS, portLayout } from './ports';

function shape(width: number, height: number, ports: [number, number, TSide][]): TPartShape {
	return {
		isTrueScale: true,
		width,
		height,
		ports: ports.map(([x, y, side], index) => ({ port: { id: `p${String(index)}`, name: `p${String(index)}`, kind: 'k', x, y, facts: {} }, x, y, side }))
	};
}

function leastGap(spots: { x: number; y: number }[]): number {
	let least = Infinity;
	spots.forEach((a, index) => {
		for (const b of spots.slice(index + 1)) {
			least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y));
		}
	});
	return least;
}

describe('portLayout', () => {
	const battery = shape(300, 200, [[50, 0, 'top'], [250, 0, 'top']]);
	const busbar = shape(150, 40, [[15, 20, 'left'], [55, 20, 'top'], [95, 20, 'top'], [135, 20, 'right']]);
	const fuse = shape(40, 20, [[0, 10, 'left'], [40, 10, 'right']]);

	it('should keep rings on their ports while there is room, with the full reach', () => {
		const layout = portLayout(battery, 0, 1);
		expect(layout.isStepped).toBe(false);
		expect(layout.reach).toBe(PORT_REACH_PIXELS);
		expect(layout.spots.every((spot) => !spot.isMoved)).toBe(true);
	});

	it('should give each ring its own area, with less reach as they get closer', () => {
		const layout = portLayout(busbar, 0, 0.5);
		expect(layout.isStepped).toBe(false);
		expect(layout.reach).toBeLessThanOrEqual(leastGap(layout.spots) / 2);
	});

	it('should step rings outside a part too small to hold them, leaving it to move', () => {
		for (const zoom of [0.05, 0.1, 0.2]) {
			const layout = portLayout(fuse, 0, zoom);
			expect(layout.isStepped).toBe(true);
			const half = 8;
			const middle = { x: (fuse.width * zoom) / 2, y: (fuse.height * zoom) / 2 };
			for (const spot of layout.spots) {
				expect(Math.max(Math.abs(spot.x - middle.x), Math.abs(spot.y - middle.y)) - half).toBeGreaterThan(layout.reach - 1);
			}
		}
	});

	it('should never let rings overlap, however many there are', () => {
		const block = shape(205, 140, Array.from({ length: 24 }, (_, index) => [20 + (index % 12) * 15, index < 12 ? 10 : 130, index < 12 ? 'top' : 'bottom'] as [number, number, TSide]));
		for (const zoom of [0.1, 0.2, 0.36, 0.5, 1, 2]) {
			expect(leastGap(portLayout(block, 0, zoom).spots)).toBeGreaterThanOrEqual(10.5);
		}
	});

	it('should spread only as far as needed on a big part with two close ports', () => {
		const big = shape(300, 400, [[100, 380, 'bottom'], [106, 380, 'bottom'], [250, 20, 'top']]);
		const layout = portLayout(big, 0, 1);
		expect(layout.isStepped).toBe(false);
		expect(layout.spots[2]?.isMoved).toBe(false);
		expect(leastGap(layout.spots)).toBeGreaterThanOrEqual(10.5);
	});

	it('should leave most of a part free to grab, or step its rings outside', () => {
		const bar = shape(150, 40, [[30, 20, 'top'], [60, 20, 'top'], [90, 20, 'top'], [120, 20, 'top']]);
		const samples = 20;
		for (const zoom of [0.15, 0.27, 0.36, 0.5, 0.75, 1, 1.5]) {
			const layout = portLayout(bar, 0, zoom);
			const width = Math.max(bar.width * zoom, 16);
			const height = Math.max(bar.height * zoom, 16);
			let free = 0;
			for (let column = 0; column < samples; column++) {
				for (let row = 0; row < samples; row++) {
					const x = (bar.width * zoom) / 2 - width / 2 + (width * (column + 0.5)) / samples;
					const y = (bar.height * zoom) / 2 - height / 2 + (height * (row + 0.5)) / samples;
					if (layout.spots.every((spot) => Math.hypot(spot.x - x, spot.y - y) > layout.reach && Math.hypot(spot.realX - x, spot.realY - y) > layout.reach)) {
						free += 1;
					}
				}
			}
			if (!layout.isStepped) {
				expect(free / (samples * samples), `at ${String(zoom)}`).toBeGreaterThanOrEqual(0.55);
			}
		}
		expect(portLayout(bar, 0, 0.27).isStepped).toBe(true);
	});

	it('should take a press on a small part no further than the ring is drawn', () => {
		const layout = portLayout(shape(120, 60, [[0, 30, 'left'], [120, 30, 'right']]), 0, 0.5);
		expect(layout.isStepped).toBe(false);
		expect(layout.reach).toBeLessThanOrEqual(6);
	});

	it('should turn with the part', () => {
		const layout = portLayout(fuse, 1, 2);
		expect(layout.spots[0]?.side).toBe('top');
		expect(layout.spots[0]?.realX).toBeCloseTo(20);
		expect(layout.spots[0]?.realY).toBeCloseTo(0);
	});
});
