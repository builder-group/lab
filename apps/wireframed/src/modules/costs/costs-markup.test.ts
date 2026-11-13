import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram/types';
import { buildMaterials } from '@/modules/exports/materials';
import { generateSystem, type DesignData, type GeneratorSource } from '@/modules/generator';
import { cableKey, componentKey, priceEntryFor, setLoadedPriceBook, type PriceBookEntry } from '@/modules/pricebook';
import { NO_PRICING_RULES, setPricingRules } from '@/modules/pricebook/rules';
import { estimateCost } from './estimate';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const source: GeneratorSource = {
	loadPalette: async () => palette,
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) =>
		readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const entry = (id: string, fields: Partial<PriceBookEntry>): PriceBookEntry => ({ id, label: id, currency: 'gbp', unit: 'each', ...fields });

let doc: DiagramDoc;
beforeAll(async () => {
	doc = (await generateSystem({ systemVoltage: 48, chemistry: 'lithium', capacityAh: 200, inverterW: 5000, solarW: 3000, alternator: true, shore: true, loads: 'typical', brand: 'generic', standard: 'nec' }, source)).doc;
});
afterEach(() => {
	setLoadedPriceBook([]);
	setPricingRules(NO_PRICING_RULES);
});

const bom = (book: PriceBookEntry[]) =>
	buildMaterials(doc, { palette, currency: 'gbp', rules: { ...NO_PRICING_RULES, defaultMarkupPct: 25 }, priceFor: (keys) => priceEntryFor(book, keys) });
const batteryLine = () => estimateCost(doc).parts.find((line) => /battery/i.test(line.label));

describe('Parts and costs agrees with the bill of materials on your markup', () => {
	it('a cost with no price takes the markup, as the BOM does', () => {
		const baseline = estimateCost(doc);
		const book = [entry(componentKey('lithium-battery'), { cost: 400 })];
		setLoadedPriceBook(book);
		setPricingRules({ ...NO_PRICING_RULES, defaultMarkupPct: 25 });
		const row = bom(book).rows.find((candidate) => candidate.meta.bookEntry === book[0]);
		expect(row?.unitCostMinor).toBe(40000);
		expect(row?.unitSellMinor).toBe(50000);
		const line = batteryLine();
		expect(line?.cost.gbp).toBe((50000 / 100) * (line?.count ?? 0));
		expect(baseline.total.gbp).not.toBe(estimateCost(doc).total.gbp);
	});

	it('no markup leaves the cost as the price', () => {
		setLoadedPriceBook([entry(componentKey('lithium-battery'), { cost: 400 })]);
		const line = batteryLine();
		expect(line?.cost.gbp).toBe(400 * (line?.count ?? 0));
	});

	it('a price of your own beats the markup', () => {
		setLoadedPriceBook([entry(componentKey('lithium-battery'), { cost: 400, price: 450 })]);
		setPricingRules({ ...NO_PRICING_RULES, defaultMarkupPct: 25 });
		const line = batteryLine();
		expect(line?.cost.gbp).toBe(450 * (line?.count ?? 0));
	});

	it("uses the part's category and brand rate before the default", () => {
		setLoadedPriceBook([entry(componentKey('lithium-battery'), { cost: 100 })]);
		const node = doc.nodes.find((candidate) => candidate.componentId === 'lithium-battery');
		setPricingRules({ ...NO_PRICING_RULES, defaultMarkupPct: 10, markupByCategory: { [node?.category ?? '']: 50 } });
		const line = batteryLine();
		expect(line?.cost.gbp).toBe(150 * (line?.count ?? 0));
	});

	it('marks up cable and terminals on their own categories', () => {
		const wire = doc.wires.find((candidate) => candidate.wireSize && candidate.wireLength === undefined && candidate.connectionType !== 'direct');
		expect(wire).toBeTruthy();
		const label = estimateCost(doc).cables[0]?.size as string;
		setLoadedPriceBook([entry(cableKey(label), { cost: 10, unit: 'm' })]);
		const plain = estimateCost(doc).cables[0];
		setPricingRules({ ...NO_PRICING_RULES, markupByCategory: { cable: 100 } });
		const marked = estimateCost(doc).cables[0];
		expect(marked?.cost.gbp).toBeCloseTo((plain?.cost.gbp ?? 0) * 2, 6);
	});

	it('takes the most specific book entry, the same way round in both', () => {
		const book = [entry(componentKey('lithium-battery'), { price: 80 }), entry(componentKey('lithium-battery', 'big'), { price: 200 })];
		expect(priceEntryFor(book, [componentKey('lithium-battery', 'big'), componentKey('lithium-battery')])?.price).toBe(200);
		expect(priceEntryFor(book, [componentKey('lithium-battery', 'small'), componentKey('lithium-battery')])?.price).toBe(80);
		expect(priceEntryFor(book, ['component:other'])).toBeNull();
	});
});
