import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { materialFit } from './material-fit';

function cable(area: number, carries: string[], cores: number | null = null): TCore.PartDefinition {
	return {
		material: {
			kind: 'cable',
			rollLengths: [],
			facts: {
				crossSection: { value: area, unit: 'mm2', source: null },
				carries: { value: carries, unit: null, source: null },
				...(cores != null ? { cores: { value: cores, unit: null, source: null } } : {})
			}
		}
	} as unknown as TCore.PartDefinition;
}

describe('materialFit', () => {
	const input = { kinds: ['dc-power'], suggested: { value: 6, unit: 'mm2' }, conductors: 1 };

	it('should rank the smallest that meets the suggestion first', () => {
		expect(materialFit(cable(6, ['dc-power']), input)).toBeLessThan(materialFit(cable(10, ['dc-power']), input));
		expect(materialFit(cable(10, ['dc-power']), input)).toBeLessThan(materialFit(cable(4, ['dc-power']), input));
	});

	it('should rank what cannot carry the connection last', () => {
		expect(materialFit(cable(2.5, ['dc-power']), input)).toBeLessThan(materialFit(cable(6, ['ac-power']), input));
	});

	it('should rank a cable with the wrong number of cores below any that fits, by the fact its kind names', () => {
		const kinds = { cable: { one: 'cable', many: 'cables', article: null, conductorsFact: 'cores' } };
		expect(materialFit(cable(1.5, ['dc-power']), input, kinds)).toBeLessThan(materialFit(cable(6, ['dc-power'], 3), input, kinds));
		expect(materialFit(cable(6, ['dc-power'], 3), input)).toBe(0);
	});
});
