import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { catalogItems, catalogSections, isStrongMatch, keySpec, searchCatalog } from './catalog-search';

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
		// The best of a few runs: a cold start or a busy machine slows some, and only a slow search slows them all
		const times = Array.from({ length: 5 }, () => {
			const start = performance.now();
			expect(searchCatalog(many, 'number 499').length).toBeGreaterThan(0);
			return performance.now() - start;
		});
		expect(Math.min(...times)).toBeLessThan(100);
	});
});

describe('searching by what a thing is and what it is called', () => {
	const switches = pack('a', [part('iso', 'DC isolator 250 A', { category: 'switch' }), part('master', 'Master switch 300 A', { category: 'switch' })]);
	switches.searchWords = { switch: ['master switch', 'isolator'], 'lfp-cell': ['lifepo4'] };

	it('should put the part its name says first, ahead of others its category also answers to', () => {
		expect(searchCatalog([switches], 'master switch').map((entry) => entry.part.id)).toEqual(['master', 'iso']);
	});

	it('should count a name as saying a word whatever stands against it, and then go by what is most common', () => {
		const port = (kind: string): TCore.Port => ({ id: 'a', name: 'a', kind, x: 0, y: 0 });
		const one = pack('c', [part('dose', 'Dosing pump', { category: 'pump', ports: [port('diesel')] }), part('water', 'Water pump, compact', { category: 'pump', ports: [port('water')] }), part('other', 'Aqua 8F', { category: 'pump', ports: [port('water')] })]);
		one.searchWords = { pump: ['water pump'] };
		expect(searchCatalog([one], 'pump').map((entry) => entry.part.id)).toEqual(['water', 'dose', 'other']);
	});

	it('should take a chemistry from what a part says of itself, not from its category', () => {
		const one = pack('b', [part('efb', 'EFB starter battery 90 Ah', { category: 'battery' }), part('lfp-cell', 'Liontron LX 150 Ah', { category: 'battery' })]);
		one.searchWords = { battery: ['house battery'], 'lfp-cell': ['lifepo4'] };
		expect(searchCatalog([one], 'lifepo4').map((entry) => entry.part.id)).toEqual(['lfp-cell']);
	});
});

describe('isStrongMatch function', () => {
	const entry = (name: string, overrides: Partial<TCore.PartDefinition> = {}) => {
		const definition = part('1', name, overrides);
		return { pack: pack('a', [definition]), part: definition };
	};

	it('should hold for words a part goes by, and for the start of the word being typed', () => {
		expect(isStrongMatch(entry('Master switch 300 A'), 'master switch')).toBe(true);
		expect(isStrongMatch(entry('Master switch 300 A'), 'master swi')).toBe(true);
		expect(isStrongMatch(entry('ATO blade fuse 5 A'), 'ato 5a')).toBe(true);
		expect(isStrongMatch(entry('Compressor fridge', { category: 'fridge' }), 'fridge')).toBe(true);
		expect(isStrongMatch(entry('Phoenix 12/500', { brand: 'Victron' }), 'victron')).toBe(true);
	});

	it('should not hold for letters that only occur inside a word, or for one letter or two', () => {
		expect(isStrongMatch(entry('Inverter'), 'vert')).toBe(false);
		expect(isStrongMatch(entry('Master switch 300 A'), 'ma')).toBe(false);
		expect(isStrongMatch(entry('Master switch 300 A'), 'mast swi')).toBe(false);
		expect(isStrongMatch(entry('Master switch 300 A'), '   ')).toBe(false);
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

describe('a part with no size beside its sized twin', () => {
	const rated = (family: string, rating: number) => [{ type: 'protection', facts: { family: { value: family, unit: null, source: null }, rating: { value: rating, unit: 'A', source: null } } }] as TCore.PartDefinition['behaviours'];
	const mm = (value: number) => ({ value, unit: 'mm', source: null });
	const packs = [
		pack('a', [
			part('sized', 'Maker fuse 60 A', { behaviours: rated('mega', 60), body: { width: mm(68), height: mm(19), depth: null } }),
			part('twin', 'Plain fuse 60 A', { behaviours: rated('mega', 60) }),
			part('alone', 'Plain fuse 80 A', { behaviours: rated('mega', 80) })
		])
	];

	it('should be left out of the Catalog, while a part with no twin stays', () => {
		const listed = catalogSections(packs).flatMap((section) => section.entries.map((entry) => entry.part.id));
		expect([...listed].sort()).toEqual(['alone', 'sized']);
	});

	it('should still be found by its exact name', () => {
		expect(searchCatalog(packs, 'plain fuse 60 a').map((entry) => entry.part.id)).toEqual(['twin']);
		expect(searchCatalog(packs, 'plain fuse').map((entry) => entry.part.id)).toEqual(['alone']);
	});
});

describe('catalogItems function', () => {
	function rated(id: string, name: string, option: string, order: number): TCore.PartDefinition {
		const catalogGroup = { value: { name: 'Rope', option, order }, unit: null, source: null };
		return part(id, name, { behaviours: [{ type: 'any', facts: { catalogGroup } }] });
	}

	it('should fold the versions of a part into one row, in their own order', () => {
		const one = pack('a', [part('1', 'Bucket'), rated('2', 'Rope 150 m', '150 m', 150), rated('3', 'Rope 40 m', '40 m', 40), part('4', 'Zip')]);
		const items = catalogItems(one.parts.map((definition) => ({ pack: one, part: definition })));
		expect(items.map((item) => (item.type === 'part' ? item.entry.part.id : item.name))).toEqual(['1', 'Rope', '4']);
		const family = items[1];
		expect(family?.type === 'family' ? family.entries.map((entry) => entry.part.id) : null).toEqual(['3', '2']);
	});

	it('should leave a group of one as a plain part', () => {
		const one = pack('a', [rated('2', 'Rope 150 m', '150 m', 150)]);
		expect(catalogItems(one.parts.map((definition) => ({ pack: one, part: definition })))[0]?.type).toBe('part');
	});

	it('should find a rating the way a person types it, the part of no named brand first', () => {
		const fuse = (id: string, name: string, brand: string | null = null) => part(id, name, { brand });
		const one = pack('a', [fuse('1', 'ATO blade fuse 5 A'), fuse('2', 'ATO blade fuse 15 A'), fuse('3', 'Littelfuse ATO 5 A', 'Littelfuse'), fuse('4', 'MEGA fuse 40 A'), fuse('5', 'MEGA fuse 400 A'), fuse('6', 'Littelfuse MEGA 40 A', 'Littelfuse')]);
		const ids = (query: string): string[] => searchCatalog([one], query).map((entry) => entry.part.id);
		expect(ids('ATO 5').slice(0, 2)).toEqual(['1', '3']);
		expect(ids('ato 5a').slice(0, 2)).toEqual(['1', '3']);
		expect(ids('40 A MEGA').slice(0, 2)).toEqual(['4', '6']);
		expect(ids('40a mega').slice(0, 2)).toEqual(['4', '6']);
	});

	it('should find one version by its number, with numbers in order', () => {
		const one = pack('a', [rated('2', 'Rope 150 m', '150 m', 150), rated('3', 'Rope 40 m', '40 m', 40)]);
		expect(searchCatalog([one], 'rope').map((entry) => entry.part.id)).toEqual(['3', '2']);
		expect(searchCatalog([one], 'rope 150').map((entry) => entry.part.id)).toEqual(['2']);
	});
});
