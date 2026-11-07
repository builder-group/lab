import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { checkLayout } from './layout-check';

function part(id: string, width: number): TCore.PartDefinition {
	return { id, name: id, brand: null, model: null, category: null, links: [], unit: 'piece', body: { width: { value: width, unit: 'mm', source: null }, height: { value: 100, unit: 'mm', source: null }, depth: null }, art: null, artSvg: null, image: null, referenceImage: null, ports: [{ id: 'a', name: 'A', kind: 'k', x: 0, y: 50 }, { id: 'b', name: 'B', kind: 'k', x: width, y: 50 }], behaviours: [], material: null, price: null, priceHistory: [], sources: {} } as unknown as TCore.PartDefinition;
}

function placement(x: number, frameId: string | null = null): TCore.Placement {
	return { canvasId: 'c', partId: 'p', x, y: 0, rotation: 0, frameId, groupId: null, label: null, order: 0 } as TCore.Placement;
}

function project(overrides: Partial<TCore.Project>): TCore.Project {
	return { canvases: [{ id: 'c', name: 'C', kind: 'connections' }], parts: { p: { definition: part('p', 200) } }, placements: {}, runs: {}, joints: {}, frames: {}, groups: {}, notes: {}, scenario: { on: [] }, ...overrides } as unknown as TCore.Project;
}

describe('checkLayout function', () => {
	it('should find nothing wrong where nothing is', () => {
		const check = checkLayout(project({ placements: { a: placement(0), b: placement(1000) } }), 'c', 1);
		expect(check.total).toBe(0);
	});

	it('should find parts and notes on each other', () => {
		const check = checkLayout(project({ placements: { a: placement(0), b: placement(100) }, notes: { n: { canvasId: 'c', x: 50, y: 50, text: 'Hello' } as TCore.Note, m: { canvasId: 'c', x: 60, y: 60, text: 'Hello' } as TCore.Note } }), 'c', 1);
		expect(check.partsOverlapping).toEqual(['a and b']);
		expect(check.notesOverParts).toContain('n on a');
		expect(check.notesOverlapping).toEqual(['n and m']);
	});

	it('should find frames that overlap and what leaves its frame', () => {
		const frame = (x: number, parentId: string | null = null): TCore.Frame => ({ canvasId: 'c', name: 'F', x, y: -50, width: 300, height: 300, parentId } as TCore.Frame);
		const check = checkLayout(project({ placements: { a: placement(200, 'one') }, frames: { one: frame(0), two: frame(100) } }), 'c', 1);
		expect(check.framesOverlapping).toEqual(['one and two']);
		expect(check.outsideTheirFrame).toEqual(['a of one']);
	});

	it('should find a connection over a part it does not join', () => {
		const route = [{ x: 0, y: 50 }, { x: 1400, y: 50 }];
		const run = { canvasId: 'c', materialId: null, route, length: { metres: 1.4, status: 'drawn' }, extraMetres: 0, conductors: [{ a: { placementId: 'a', portId: 'b' }, b: { placementId: 'c', portId: 'a' } }], conditions: null } as unknown as TCore.Run;
		const check = checkLayout(project({ placements: { a: placement(0), b: placement(600), c: placement(1200) }, runs: { run } }), 'c', 1);
		expect(check.connectionsOverParts).toEqual(['run over b']);
	});
});
