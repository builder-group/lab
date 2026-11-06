import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { materialOffers, type TMaterialChoice } from './MaterialMenu';

function choice(id: string, fit: number, isListed: boolean, refused: string[] = []): TMaterialChoice {
	return { id, label: id, definition: {} as TCore.PartDefinition, fit, refused, isListed };
}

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
