import { describe, expect, it } from 'vitest';
import { totalsOf, type Line, type MaterialRow, type PriceEntry } from '@/modules/exports/materials';
import type { MaterialOverride } from '@/modules/diagram/types';
import { priceLine } from '@/modules/schedules/pricing';
import { markupFor, normaliseRules, type PricingRules } from './rules';
import reference from './pricing-rule-cases.json';

const RULES = reference.rateCases[0]?.rules as PricingRules;
const toEntry = (entry: { cost_minor: number; sell_minor: number | null; supplier: string; sku: string } | null): PriceEntry | null =>
	entry && { ...(entry.cost_minor !== null ? { cost: entry.cost_minor / 100 } : {}), ...(entry.sell_minor !== null ? { price: entry.sell_minor / 100 } : {}), supplier: entry.supplier, sku: entry.sku, currency: 'gbp', unit: 'each' };

describe('pricing rules', () => {
	it('picks the brand, then category, then default rate', () => {
		for (const { category, brand, rules, answer } of reference.rateCases) expect(markupFor(category as string, brand as string, rules as PricingRules | null)).toEqual(answer);
	});

	it('prices a line the same', () => {
		for (const { name, bookEntry, override, line, answer } of reference.priceCases) {
			const priced = priceLine(line as unknown as Line, toEntry(bookEntry), override as MaterialOverride | null, 'gbp', markupFor(line.category, line.brandKey, RULES));
			expect({ name, unitCostMinor: priced.unitCostMinor, unitSellMinor: priced.unitSellMinor, lineSellMinor: priced.lineSellMinor, sellSource: priced.meta.sellSource, markupPct: priced.meta.markupPct, markupFrom: priced.meta.markupFrom, lockChanged: priced.meta.lockChanged }).toEqual({ name, ...answer });
		}
	});

	it('adds tax to the totals the same', () => {
		for (const { taxPct, answer } of reference.totalsCases) {
			const { taxPct: pct, taxMinor, sellIncTaxMinor, sellMinor } = totalsOf(reference.rows.map((row) => ({ ...row, sourceKey: row.meta.sellSource })) as unknown as MaterialRow[], taxPct);
			expect({ taxPct: pct, taxMinor, sellIncTaxMinor, sellMinor }).toEqual(answer);
		}
	});

	it('reads stored values the same', () => {
		for (const { raw, answer } of reference.normalised) {
			const source = raw as { default_markup_pct?: unknown; markup_by_category?: unknown; markup_by_brand?: unknown; tax_pct?: unknown } | null;
			expect(normaliseRules({ defaultMarkupPct: source?.default_markup_pct, markupByCategory: source?.markup_by_category, markupByBrand: source?.markup_by_brand, taxPct: source?.tax_pct })).toEqual(answer);
		}
	});
});
