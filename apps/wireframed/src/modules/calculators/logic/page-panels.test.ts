import { describe, expect, it } from 'vitest';
import { CALCULATORS } from '../registry';
import { capacityFootnote, capacityRows, capacityTitle, capacityUsable, chargingRows, hoursToFull, relatedSlugsFor, safetyNotesFor } from './page-panels';

describe('capacity panel', () => {
	it('counts what the usable energy buys, rounding down', () => {
		// 200 Ah at 12.8 V, 80% depth of discharge.
		const rows = capacityRows(2048);
		expect(rows.map((row) => row.result)).toEqual(['5 days', '31 times', '136 times', '13 nights', '20 times', '25 movies', '81 hrs', '34 hrs']);
		expect(rows[0]?.label).toBe('Run a compressor fridge');
	});

	it('fills in the wording', () => {
		expect(capacityTitle(200)).toBe('What can 200 Ah actually power?');
		expect(capacityUsable(2048)).toBe('2 kWh usable');
		expect(capacityFootnote(2048, 80)).toContain('2048 Wh usable capacity (80% depth of discharge)');
	});
});

describe('charging comparison', () => {
	it('runs from the usable floor to full, tapering past the knee', () => {
		expect(hoursToFull({ ah: 100, isLithium: true, maxChargeA: 100 }, 10)).toBeCloseTo(7.5 + 0.6);
		expect(hoursToFull({ ah: 100, isLithium: false, maxChargeA: 100 }, 10)).toBeCloseTo(3 + 4);
	});

	it('cannot charge faster than the batteries take', () => {
		expect(hoursToFull({ ah: 100, isLithium: false, maxChargeA: 20 }, 50)).toBe(hoursToFull({ ah: 100, isLithium: false, maxChargeA: 20 }, 20));
	});

	it('compares the sizes the design questions would fit', () => {
		const rows = chargingRows({ ah: 200, voltage: 12, isLithium: true, maxChargeA: 100 });
		expect(rows.map((row) => [row.id, row.size])).toEqual([
			['mains', '30 A'],
			['dcdc', '30 A'],
			['solar', '400 W']
		]);
		expect(rows[0]?.time).toBe('5.4 h');
		expect(rows[2]?.time).toBe('1.6 days at 5 sun hours');
	});
});

describe('every calculator page', () => {
	it.each(CALCULATORS.map((entry) => entry.slug))('%s has safety notes and related calculators that exist', (slug) => {
		expect(safetyNotesFor(slug).length).toBeGreaterThan(0);
		const related = relatedSlugsFor(slug);
		expect(related.length).toBe(3);
		for (const id of related) {
			expect(id).not.toBe(slug);
			expect(CALCULATORS.some((entry) => entry.slug === id)).toBe(true);
		}
	});

	it('the mains note is on the pages that deal with mains', () => {
		const mains = safetyNotesFor('inverter-sizer').find((note) => note.startsWith('Mains'));
		expect(mains).toContain('can kill');
		expect(safetyNotesFor('shore-power-calculator')).toContain(mains);
	});
});
