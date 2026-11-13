import type { TCore } from '@/environment/core';
import { categoryLabel } from '@/modules/inspector/format';

export type TPartColumn = 'name' | 'status' | 'quantity' | 'each' | 'total' | 'placed';
export type TGroupBy = 'none' | 'category' | 'status' | 'canvas';
export type TPlacedKind = 'on-canvas' | 'partly' | 'not-placed' | 'list-only' | 'material';

export interface TMoney {
	amount: number;
	currency: string;
}

export interface TPartRow {
	id: string;
	part: TCore.ProjectPart;
	definition: TCore.PartDefinition;
	name: string;
	category: string | null;
	status: TCore.PurchaseStatus;
	unit: TCore.StockUnit;
	/** In `unit`. A lower bound when `isQuantityComplete` is false. */
	quantity: number;
	/** What placements and runs need, the floor a typed quantity can't go under */
	baseQuantity: number;
	isQuantityComplete: boolean;
	/** Rests on a drawn length nobody has confirmed */
	isEstimate: boolean;
	placed: number;
	runCount: number;
	unitPrice: TCore.Price | null;
	pricePaid: TCore.Money | null;
	/** What was paid where that's known, the unit price times the quantity otherwise. Null when no price can say. */
	total: TMoney | null;
	gaps: TCore.BudgetGapReason[];
	placedKind: TPlacedKind;
	placedLabel: string;
	/** The canvases this part is on, in project order */
	canvasIds: string[];
	/** Lowercase, for the filter */
	searchText: string;
}

export interface TPartFilter {
	text: string;
	statuses: TCore.PurchaseStatus[];
	placed: 'not-placed' | 'on-canvas' | 'list-only' | null;
	isMissingPrice: boolean;
}

export const EMPTY_FILTER: TPartFilter = { text: '', statuses: [], placed: null, isMissingPrice: false };

export function isFilterActive(filter: TPartFilter): boolean {
	return filter.text.trim() !== '' || filter.statuses.length > 0 || filter.placed != null || filter.isMissingPrice;
}

export interface TPartSort {
	column: TPartColumn;
	isDescending: boolean;
}

export const STATUS_ORDER: TCore.PurchaseStatus[] = ['needed', 'ordered', 'bought'];
export const STATUS_LABEL: Record<TCore.PurchaseStatus, string> = { needed: 'Needed', ordered: 'Ordered', bought: 'Bought' };

/** One row of the table as it is laid out: a group head, a part or the name field that adds a part */
export type TViewRow =
	| { type: 'group'; key: string; group: TPartGroup }
	| { type: 'part'; key: string; row: TPartRow; groupKey: string | null }
	| { type: 'add'; key: string; groupKey: string | null; status: TCore.PurchaseStatus; category: string | null };

export interface TPartGroup {
	key: string;
	label: string;
	count: number;
	isCollapsed: boolean;
	subtotals: TMoney[];
	/** Lines the subtotal can't say anything about */
	unpriced: number;
	status: TCore.PurchaseStatus;
	category: string | null;
}

export function viewRowHeight(row: TViewRow): number {
	return row.type === 'group' ? 36 : 34;
}

/** The lines of the parts list. Works from the core's `materials`, and from the document alone when analysis has no answer. */
export function buildPartRows(project: TCore.Project, analysis: TCore.Analysis | null): TPartRow[] {
	const lines = new Map((analysis?.materials.lines ?? []).map((line) => [line.partId, line]));
	const gaps = new Map<string, TCore.BudgetGapReason[]>();
	for (const gap of analysis?.budget.gaps ?? []) {
		if (gap.partId != null) {
			gaps.set(gap.partId, [...(gaps.get(gap.partId) ?? []), gap.reason]);
		}
	}

	const canvasOrder = new Map(project.canvases.map((canvas, index) => [canvas.id, index]));
	const canvasesOfPart = new Map<string, Set<string>>();
	const placedOfPart = new Map<string, number>();
	const addCanvas = (partId: string, canvasId: string): void => {
		const set = canvasesOfPart.get(partId) ?? new Set<string>();
		set.add(canvasId);
		canvasesOfPart.set(partId, set);
	};
	for (const placement of Object.values(project.placements)) {
		addCanvas(placement.partId, placement.canvasId);
		placedOfPart.set(placement.partId, (placedOfPart.get(placement.partId) ?? 0) + 1);
	}
	for (const run of Object.values(project.runs)) {
		if (run.materialId != null) {
			addCanvas(run.materialId, run.canvasId);
		}
	}
	const canvasNames = new Map(project.canvases.map((canvas) => [canvas.id, canvas.name]));

	return Object.entries(project.parts).map(([id, part]) => {
		const { definition } = part;
		const line = lines.get(id);
		const placed = line?.placed ?? placedOfPart.get(id) ?? 0;
		const runCount = line?.runCount ?? 0;
		const quantity = line?.quantity ?? placed + part.extraQuantity;
		const unitPrice = line?.unitPrice ?? definition.price;
		const pricePaid = line?.pricePaid ?? part.purchase.pricePaid;
		const partGaps = gaps.get(id) ?? [];
		const canvasIds = [...(canvasesOfPart.get(id) ?? [])].sort((a, b) => (canvasOrder.get(a) ?? 0) - (canvasOrder.get(b) ?? 0));

		return {
			id,
			part,
			definition,
			name: definition.name,
			category: definition.category,
			status: part.purchase.status,
			unit: definition.unit,
			quantity,
			baseQuantity: Math.max(0, quantity - part.extraQuantity),
			isQuantityComplete: line?.isQuantityComplete ?? true,
			isEstimate: line?.isEstimate ?? false,
			placed,
			runCount,
			unitPrice,
			pricePaid,
			total: lineTotal(quantity, unitPrice, pricePaid, partGaps),
			gaps: partGaps,
			...placedOf(definition, placed, quantity, runCount, line?.rolls ?? 0, canvasIds.map((canvasId) => canvasNames.get(canvasId) ?? canvasId)),
			canvasIds,
			searchText: [definition.name, definition.brand, definition.model, definition.category].filter((text) => text != null).join(' ').toLowerCase()
		};
	});
}

function lineTotal(quantity: number, unitPrice: TCore.Price | null, pricePaid: TCore.Money | null, gaps: TCore.BudgetGapReason[]): TMoney | null {
	if (pricePaid != null) {
		return { amount: pricePaid.amount, currency: pricePaid.currency };
	}
	if (unitPrice == null || gaps.includes('ambiguous-roll-price')) {
		return null;
	}
	// In whole cents, as the core sums them, so a subtotal never disagrees with the budget
	return { amount: Math.round(quantity * Math.round(unitPrice.amount * 100)) / 100, currency: unitPrice.currency };
}

function placedOf(definition: TCore.PartDefinition, placed: number, quantity: number, runCount: number, rolls: number, canvasNames: string[]): { placedKind: TPlacedKind; placedLabel: string } {
	if (definition.material != null && placed === 0) {
		if (runCount > 0) {
			const connections = runCount === 1 ? '1 connection' : `${String(runCount)} connections`;
			return { placedKind: 'material', placedLabel: rolls > 0 ? `${connections}, ${rolls === 1 ? '1 roll' : `${String(rolls)} rolls`}` : connections };
		}
		return { placedKind: 'list-only', placedLabel: 'Not drawn yet' };
	}
	if (placed === 0) {
		return isDrawable(definition) ? { placedKind: 'not-placed', placedLabel: 'Not placed' } : { placedKind: 'list-only', placedLabel: 'List only' };
	}
	if (placed < quantity) {
		return { placedKind: 'partly', placedLabel: `${String(placed)} of ${String(quantity)} placed` };
	}
	return { placedKind: 'on-canvas', placedLabel: canvasNames.join(', ') };
}

/** Something a person would put on a canvas: it has ports, a size or a drawing. Insulation by the square metre doesn't. */
function isDrawable(definition: TCore.PartDefinition): boolean {
	return (definition.ports?.length ?? 0) > 0 || definition.body != null || definition.art != null;
}

export function matchesFilter(row: TPartRow, filter: TPartFilter): boolean {
	const text = filter.text.trim().toLowerCase();
	if (text !== '' && !text.split(/\s+/).every((word) => row.searchText.includes(word))) {
		return false;
	}
	if (filter.statuses.length > 0 && !filter.statuses.includes(row.status)) {
		return false;
	}
	if (filter.isMissingPrice && !hasPriceGap(row)) {
		return false;
	}
	switch (filter.placed) {
		case 'not-placed':
			return row.placedKind === 'not-placed' || row.placedKind === 'partly';
		case 'on-canvas':
			return row.placedKind === 'on-canvas' || row.placedKind === 'partly' || row.placedKind === 'material';
		case 'list-only':
			return row.placedKind === 'list-only';
		case null:
			return true;
	}
}

export function hasPriceGap(row: TPartRow): boolean {
	return row.gaps.includes('missing-price') || row.gaps.includes('ambiguous-roll-price');
}

const compareText = new Intl.Collator('en', { sensitivity: 'base', numeric: true }).compare;

function compareRows(a: TPartRow, b: TPartRow, sort: TPartSort | null): number {
	if (sort == null) {
		return compareText(a.name, b.name);
	}
	const direction = sort.isDescending ? -1 : 1;
	const byName = compareText(a.name, b.name);
	// Unknown stays last in both directions, so it never passes for the cheapest or dearest line
	const known = (x: number | null, y: number | null): number => {
		if (x == null || y == null) {
			return x == null && y == null ? byName : x == null ? 1 : -1;
		}
		return x !== y ? (x - y) * direction : byName;
	};
	switch (sort.column) {
		case 'name':
			return byName * direction;
		case 'status':
			return known(STATUS_ORDER.indexOf(a.status), STATUS_ORDER.indexOf(b.status));
		case 'quantity':
			return known(a.quantity, b.quantity);
		case 'each':
			return known(a.unitPrice?.amount ?? null, b.unitPrice?.amount ?? null);
		case 'total':
			return known(a.total?.amount ?? null, b.total?.amount ?? null);
		case 'placed':
			return known(a.placed, b.placed);
	}
}

const NO_CATEGORY = 'No category';
const NOT_ON_A_CANVAS = 'Not on a canvas';

function groupKeyOf(row: TPartRow, group: TGroupBy): string {
	switch (group) {
		case 'none':
			return '';
		case 'category':
			return row.category ?? '';
		case 'status':
			return row.status;
		case 'canvas':
			// The first canvas holds the line, so a subtotal never counts a line twice
			return row.canvasIds[0] ?? '';
	}
}

export interface TViewOptions {
	group: TGroupBy;
	sort: TPartSort | null;
	filter: TPartFilter;
	collapsed: ReadonlySet<string>;
	/** The group whose head asked for a name field. Null leaves one at the foot. */
	addingIn: string | null;
}

/** Lays the rows out: filter, sort, then group, with a subtotal on each group head */
export function buildViewRows(rows: TPartRow[], project: TCore.Project, options: TViewOptions): TViewRow[] {
	const { group, sort, filter, collapsed, addingIn } = options;
	const visible = rows.filter((row) => matchesFilter(row, filter)).sort((a, b) => compareRows(a, b, sort));

	const view: TViewRow[] = [];
	if (group === 'none') {
		for (const row of visible) {
			view.push({ type: 'part', key: `part:${row.id}`, row, groupKey: null });
		}
		view.push({ type: 'add', key: 'add:', groupKey: null, status: 'needed', category: null });
		return view;
	}

	const buckets = new Map<string, TPartRow[]>();
	for (const row of visible) {
		const key = groupKeyOf(row, group);
		buckets.set(key, [...(buckets.get(key) ?? []), row]);
	}
	const keys = orderGroupKeys([...buckets.keys()], group, project);
	// With no group chosen for the field, it sits under the status that new lines get, or at the very end
	const footKey = addingIn ?? (group === 'status' ? 'needed' : (keys[keys.length - 1] ?? ''));
	if (group === 'status' && !keys.includes(footKey)) {
		keys.unshift(footKey);
		keys.sort((a, b) => STATUS_ORDER.indexOf(a as TCore.PurchaseStatus) - STATUS_ORDER.indexOf(b as TCore.PurchaseStatus));
	}

	for (const key of keys) {
		const bucket = buckets.get(key) ?? [];
		const isCollapsed = collapsed.has(key);
		const status = group === 'status' ? (key as TCore.PurchaseStatus) : 'needed';
		const category = group === 'category' && key !== '' ? key : null;
		if (key !== '' || keys.length > 1 || group !== 'category' || bucket.length > 0) {
			view.push({
				type: 'group',
				key: `group:${key}`,
				group: {
					key,
					label: groupLabel(key, group, project),
					count: bucket.length,
					isCollapsed,
					...subtotalsOf(bucket),
					status,
					category
				}
			});
		}
		if (!isCollapsed) {
			for (const row of bucket) {
				view.push({ type: 'part', key: `part:${row.id}`, row, groupKey: key });
			}
		}
		if (key === footKey && !isCollapsed) {
			view.push({ type: 'add', key: `add:${key}`, groupKey: key, status, category });
		}
	}
	if (keys.length === 0 || !keys.includes(footKey) || collapsed.has(footKey)) {
		view.push({ type: 'add', key: 'add:', groupKey: null, status: 'needed', category: null });
	}
	return view;
}

function orderGroupKeys(keys: string[], group: TGroupBy, project: TCore.Project): string[] {
	switch (group) {
		case 'status':
			return STATUS_ORDER.filter((status) => keys.includes(status));
		case 'canvas': {
			const order = project.canvases.map((canvas) => canvas.id);
			return [...order.filter((id) => keys.includes(id)), ...(keys.includes('') ? [''] : [])];
		}
		case 'category':
		case 'none':
			// No category goes last, as the least informative
			return [...keys].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : compareText(categoryLabel(a), categoryLabel(b))));
	}
}

function groupLabel(key: string, group: TGroupBy, project: TCore.Project): string {
	switch (group) {
		case 'status':
			return STATUS_LABEL[key as TCore.PurchaseStatus];
		case 'canvas':
			return key === '' ? NOT_ON_A_CANVAS : (project.canvases.find((canvas) => canvas.id === key)?.name ?? key);
		case 'category':
		case 'none':
			return key === '' ? NO_CATEGORY : categoryLabel(key);
	}
}

/** Currencies add up separately and an unpriced line is counted, never treated as zero */
export function subtotalsOf(rows: TPartRow[]): { subtotals: TMoney[]; unpriced: number } {
	const cents = new Map<string, number>();
	let unpriced = 0;
	for (const row of rows) {
		if (row.total == null) {
			unpriced += 1;
		} else {
			cents.set(row.total.currency, (cents.get(row.total.currency) ?? 0) + Math.round(row.total.amount * 100));
		}
	}
	return {
		subtotals: [...cents.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount: amount / 100 })),
		unpriced
	};
}

/** The parts of what the sidebar shows: what still wants placing, what is placed, and what never will be */
export interface TSidebarSections {
	notPlaced: TPartRow[];
	placed: TPartRow[];
	listOnly: TPartRow[];
}

export function sidebarSections(rows: TPartRow[]): TSidebarSections {
	const sorted = [...rows].sort((a, b) => compareText(a.name, b.name));
	return {
		notPlaced: sorted.filter((row) => row.placedKind === 'not-placed'),
		placed: sorted.filter((row) => row.placedKind === 'on-canvas' || row.placedKind === 'partly' || row.placedKind === 'material'),
		listOnly: sorted.filter((row) => row.placedKind === 'list-only')
	};
}

/** Picks a key that's free, from a part's name: `Brass tee` becomes `brass-tee`, then `brass-tee-2` */
export function freeKey(taken: Record<string, unknown>, name: string): string {
	const slug =
		name
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'part';
	if (taken[slug] == null) {
		return slug;
	}
	for (let index = 2; ; index += 1) {
		const candidate = `${slug}-${String(index)}`;
		if (taken[candidate] == null) {
			return candidate;
		}
	}
}

/** A part someone typed the name of. Everything else stays unknown until someone knows it. */
export function typedPartDefinition(id: string, name: string, category: string | null): TCore.PartDefinition {
	return { id, name, brand: null, model: null, category, links: [], unit: 'piece', body: null, art: null, image: null, referenceImage: null, ports: [], behaviours: [], material: null, price: null, priceHistory: [], sources: {} };
}

/** The most used currency in a project, for a price typed without one */
export function usualCurrency(rows: TPartRow[]): string {
	const counts = new Map<string, number>();
	for (const row of rows) {
		const currency = row.unitPrice?.currency ?? row.pricePaid?.currency;
		if (currency != null) {
			counts.set(currency, (counts.get(currency) ?? 0) + 1);
		}
	}
	let best = 'EUR';
	let bestCount = 0;
	for (const [currency, count] of counts) {
		if (count > bestCount) {
			best = currency;
			bestCount = count;
		}
	}
	return best;
}
