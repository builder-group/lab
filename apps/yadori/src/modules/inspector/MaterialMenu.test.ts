import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { materialChoices, materialOffers, type TMaterialChoice } from './MaterialMenu';

function choice(id: string, fit: number, isListed: boolean, refused: string[] = []): TMaterialChoice {
	return { id, label: id, definition: {} as TCore.PartDefinition, fit, refused, isListed };
}

function cable(name: string, area: number): TCore.PartDefinition {
	return { id: name, name, material: { kind: 'cable', rollLengths: [], facts: { crossSection: { value: area, unit: 'mm2', source: null } } } } as unknown as TCore.PartDefinition;
}

describe('materialChoices', () => {
	it('should go by size and not by name when nothing is suggested', () => {
		const document = { parts: {} } as unknown as TCore.Project;
		const parts = [cable('Battery cable 1/0 AWG', 53.49), cable('Battery cable 10 AWG', 5.26), cable('Battery cable 18 AWG', 0.823), cable('Battery cable 2 AWG', 33.62)];
		const pack = { manifest: { id: 'pack', version: '1' }, parts, art: {}, portKinds: [] } as unknown as TCore.Pack;
		const names = materialChoices(document, [pack], { kinds: [], suggested: null, conductors: 1 }).map((one) => one.label);
		expect(names).toEqual(['Battery cable 18 AWG', 'Battery cable 10 AWG', 'Battery cable 2 AWG', 'Battery cable 1/0 AWG']);
	});
});

describe('materialOffers', () => {
	const suggested = { kinds: ['power'], conductors: 1, suggested: { value: 6, unit: 'mm2' } };
	const unsaid = { kinds: ['power'], conductors: 1, suggested: null };

	it('should offer what meets the suggestion, smallest first, and nothing under it', () => {
		const choices = [choice('6', 0, false), choice('10', 4, true), choice('16', 10, false), choice('35', 29, false), choice('4', 1e6 + 2, true)];
		expect(materialOffers(choices, suggested).map((one) => one.id)).toEqual(['6', '10', '16']);
	});

	it('should offer only what the project draws with when nothing is suggested, and guess nothing', () => {
		const choices = [choice('listed', 1e5, true), choice('unlisted', 1e5, false)];
		expect(materialOffers(choices, unsaid).map((one) => one.id)).toEqual(['listed']);
		expect(materialOffers([choice('unlisted', 1e5, false)], unsaid)).toEqual([]);
	});

	it('should never offer what is refused, or what has the wrong number of cores', () => {
		const choices = [choice('hose', 1e9, true, ['power']), choice('three-core', 1e8, true)];
		expect(materialOffers(choices, unsaid)).toEqual([]);
	});
});
