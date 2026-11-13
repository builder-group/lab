import { describe, expect, it } from 'vitest';
import { tables } from './tables';

describe('electrical tables', () => {
	it('include all standards and conductor sizes', () => {
		expect(Object.keys(tables.standards).sort()).toEqual(['abyc', 'iec', 'nec']);
		expect(tables.mm2Sizes).toContain(35);
	});
});
