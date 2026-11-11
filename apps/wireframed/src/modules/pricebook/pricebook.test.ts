import { afterEach, describe, expect, it } from 'vitest';
import type { DiagramDoc, DiagramNode } from '@/modules/diagram/types';
import { estimateCost } from '@/modules/costs/estimate';
import { componentKey, cableKey, fuseKey, parsePriceBookCsv, priceBookToCsv, type PriceBookEntry } from './book';
import { isKnownPriceKey } from './items';
import { setLoadedPriceBook } from './store';

afterEach(() => setLoadedPriceBook([]));

const LIST = { gbp: 100, usd: 130, eur: 115 };

const part = (overrides: Partial<DiagramNode> = {}): DiagramNode => ({
	id: 'a',
	componentId: 'inverter',
	type: 'inverter',
	label: 'Inverter',
	brand: 'generic',
	hasModels: true,
	shape: null,
	x: 0,
	y: 0,
	width: 10,
	height: 10,
	ports: [],
	data: {},
	price: LIST,
	...overrides
});

const docWith = (...nodes: DiagramNode[]): DiagramDoc => ({ version: 1, nodes, wires: [] });
const entry = (id: string, fields: Partial<PriceBookEntry>): PriceBookEntry => ({ id, label: id, currency: 'gbp', unit: 'each', ...fields });

describe('a price book in estimates', () => {
	it('changes nothing when empty', () => {
		expect(estimateCost(docWith(part())).total).toEqual(LIST);
	});

	it('replaces a part\'s price in the book\'s own currency only', () => {
		setLoadedPriceBook([entry(componentKey('inverter'), { price: 80 })]);
		const { total } = estimateCost(docWith(part()));
		expect(total).toEqual({ gbp: 80, usd: 130, eur: 115 });
	});

	it('prefers a model\'s price over the component\'s', () => {
		setLoadedPriceBook([entry(componentKey('inverter'), { price: 80 }), entry(componentKey('inverter', 'big'), { price: 200 })]);
		expect(estimateCost(docWith(part({ modelId: 'big' }))).total.gbp).toBe(200);
		expect(estimateCost(docWith(part({ modelId: 'small' }))).total.gbp).toBe(80);
	});

	it('uses the price first, then the cost', () => {
		setLoadedPriceBook([entry(componentKey('inverter'), { cost: 60 })]);
		expect(estimateCost(docWith(part())).total.gbp).toBe(60);
		setLoadedPriceBook([entry(componentKey('inverter'), { cost: 60, price: 90 })]);
		expect(estimateCost(docWith(part())).total.gbp).toBe(90);
	});

	it('prices a part with no list price at all', () => {
		setLoadedPriceBook([entry(componentKey('mystery'), { price: 12, currency: 'usd' })]);
		const estimate = estimateCost(docWith(part({ componentId: 'mystery', label: 'Mystery', price: undefined as never })));
		expect(estimate.unpriced).toEqual([]);
		expect(estimate.total.usd).toBe(12);
	});

	it('prices fuses by rating', () => {
		const fused = part({ componentId: 'fuse-block', fusePrice: { gbp: 5, usd: 6, eur: 6 }, data: { fuses: [{ amp: '30A' }, { amp: '40' }, { amp: '' }] } });
		expect(estimateCost(docWith(fused)).total.gbp).toBe(110);
		setLoadedPriceBook([entry(fuseKey('fuse-block', '30'), { price: 9 })]);
		expect(estimateCost(docWith(fused)).total.gbp).toBe(114);
	});
});

describe('reading a price book file', () => {
	const read = (text: string) => parsePriceBookCsv(text, { currency: 'gbp' });

	it('reads prices, suppliers and units', () => {
		const { entries, problems } = read(
			'Key,Item,Unit,Cost (GBP),Price (GBP),Supplier,SKU\ncomponent:inverter|big,Big one,each,60,"1,090.50",Acme,X1\ncable:6mm²,6mm² cable,ft,,1.2,,\n'
		);
		expect(problems).toEqual([]);
		expect(entries).toEqual([
			{ id: 'component:inverter|big', label: 'Big one', currency: 'gbp', unit: 'each', cost: 60, price: 1090.5, supplier: 'Acme', sku: 'X1' },
			{ id: 'cable:6mm²', label: '6mm² cable', currency: 'gbp', unit: 'ft', price: 1.2 }
		]);
	});

	it('skips the blank lines of a downloaded file', () => {
		expect(read('Key,Item,Cost,Price\ncomponent:a,A,,\ncomponent:b,B,,5\n').entries.map((row) => row.id)).toEqual(['component:b']);
	});

	it('explains each whole-file failure', () => {
		expect(read('').problems[0]?.message).toBe('The file is empty.');
		expect(read('Key;Price\na;1').problems[0]?.message).toContain('semicolons');
		expect(read('Item,Price\nA,1').problems[0]?.message).toContain('No "Key" column');
		expect(read('Key,Item\ncomponent:a,A').problems[0]?.message).toContain('nothing in this file to import');
		expect(read('Key,Price (USD)\ncomponent:a,1').problems[0]?.message).toContain('in USD, but your price book is in GBP');
	});

	it('explains each bad line, and keeps the good ones', () => {
		const { entries, problems } = read(
			[
				'Key,Unit,Cost,Price',
				',,1,',
				'nonsense,,1,',
				'component:a,,1,',
				'component:a,,2,',
				'component:b,,abc,',
				'component:c,,,-3',
				'cable:6mm²,yard,1,'
			].join('\n')
		);
		expect(entries.map((row) => row.id)).toEqual(['component:a']);
		expect(problems.map((problem) => problem.line)).toEqual([2, 3, 5, 6, 7, 8]);
		expect(problems[0]?.message).toContain('No key');
		expect(problems[1]?.message).toContain('not a key this page wrote');
		expect(problems[2]?.message).toContain('Same key as line 4');
		expect(problems[3]?.message).toContain('Cost "abc"');
		expect(problems[4]?.message).toContain('Price "-3"');
		expect(problems[5]?.message).toContain('per m or per ft');
	});

	it('checks keys against the catalogue when asked', () => {
		const ids = new Set(['inverter']);
		const { entries, problems } = parsePriceBookCsv('Key,Price\ncomponent:inverter|big,1\ncomponent:gone,1\ncable:6mm²,1\n', {
			currency: 'gbp',
			isKnownKey: (key) => isKnownPriceKey(key, ids)
		});
		expect(entries.map((row) => row.id)).toEqual(['component:inverter|big', 'cable:6mm²']);
		expect(problems[0]?.message).toContain('"component:gone" is not an item');
	});

	it('reads back what it writes', () => {
		const book = [entry('component:a', { label: 'Part, with comma', cost: 1, price: 2, supplier: 'S "1"', sku: 'K' }), entry(cableKey('6mm²'), { unit: 'm', price: 3 })];
		expect(read(priceBookToCsv(book, 'gbp')).entries).toEqual(book);
	});
});
