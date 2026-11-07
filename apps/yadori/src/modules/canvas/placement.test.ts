import { describe, expect, it } from 'vitest';
import type { TBox } from './camera';
import { findSpot, type TFlowPlace, type TPlacedThing, type TSpotAsk } from './placement';

const flow = (rank: number, pack = 'a'): TFlowPlace => ({ pack, rank, along: rank / 10 });
const box = (x: number, y: number, width = 100, height = 100): TBox => ({ x, y, width, height });
const thing = (x: number, y: number, rank: number | null = null, pack = 'a'): TPlacedThing => ({ box: box(x, y), flow: rank != null ? flow(rank, pack) : null });
const VIEW = box(0, 0, 2000, 1200);

function ask(overrides: Partial<TSpotAsk> = {}): TSpotAsk {
	return { width: 100, height: 100, nameWidth: 0, flow: null, parts: [], lines: [], anchor: null, views: [VIEW], gapX: 40, gapY: 60, ...overrides };
}

describe('findSpot', () => {
	it('should put a first part towards the side its place along the flow says', () => {
		const source = findSpot(ask({ flow: flow(0) }));
		const load = findSpot(ask({ flow: flow(10) }));
		expect(source.isInView).toBe(true);
		expect(source.x).toBeLessThan(VIEW.width / 2);
		expect(load.x).toBeGreaterThan(VIEW.width / 2);
	});

	it('should go on along the row from what it follows', () => {
		const battery = thing(100, 500, 1);
		const spot = findSpot(ask({ flow: flow(2), parts: [battery], anchor: battery }));
		expect(spot.x).toBeGreaterThan(200);
		expect(spot.y).toBe(550);
	});

	it('should land before what it feeds', () => {
		const inverter = thing(800, 500, 5);
		const spot = findSpot(ask({ flow: flow(2), parts: [inverter], anchor: inverter }));
		expect(spot.x).toBeLessThan(800);
		expect(spot.y).toBe(550);
	});

	it('should stack the same sort of thing under it', () => {
		const lamp = thing(800, 300, 5);
		const spot = findSpot(ask({ flow: flow(5), parts: [lamp], anchor: lamp }));
		expect(spot.x).toBe(850);
		expect(spot.y).toBeGreaterThan(400);
	});

	it('should read along the row when a pack says nothing of the order', () => {
		const one = thing(100, 500);
		const spot = findSpot(ask({ parts: [one], anchor: one }));
		expect(spot.x).toBeGreaterThan(200);
		expect(spot.y).toBe(550);
	});

	it('should start another system on a row of its own', () => {
		const battery = thing(100, 300, 1, 'a');
		const spot = findSpot(ask({ flow: flow(1, 'b'), parts: [battery], anchor: battery }));
		expect(spot.y).not.toBe(350);
	});

	it('should keep clear of parts and connections, by the gap, and never land on what is there', () => {
		const anchor = thing(100, 500, 1);
		const inTheWay = thing(240, 500, 8);
		const line = box(420, 0, 0, 1200);
		const spot = findSpot(ask({ flow: flow(2), parts: [anchor, inTheWay], anchor, lines: [line] }));
		for (const other of [anchor.box, inTheWay.box, line]) {
			const isClear = spot.x + 50 + 40 < other.x || spot.x - 50 - 40 > other.x + other.width || spot.y + 50 + 60 < other.y || spot.y - 50 - 60 > other.y + other.height;
			expect(isClear).toBe(true);
		}
	});

	it('should not go against the flow of what else is in the row', () => {
		const fuse = thing(600, 500, 3);
		const lamp = thing(1000, 500, 8);
		const spot = findSpot(ask({ flow: flow(5), parts: [fuse, lamp], anchor: lamp }));
		expect(spot.x).toBeGreaterThan(fuse.box.x + 100);
	});

	it('should stay whole in view, keeping to the first view that has room', () => {
		const clearOfPanel = box(400, 0, 1600, 1200);
		const anchor = thing(500, 200, 1);
		const spot = findSpot(ask({ flow: flow(0), parts: [anchor], anchor, views: [clearOfPanel, VIEW] }));
		expect(spot.isInView).toBe(true);
		expect(spot.x - 50).toBeGreaterThanOrEqual(400);
	});

	it('should go under the end of a row with no room left, and from where the row starts when even that is taken', () => {
		const first = thing(100, 200, 1);
		const last = thing(600, 200, 3);
		const under = findSpot(ask({ flow: flow(5), parts: [first, last], anchor: last, views: [box(0, 0, 760, 1200)] }));
		expect(under.x).toBe(650);
		expect(under.y).toBeGreaterThan(300);
		const big = findSpot(ask({ flow: flow(5), width: 400, parts: [first, last], anchor: last, views: [box(0, 0, 800, 1200)] }));
		expect(big.x).toBe(300);
		expect(big.y).toBeGreaterThan(300);
	});

	it('should leave room for a name wider than the part, in view and beside others', () => {
		const anchor = thing(100, 200, 1);
		const spot = findSpot(ask({ flow: flow(2), nameWidth: 300, parts: [anchor], anchor, views: [box(0, 0, 900, 1200)] }));
		expect(spot.x - 150).toBeGreaterThan(200);
		const edge = findSpot(ask({ flow: flow(2), nameWidth: 300, parts: [thing(560, 200, 1)], anchor: thing(560, 200, 1), views: [box(0, 0, 900, 1200)] }));
		expect(edge.x + 150).toBeLessThanOrEqual(900);
	});

	it('should say so when nothing in view has room, and land past the rest', () => {
		const small = box(0, 0, 300, 300);
		const anchor = thing(100, 100, 1);
		const spot = findSpot(ask({ flow: flow(2), parts: [anchor], anchor, views: [small] }));
		expect(spot.isInView).toBe(false);
		expect(spot.x).toBeGreaterThan(200);
	});
});
