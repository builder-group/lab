import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { addGroups, connectsTo, drawnWithShelf, portToTake } from './add-parts';

function port(id: string, kind: string, x: number, y: number, polarity?: string): TCore.Port {
	return { id, name: id, kind, x, y, facts: polarity != null ? { polarity: { value: polarity, unit: null, source: null } } : {} };
}

function part(id: string, category: string | null, ports: TCore.Port[], material: TCore.PartDefinition['material'] = null): TCore.PartDefinition {
	return { id, name: id, brand: null, model: null, category, links: [], unit: 'piece', body: null, art: null, image: null, referenceImage: null, ports, behaviours: [], material, price: null, priceHistory: [], sources: {} };
}

const KINDS = new Map<string, TCore.PortKind>([
	['power', { id: 'power', name: 'Power', connectsTo: ['power'], hue: 28, neutral: null, pattern: 'solid', icon: null, looksByFact: { fact: 'polarity', looks: {} } } as unknown as TCore.PortKind],
	['water', { id: 'water', name: 'Water', connectsTo: ['water'], hue: 235, neutral: null, pattern: 'hollow', icon: null } as unknown as TCore.PortKind]
]);

function pack(id: string, parts: TCore.PartDefinition[]): TCore.Pack {
	return { manifest: { id, name: id, version: '1' }, parts, art: {}, portKinds: [...KINDS.values()], rules: [], tables: {}, guide: [] } as unknown as TCore.Pack;
}

describe('portToTake', () => {
	const from = port('out', 'power', 0, 0, 'positive');

	it('should take the same polarity over a closer port of the other', () => {
		const definition = part('lamp', null, [port('minus', 'power', 0, 10, 'negative'), port('plus', 'power', 100, 10, 'positive')]);
		expect(portToTake(definition, from, KINDS, { x: -1, y: 0 })?.id).toBe('plus');
	});

	it('should take the port that faces back along the way the line came', () => {
		const definition = part('bar', null, [port('left', 'power', 0, 10, 'positive'), port('right', 'power', 100, 10, 'positive')]);
		expect(portToTake(definition, from, KINDS, { x: -200, y: 0 })?.id).toBe('left');
		expect(portToTake(definition, from, KINDS, { x: 200, y: 0 })?.id).toBe('right');
	});

	it('should have nothing for a part with no port of a kind that connects', () => {
		expect(portToTake(part('pump', null, [port('in', 'water', 0, 0)]), from, KINDS, null)).toBeNull();
	});
});

describe('connectsTo', () => {
	const from = port('out', 'power', 0, 0);

	it('should not offer what is cut to length, which has no ports of its own', () => {
		const cable = part('cable', 'cable', [], { kind: 'cable', rollLengths: [], facts: {} } as unknown as TCore.PartDefinition['material']);
		expect(connectsTo(cable, from, KINDS)).toBe(false);
		expect(connectsTo(part('fuse', null, [port('a', 'power', 0, 0)]), from, KINDS)).toBe(true);
	});
});

describe('addGroups', () => {
	const hose = part('hose', 'hose', [], { kind: 'hose', rollLengths: [], facts: {} } as unknown as TCore.PartDefinition['material']);

	it('should hold a category as one shelf whichever pack brings it, and show all of it with no groups at all', () => {
		const packs = [pack('one', [part('tank-a', 'tank', []), part('pump-a', 'pump', []), hose]), pack('two', [part('tank-b', 'tank', [])])];
		const groups = addGroups(packs);
		expect(groups).toHaveLength(1);
		expect(groups[0]?.label).toBeNull();
		const shelves = groups[0]?.shelves ?? [];
		expect(shelves.map((shelf) => (shelf.type === 'shelf' ? shelf.label : ''))).toEqual(['Hose', 'Pump', 'Tank']);
		const tanks = shelves.find((shelf) => shelf.key.toLowerCase() === 'tank');
		expect(tanks?.type === 'shelf' ? tanks.entries.map((entry) => entry.part.id) : []).toEqual(['tank-a', 'tank-b']);
		expect(drawnWithShelf(packs)?.type === 'shelf' ? drawnWithShelf(packs)?.key : null).toBe('drawn-with');
	});

	it('should follow the order packs give, across packs, and put what no pack gathers last', () => {
		const one = { ...pack('one', [part('tank-a', 'tank', []), part('cell', 'battery', [])]), catalogGroups: [{ name: 'Power', order: 10, categories: ['battery'] }] } as TCore.Pack;
		const two = { ...pack('two', [part('tank-b', 'tank', []), part('valve-b', 'valve', []), part('sprocket', 'invented', [])]), catalogGroups: [{ name: 'Water', order: 5, categories: ['valve', 'tank'] }, { name: 'Power', order: 10, categories: [] }] } as TCore.Pack;
		const groups = addGroups([one, two]);
		expect(groups.map((group) => group.label)).toEqual(['Water', 'Power', 'Other']);
		expect(groups[0]?.shelves.map((shelf) => (shelf.type === 'shelf' ? shelf.label : ''))).toEqual(['Valve', 'Tank']);
		// A category one pack gathers and another doesn't stays with what's on that pack's own list
		expect(groups[2]?.shelves.map((shelf) => (shelf.type === 'shelf' ? shelf.label : ''))).toEqual(['Invented', 'Tank']);
	});
});
