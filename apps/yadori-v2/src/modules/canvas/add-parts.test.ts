import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { addShelves, connectsTo, portToTake } from './add-parts';

function port(id: string, kind: string, x: number, y: number, polarity?: string): TCore.Port {
	return { id, name: id, kind, x, y, facts: polarity != null ? { polarity: { value: polarity, unit: null, source: null } } : {} };
}

function part(id: string, category: string | null, ports: TCore.Port[], material: TCore.PartDefinition['material'] = null): TCore.PartDefinition {
	return { id, name: id, brand: null, model: null, category, links: [], unit: 'piece', body: null, art: null, image: null, referenceImage: null, ports, behaviours: [], material, price: null, priceHistory: [], sources: {} };
}

const KINDS = new Map<string, TCore.PortKind>([
	['power', { id: 'power', name: 'Power', connectsTo: ['power'], hue: 28, neutral: null, pattern: 'solid', icon: null } as unknown as TCore.PortKind],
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

describe('addShelves', () => {
	it('should put what is drawn with first, and hold a category as one shelf whichever pack brings it', () => {
		const hose = part('hose', 'hose', [], { kind: 'hose', rollLengths: [], facts: {} } as unknown as TCore.PartDefinition['material']);
		const packs = [pack('one', [part('tank-a', 'tank', []), part('pump-a', 'pump', []), hose]), pack('two', [part('tank-b', 'tank', [])])];
		const shelves = addShelves(packs);
		const labels = shelves.map((shelf) => (shelf.type === 'shelf' ? shelf.label : ''));
		expect(labels[0]).toBe('Cables and hoses');
		const tanks = shelves.find((shelf) => shelf.key.toLowerCase() === 'tank');
		expect(tanks?.type === 'shelf' ? tanks.entries.map((entry) => entry.part.id) : []).toEqual(['tank-a', 'tank-b']);
	});
});
