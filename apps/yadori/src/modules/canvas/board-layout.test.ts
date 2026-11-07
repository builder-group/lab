import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { BoxGrid, layoutBoard, LayoutMemory, LineGrid, shorterNames, sizesInView, type TMeasure } from './board-layout';
import { buildScene } from './scene';

const measure: TMeasure = (text) => text.length * 6;

function part(name: string, width: number, height: number, ports: { id: string; x: number; y: number }[] = [], extra: Partial<TCore.PartDefinition> = {}): TCore.ProjectPart {
	return {
		definition: {
			id: name,
			name,
			brand: null,
			model: null,
			category: null,
			links: [],
			unit: 'piece',
			body: { width: { value: width, unit: 'mm', source: null }, height: { value: height, unit: 'mm', source: null }, depth: null },
			art: null,
			image: null,
			referenceImage: null,
			ports: ports.map((port) => ({ ...port, name: port.id, kind: 'k', facts: {} })),
			behaviours: [],
			material: null,
			price: null,
			priceHistory: [],
			sources: {},
			...extra
		}
	} as unknown as TCore.ProjectPart;
}

function projectOf(parts: Record<string, TCore.ProjectPart>, placements: [string, string, number, number][], runs: TCore.Project['runs'] = {}): TCore.Project {
	return {
		canvases: [{ id: 'c', name: 'C', kind: 'connections' }],
		parts,
		placements: Object.fromEntries(placements.map(([id, partId, x, y], order) => [id, { canvasId: 'c', partId, x, y, rotation: 0, frameId: null, groupId: null, label: null, order }])),
		runs,
		joints: {},
		frames: {},
		groups: {},
		notes: {},
		scenario: { on: [] }
	} as unknown as TCore.Project;
}

describe('shorterNames function', () => {
	it('should drop what is in brackets', () => {
		expect(shorterNames(['12.8V 200Ah Battery (Victron Energy)']).get('12.8V 200Ah Battery (Victron Energy)')).toBe('12.8V 200Ah Battery');
	});

	it('should say what tells names apart that start the same', () => {
		const names = shorterNames(['Pex-A 1/2" -> 1/2" NPT Male', 'Pex-A 1/2" -> 3/4" NPT Female', 'Pex-A 1/2" -> Pex-A 3/4"']);
		expect(names.get('Pex-A 1/2" -> 1/2" NPT Male')).toBe('1/2" NPT Male');
		expect(names.get('Pex-A 1/2" -> 3/4" NPT Female')).toBe('3/4" NPT Female');
		expect(names.get('Pex-A 1/2" -> Pex-A 3/4"')).toBe('Pex-A 3/4"');
	});

	it('should leave a name with no family as it is', () => {
		expect(shorterNames(['Water Pump', 'Boiler']).size).toBe(0);
	});
});

describe('layoutBoard function', () => {
	const past = { past: { canvasId: 'c', materialId: null, route: [{ x: 0, y: 50 }, { x: 550, y: 50 }, { x: 550, y: 490 }, { x: 650, y: 490 }, { x: 650, y: 50 }, { x: 1500, y: 50 }], conductors: [{ a: { placementId: 'one', portId: 'p' }, b: { placementId: 'two', portId: 'p' } }], length: { status: 'estimate' }, extraMetres: 0 } } as unknown as TCore.Project['runs'];
	const parts = { lamp: part('A lamp of some size', 200, 100), far: part('Far', 100, 100, [{ id: 'p', x: 0, y: 50 }]) };
	const placements: [string, string, number, number][] = [['lamp', 'lamp', 500, 500], ['one', 'far', 0, 0], ['two', 'far', 1500, 0]];

	it('should keep a name off a line that runs where it would stand', () => {
		const clear = layoutBoard(buildScene(projectOf(parts, placements), 'c', new Map(), 1), 1, measure).names.get('lamp');
		const name = layoutBoard(buildScene(projectOf(parts, placements, past), 'c', new Map(), 1), 1, measure).names.get('lamp');
		expect(name?.isOverLine).toBe(false);
		expect(name?.dy).not.toEqual(clear?.dy);
		expect(name?.text).toBe('A lamp of some size');
	});

	it('should send a name to the next clear spot when a line comes through it, and leave the others', () => {
		const memory = new LayoutMemory();
		const before = layoutBoard(buildScene(projectOf(parts, placements), 'c', new Map(), 1), 1, measure, memory);
		const after = layoutBoard(buildScene(projectOf(parts, placements, past), 'c', new Map(), 1), 1, measure, memory);
		expect(after.names.get('lamp')).not.toEqual(before.names.get('lamp'));
		expect(after.names.get('one')).toEqual(before.names.get('one'));
		expect(after.names.get('two')).toEqual(before.names.get('two'));
	});

	it('should keep a name where it is when something moves elsewhere, even where it would choose differently now', () => {
		const memory = new LayoutMemory();
		const three = { a: part('Part with a name', 200, 100), b: part('Another part', 200, 100) };
		const at = (y: number): [string, string, number, number][] => [['a', 'a', 0, 0], ['b', 'b', 0, y]];
		// The first part's name stands above it. A part arriving there sends it below, and it stays there when that part leaves.
		const first = layoutBoard(buildScene(projectOf(three, at(500)), 'c', new Map(), 1), 1, measure, memory).names.get('a');
		const pushed = layoutBoard(buildScene(projectOf(three, at(-110)), 'c', new Map(), 1), 1, measure, memory).names.get('a');
		const left = layoutBoard(buildScene(projectOf(three, at(500)), 'c', new Map(), 1), 1, measure, memory).names.get('a');
		expect(pushed?.dy).not.toEqual(first?.dy);
		expect(left).toEqual(pushed);
	});

	it('should bring a name along with its own part', () => {
		const memory = new LayoutMemory();
		const one = { a: part('Part with a name', 200, 100) };
		const before = layoutBoard(buildScene(projectOf(one, [['a', 'a', 0, 0]]), 'c', new Map(), 1), 1, measure, memory).names.get('a');
		const after = layoutBoard(buildScene(projectOf(one, [['a', 'a', 300, 400]]), 'c', new Map(), 1), 1, measure, memory).names.get('a');
		expect(after).toEqual(before);
	});

	it('should keep two names apart so they do not read as one', () => {
		const two = { a: part('Upper part name', 200, 60), b: part('Lower part name', 200, 60) };
		const { names } = layoutBoard(buildScene(projectOf(two, [['a', 'a', 0, 0], ['b', 'b', 0, 94]]), 'c', new Map(), 1), 1, measure);
		const a = names.get('a');
		const b = names.get('b');
		const aBottom = (a?.dy ?? 0) + 16 * (a?.lines ?? 1);
		const bTop = 94 + (b?.dy ?? 0);
		expect(a != null && b != null && aBottom > bTop - 3 && a.dy > 0 && b.dy < 0).toBe(false);
	});

	it('should give every view the same names, and only sizes near the view', () => {
		const lamp = part('A lamp', 200, 100);
		const scene = buildScene(projectOf({ lamp }, [['a', 'lamp', 0, 0]]), 'c', new Map(), 1);
		const layout = layoutBoard(scene, 1, measure);
		expect(sizesInView(layout, 1, { x: 90000, y: 90000, width: 10, height: 10 })).toEqual([]);
	});

	it('should put a name below a part whose ports all face up, and above otherwise', () => {
		const up = part('Up', 200, 100, [{ id: 'p', x: 50, y: 0 }]);
		const side = part('Side', 200, 100, [{ id: 'p', x: 0, y: 50 }]);
		const { names } = layoutBoard(buildScene(projectOf({ up, side }, [['u', 'up', 0, 0], ['s', 'side', 600, 0]]), 'c', new Map(), 1), 1, measure);
		expect(names.get('u')?.dy).toBeGreaterThan(0);
		expect(names.get('s')?.dy).toBeLessThan(0);
	});

	it('should thin a row of the same name, and keep names on parts further apart', () => {
		const fitting = part('Fitting with a name', 90, 50);
		const { names } = layoutBoard(buildScene(projectOf({ fitting }, [['a', 'fitting', 0, 0], ['b', 'fitting', 100, 0], ['c', 'fitting', 1000, 0]]), 'c', new Map(), 1), 1, measure);
		expect(names.has('a') && names.has('b')).toBe(false);
		expect(names.has('c')).toBe(true);
	});

	it('should leave a price out when it has no room, and never overprint a name', () => {
		const fuse = part('Fuse', 200, 100, [], { price: { amount: 12, currency: 'EUR' } } as Partial<TCore.PartDefinition>);
		const block = part('Block', 300, 200);
		const project = projectOf({ fuse, block }, [['f', 'fuse', 100, 100], ['b', 'block', 80, 206]]);
		const { unders } = layoutBoard(buildScene(project, 'c', new Map(), 1), 1, measure);
		expect(unders.has('f')).toBe(false);
	});

	it('should say a price where there is room', () => {
		const fuse = part('Fuse', 200, 100, [], { price: { amount: 12, currency: 'EUR' } } as Partial<TCore.PartDefinition>);
		const { unders } = layoutBoard(buildScene(projectOf({ fuse }, [['f', 'fuse', 100, 100]]), 'c', new Map(), 1), 1, measure);
		expect(unders.get('f')?.dy).toBeGreaterThan(100);
		expect(layoutBoard(buildScene(projectOf({ fuse }, [['f', 'fuse', 100, 100]]), 'c', new Map(), 0.5), 0.5, measure).unders.size).toBe(0);
	});

});

describe('LineGrid class', () => {
	it('should count each connection through a box once, leaving out the one it is told to', () => {
		const lines = new LineGrid();
		lines.add({ x: 0, y: 10 }, { x: 600, y: 10 }, 'a');
		lines.add({ x: 600, y: 10 }, { x: 600, y: 300 }, 'a');
		lines.add({ x: 300, y: 0 }, { x: 300, y: 100 }, 'b');
		expect(lines.through({ x: 290, y: 5, width: 20, height: 10 })).toBe(2);
		expect(lines.through({ x: 290, y: 5, width: 20, height: 10 }, 'a')).toBe(1);
		expect(lines.through({ x: 0, y: 50, width: 20, height: 10 })).toBe(0);
	});
});

describe('BoxGrid class', () => {
	it('should find a box that touches, across cells, and skip the one it is told to', () => {
		const grid = new BoxGrid();
		const box = { x: 250, y: 250, width: 300, height: 10 };
		grid.add(box);
		expect(grid.hits({ x: 500, y: 255, width: 5, height: 5 })).toBe(true);
		expect(grid.hits({ x: 500, y: 300, width: 5, height: 5 })).toBe(false);
		expect(grid.hits(box, box)).toBe(false);
	});
});
