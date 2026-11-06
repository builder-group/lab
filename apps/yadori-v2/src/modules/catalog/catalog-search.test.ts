import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { catalogSections, keySpec, searchCatalog } from './catalog-search';

function part(id: string, name: string, overrides: Partial<TCore.PartDefinition> = {}): TCore.PartDefinition {
	return { id, name, brand: null, model: null, category: null, unit: 'piece', body: null, art: null, image: null, referenceImage: null, material: null, price: null, ...overrides };
}

function pack(id: string, parts: TCore.PartDefinition[]): TCore.Pack {
	return { manifest: { format: 'yadori.pack/1', id, version: '1.0.0', name: id, licence: 'x' }, domains: [], portKinds: [], parts, tables: [], rules: [], art: {} };
}

describe('searchCatalog function', () => {
	const packs = [pack('a', [part('1', 'Brass tee', { category: 'fitting' }), part('2', 'Tee valve'), part('3', 'Pump', { brand: 'Teeworks' })])];

	it('should put names that start with the search first', () => {
		expect(searchCatalog(packs, 'tee').map((entry) => entry.part.id)).toEqual(['2', '1', '3']);
	});

	it('should need every word, and find brand and category', () => {
		expect(searchCatalog(packs, 'brass fitting').map((entry) => entry.part.id)).toEqual(['1']);
		expect(searchCatalog(packs, 'brass pump')).toEqual([]);
	});

	it('should show everything for an empty search', () => {
		expect(searchCatalog(packs, '  ')).toHaveLength(3);
	});

	it('should stay quick for thousands of parts', () => {
		const many = [pack('big', Array.from({ length: 5000 }, (_, index) => part(String(index), `Part number ${String(index)}`)))];
		const start = performance.now();
		expect(searchCatalog(many, 'number 499').length).toBeGreaterThan(0);
		expect(performance.now() - start).toBeLessThan(100);
	});
});

describe('keySpec function', () => {
	it('should show a size when known', () => {
		const fact = (value: number) => ({ value, unit: 'mm', source: null });
		expect(keySpec(part('1', 'Box', { body: { width: fact(10), height: fact(20), depth: null } }))).toBe('10 × 20 mm');
	});

	it('should show what a material is first, whatever a pack calls it', () => {
		const material = { kind: 'rope', rollLengths: [25], facts: { thickness: { value: 6, unit: 'mm', source: null } } };
		expect(keySpec(part('1', 'Rope', { material }))).toBe('6 mm, 25 m roll');
	});

	it('should say the unit for something sold by area', () => {
		expect(keySpec(part('1', 'Mat', { unit: 'm2' }))).toBe('by the m²');
	});
});

describe('catalogSections function', () => {
	it('should section by category with no category last, and name packs only when there are several', () => {
		const one = pack('a', [part('1', 'B', { category: 'zebra' }), part('2', 'A'), part('3', 'C', { category: 'apple' })]);
		expect(catalogSections([one]).map((section) => [section.label, section.packLabel])).toEqual([
			['Apple', null],
			['Zebra', null],
			['Other', null]
		]);
		expect(catalogSections([one, pack('b', [part('4', 'D')])])[0]?.packLabel).toBe('a 1.0.0');
	});
});
