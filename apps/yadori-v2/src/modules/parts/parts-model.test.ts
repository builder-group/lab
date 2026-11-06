import { describe, expect, it } from 'vitest';
import { analyzeProject, emptyProject, type TCore } from '@/environment/core';
import { applyCommands } from '@/modules/project';
import { buildPartRows, buildViewRows, EMPTY_FILTER, freeKey, sidebarSections, subtotalsOf, typedPartDefinition, usualCurrency, type TGroupBy, type TViewOptions } from './parts-model';

function definition(id: string, overrides: Partial<TCore.PartDefinition> = {}): TCore.PartDefinition {
	return { ...typedPartDefinition(id, id, null), ...overrides };
}

const fact = (value: number) => ({ value, unit: 'mm', source: null });
const price = (amount: number, currency = 'EUR'): TCore.Price => ({ amount, currency, date: null, link: null });

function project(): TCore.Project {
	const base = emptyProject();
	const canvasId = base.canvases[0]?.id ?? '';
	const [isOk, error, next] = applyCommands(base, [
		{ name: 'part.add', input: { id: 'battery', definition: definition('battery', { name: 'Battery', category: 'power', body: { width: fact(10), height: fact(10), depth: null }, price: price(100) }) } },
		{ name: 'part.add', input: { id: 'fuse', definition: definition('fuse', { name: 'Fuse', category: 'power', body: { width: fact(10), height: fact(10), depth: null } }), extraQuantity: 1 } },
		{ name: 'part.add', input: { id: 'mat', definition: definition('mat', { name: 'Mat', unit: 'm2', price: price(9.99) }), extraQuantity: 3 } },
		{ name: 'part.add', input: { id: 'valve', definition: definition('valve', { name: 'Valve', category: 'water', body: { width: fact(10), height: fact(10), depth: null }, price: price(20, 'USD') }), extraQuantity: 2 } },
		{ name: 'placement.add', input: { id: 'b1', canvasId, partId: 'battery', x: 0, y: 0 } },
		{ name: 'placement.add', input: { id: 'b2', canvasId, partId: 'battery', x: 0, y: 0 } },
		{ name: 'placement.add', input: { id: 'v1', canvasId, partId: 'valve', x: 0, y: 0 } },
		{ name: 'part.setPurchaseStatus', input: { id: 'mat', status: 'bought' } }
	]);
	if (!isOk) {
		throw new Error(JSON.stringify(error));
	}
	return next;
}

function rows(document = project()) {
	const [isOk, , analysis] = analyzeProject(document, []);
	return buildPartRows(document, isOk ? analysis : null);
}

function options(group: TGroupBy, overrides: Partial<TViewOptions> = {}): TViewOptions {
	return { group, sort: null, filter: EMPTY_FILTER, collapsed: new Set(), addingIn: null, ...overrides };
}

describe('buildPartRows function', () => {
	it('should say where each line stands, from what is known about it', () => {
		const byId = new Map(rows().map((row) => [row.id, row]));
		expect(byId.get('battery')).toMatchObject({ quantity: 2, placedKind: 'on-canvas' });
		expect(byId.get('fuse')).toMatchObject({ quantity: 1, placedKind: 'not-placed', placedLabel: 'Not placed' });
		expect(byId.get('mat')).toMatchObject({ quantity: 3, placedKind: 'list-only', placedLabel: 'List only' });
		expect(byId.get('valve')).toMatchObject({ quantity: 2, placedKind: 'partly', placedLabel: '1 of 2 placed' });
	});

	it('should never treat a missing price as zero', () => {
		const fuse = rows().find((row) => row.id === 'fuse');
		expect(fuse?.total).toBeNull();
		expect(fuse?.gaps).toContain('missing-price');
	});

	it('should prefer what was paid over the list price', () => {
		const document = project();
		const [isOk, , paid] = applyCommands(document, [{ name: 'part.setPricePaid', input: { id: 'mat', pricePaid: { amount: 25, currency: 'EUR' } } }]);
		expect(isOk).toBe(true);
		expect(rows(paid as TCore.Project).find((row) => row.id === 'mat')?.total).toEqual({ amount: 25, currency: 'EUR' });
	});

	it('should still give rows when analysis has no answer', () => {
		const document = project();
		expect(buildPartRows(document, null).find((row) => row.id === 'battery')?.quantity).toBe(2);
	});

	it('should add up to the same totals as the core', () => {
		const document = project();
		const [isOk, , analysis] = analyzeProject(document, []);
		expect(isOk).toBe(true);
		const { subtotals } = subtotalsOf(buildPartRows(document, analysis ?? null));
		expect(subtotals).toEqual((analysis?.budget.totals ?? []).map((total) => ({ currency: total.currency, amount: total.known })));
	});
});

describe('subtotalsOf function', () => {
	it('should keep currencies apart and count what has no price', () => {
		const { subtotals, unpriced } = subtotalsOf(rows());
		expect(subtotals).toEqual([
			{ currency: 'EUR', amount: 229.97 },
			{ currency: 'USD', amount: 40 }
		]);
		expect(unpriced).toBe(1);
	});
});

describe('buildViewRows function', () => {
	it('should group by category with no category last, and one name field at the foot', () => {
		const view = buildViewRows(rows(), project(), options('category'));
		expect(view.map((row) => row.key)).toEqual(['group:power', 'part:battery', 'part:fuse', 'group:water', 'part:valve', 'group:', 'part:mat', 'add:']);
	});

	it('should group by status in status order, with the field under Needed', () => {
		const view = buildViewRows(rows(), project(), options('status'));
		expect(view.map((row) => row.key)).toEqual(['group:needed', 'part:battery', 'part:fuse', 'part:valve', 'add:needed', 'group:bought', 'part:mat']);
	});

	it('should still offer the field under Needed when nothing is needed', () => {
		const onlyBought = rows().filter((row) => row.id === 'mat');
		const view = buildViewRows(onlyBought, project(), options('status'));
		expect(view.map((row) => row.key)).toEqual(['group:needed', 'add:needed', 'group:bought', 'part:mat']);
	});

	it('should group by canvas, with what is on none last, so a line never counts twice', () => {
		const document = project();
		const canvasId = document.canvases[0]?.id ?? '';
		const view = buildViewRows(rows(), document, options('canvas'));
		expect(view.filter((row) => row.type === 'group').map((row) => row.key)).toEqual([`group:${canvasId}`, 'group:']);
		expect(view.filter((row) => row.type === 'part')).toHaveLength(4);
	});

	it('should fold a group and keep its count and subtotal', () => {
		const view = buildViewRows(rows(), project(), options('category', { collapsed: new Set(['power']) }));
		const power = view.find((row) => row.key === 'group:power');
		expect(power?.type === 'group' ? power.group : null).toMatchObject({ isCollapsed: true, count: 2, unpriced: 1 });
		expect(view.some((row) => row.key === 'part:battery')).toBe(false);
	});

	it('should filter by text, status, placement and missing price', () => {
		const keys = (filter: Partial<typeof EMPTY_FILTER>) => buildViewRows(rows(), project(), options('none', { filter: { ...EMPTY_FILTER, ...filter } })).flatMap((row) => (row.type === 'part' ? [row.row.id] : []));
		expect(keys({ text: 'bat' })).toEqual(['battery']);
		expect(keys({ statuses: ['bought'] })).toEqual(['mat']);
		expect(keys({ placed: 'list-only' })).toEqual(['mat']);
		expect(keys({ placed: 'not-placed' })).toEqual(['fuse', 'valve']);
		expect(keys({ isMissingPrice: true })).toEqual(['fuse']);
	});

	it('should sort with unknown last in both directions', () => {
		const order = (isDescending: boolean) => buildViewRows(rows(), project(), options('none', { sort: { column: 'each', isDescending } })).flatMap((row) => (row.type === 'part' ? [row.row.id] : []));
		expect(order(false)).toEqual(['mat', 'valve', 'battery', 'fuse']);
		expect(order(true)).toEqual(['battery', 'valve', 'mat', 'fuse']);
	});
});

describe('sidebarSections function', () => {
	it('should sort lines into not placed, placed and list only', () => {
		const sections = sidebarSections(rows());
		expect(sections.notPlaced.map((row) => row.id)).toEqual(['fuse']);
		expect(sections.placed.map((row) => row.id)).toEqual(['battery', 'valve']);
		expect(sections.listOnly.map((row) => row.id)).toEqual(['mat']);
	});
});

describe('freeKey function', () => {
	it('should make a key from a name and avoid taken ones', () => {
		expect(freeKey({}, 'Brass tee, 12 mm')).toBe('brass-tee-12-mm');
		expect(freeKey({ 'brass-tee': 1 }, 'Brass tee')).toBe('brass-tee-2');
		expect(freeKey({}, '水')).toBe('part');
	});
});

describe('usualCurrency function', () => {
	it('should pick the most used, or a default with no prices', () => {
		expect(usualCurrency(rows())).toBe('EUR');
		expect(usualCurrency([])).toBe('EUR');
	});
});
