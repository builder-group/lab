import type { CatalogPort, Money } from '@/modules/catalog';
import { findPort } from '@/modules/diagram/routing';
import type { DiagramDoc, DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { formatWireSize, isMirroredLength, lengthInMetres, traceCircuits } from '@/modules/engine';
import { connectorLabel, studLabel, terminationOf } from '@/modules/exports/schedules';
import { cableKey, componentKey, fuseKey, heatshrinkKeys, priceBookOverride, suppliedCableKey, terminationKeys } from '@/modules/pricebook';
import { brandKey, categoryOf } from '@/modules/pricebook/rules';
import pricing from './pricing.json';

import type { Currency } from './money';

export { CURRENCIES, CURRENCY_SYMBOLS, formatMoney, rememberCurrency, storedCurrency, type Currency } from './money';

const ANNOTATION_TYPES = new Set(['rect', 'circle', 'triangle', 'line', 'text', 'image', 'area']);
const EXCLUDED_PARTS = new Set(pricing.excludedComponents);
const UNTERMINATED = new Set(pricing.unterminated);
const SUPPLIED_CABLES = new Set(pricing.suppliedCables);
const DEFAULT_RUN_METRES = 1;
const FUSES = { category: 'fuses-breakers' };
const CABLE = { category: 'cable' };
const CONSUMABLES = { category: 'consumables' };
const NO_COST: Money = { gbp: 0, usd: 0, eur: 0 };

const add = (a: Money, b: Money, times = 1): Money => ({
	gbp: a.gbp + b.gbp * times,
	usd: a.usd + b.usd * times,
	eur: a.eur + b.eur * times
});

export interface PartLine {
	label: string;
	count: number;
	cost: Money;
}

export interface CableLine {
	size: string;
	cable: string;
	solar: boolean;
	wireCount: number;
	metres: number;
	/** How many of those metres are a guess, because the run has no length set. */
	estimatedRuns: number;
	cost: Money;
}

export interface ConsumableLine {
	kind: 'connector' | 'heatshrink';
	label: string;
	connectorType?: string;
	wireSize: string;
	studSize?: string;
	/** The size, and the stud for a terminal that has one. */
	description: string;
	quantity: number;
	cost: Money;
}

export interface CostEstimate {
	total: Money;
	partsTotal: Money;
	wiringTotal: Money;
	consumablesTotal: Money;
	parts: PartLine[];
	cables: CableLine[];
	consumables: ConsumableLine[];
	unpriced: string[];
	partCount: number;
	pricedCount: number;
}

const ratedAmps = (node: DiagramNode): number => {
	const value = node.modelProperties?.find((property) => property.id === 'rated-current')?.value;
	return Number.parseFloat(String(value ?? ''));
};

const partKeys = (node: DiagramNode): string[] => [
	...(node.modelId ? [componentKey(node.componentId, node.modelId)] : []),
	componentKey(node.componentId)
];

/** A part's own price, plus the fuses that go in it. Prices in the book replace the list's. */
function partCost(node: DiagramNode): Money | null {
	const price = priceBookOverride(partKeys(node), node.price ?? null, { category: node.type === 'custom' ? 'custom' : categoryOf(node.category), brandKey: brandKey(node) });
	if (!price) return null;
	const fusePriceFor = (rating: string): Money | null =>
		priceBookOverride([fuseKey(node.componentId, rating)], node.fusePrice ?? null, FUSES);
	const boardFuses = (node.data['fuses'] as { amp?: string }[] | undefined) ?? [];
	if (boardFuses.length > 0) {
		return boardFuses
			.filter((fuse) => Number.parseFloat(fuse.amp ?? '') > 0)
			.reduce((total, fuse) => add(total, fusePriceFor(fuse.amp ?? '') ?? NO_COST), price);
	}
	const rated = ratedAmps(node);
	return rated > 0 ? add(price, fusePriceFor(String(rated)) ?? NO_COST) : price;
}

function estimateParts(doc: DiagramDoc) {
	const lines = new Map<string, PartLine>();
	const unpriced: string[] = [];
	let partCount = 0;
	let pricedCount = 0;
	const record = (label: string, cost: Money | null): void => {
		partCount += 1;
		const clean = label.replace(/\s*\(.*?\)\s*$/, '');
		if (!cost || (cost.gbp <= 0 && cost.usd <= 0 && cost.eur <= 0)) {
			if (!unpriced.includes(clean)) unpriced.push(clean);
			return;
		}
		pricedCount += 1;
		const line = lines.get(clean);
		if (line) {
			line.count += 1;
			line.cost = add(line.cost, cost);
		} else {
			lines.set(clean, { label: clean, count: 1, cost });
		}
	};
	for (const node of doc.nodes) {
		if (ANNOTATION_TYPES.has(node.type) || EXCLUDED_PARTS.has(node.componentId)) continue;
		record(node.label, partCost(node));
		for (const device of (node.data['consumerUnitDevices'] as { type?: string; poles?: string }[] | undefined) ?? []) {
			const key = device.type === 'mcb' && device.poles === 'Double' ? 'mcb-double' : device.type;
			const known = pricing.devices[key as keyof typeof pricing.devices];
			if (known) record(known.label, priceBookOverride([componentKey(String(key))], known.price, FUSES));
		}
	}
	const parts = [...lines.values()].sort((a, b) => b.cost.gbp - a.cost.gbp);
	return { parts, unpriced, partCount, pricedCount };
}

// How cable schedules name a conductor. PV runs are the same cable as DC, flagged as solar.
const CABLE_NAMES: Record<string, string> = {
	'PV+': 'DC+',
	'PV-': 'DC-',
	PE: 'EARTH',
	GND: 'EARTH',
	L1: 'L'
};

function pricePerMetre(areaMm2: number): Money {
	const sizes = Object.keys(pricing.cablePerMetre);
	const nearest = sizes.reduce((best, size) =>
		Math.abs(Number.parseFloat(size) - areaMm2) < Math.abs(Number.parseFloat(best) - areaMm2) ? size : best
	);
	return pricing.cablePerMetre[nearest as keyof typeof pricing.cablePerMetre];
}

const sizeLabel = (wire: DiagramWire): string | null =>
	wire.wireSize ? formatWireSize(wire.wireSize, wire.wireSizeUnit ?? 'mm2') : null;

function wireEnds(doc: DiagramDoc, wire: DiagramWire): [CatalogPort | undefined, CatalogPort | undefined] {
	return [
		findPort(doc, wire.sourceNodeId, wire.sourcePortId)?.port,
		findPort(doc, wire.targetNodeId, wire.targetPortId)?.port
	];
}

/** How many conductors a wire stands for. Older diagrams kept this as a count on one wire. */
export const parallelMultiplier = (wire: DiagramWire): number =>
	typeof wire.parallelCount === 'number' && wire.parallelCount > 1 ? Math.floor(wire.parallelCount) : 1;

const ownMetres = (wire: DiagramWire): number | undefined =>
	!wire.wireLength || isMirroredLength(wire) ? undefined : (lengthInMetres(wire.wireLength, wire.wireLengthUnit) ?? undefined);

/** A run's length goes first to cables measured on their own. What's left is shared among the rest. */
export function runLengthShares(doc: DiagramDoc): Map<string, number> {
	const shares = new Map<string, number>();
	let runs: ReturnType<typeof traceCircuits>;
	try {
		runs = traceCircuits(doc);
	} catch {
		return shares;
	}
	for (const run of runs) {
		const wires = run.wireIds.flatMap((id) => doc.wires.filter((wire) => wire.id === id));
		const measured = wires.find((wire) => typeof wire.circuitRunLength === 'number' && wire.circuitRunLength > 0);
		if (!measured) continue;
		const total = lengthInMetres(measured.circuitRunLength, measured.circuitRunLengthUnit) ?? 0;
		const open = wires.filter((wire) => ownMetres(wire) === undefined);
		if (open.length === 0) continue;
		const known = wires.reduce((sum, wire) => sum + (ownMetres(wire) ?? 0), 0);
		const share = Math.max(0, total - known) / open.length;
		for (const wire of open) shares.set(wire.id, share);
	}
	return shares;
}

/** The metres of cable one conductor of a wire takes, or null if nothing says. */
export function cableMetres(wire: DiagramWire, shares: Map<string, number>): number | null {
	return ownMetres(wire) ?? shares.get(wire.id) ?? (wire.wireLength ? lengthInMetres(wire.wireLength, wire.wireLengthUnit) : null);
}

function estimateCables(doc: DiagramDoc): CableLine[] {
	const lines = new Map<string, CableLine>();
	const shares = doc.wires.some((wire) => wire.circuitRunLength !== undefined) ? runLengthShares(doc) : new Map<string, number>();
	// Sizes sort by cross-section, since a "4/0 AWG" label says nothing numeric about its area.
	const areas = new Map<string, number>();
	for (const wire of doc.wires) {
		if (wire.connectionType === 'direct') continue;
		const [source, target] = wireEnds(doc, wire);
		const portType = source?.type && source.type !== 'OPEN' ? source.type : (target?.type ?? 'OPEN');
		const cable = CABLE_NAMES[portType] ?? portType;
		const solar = portType === 'PV+' || portType === 'PV-' || target?.type === 'PV+' || target?.type === 'PV-';
		const size = sizeLabel(wire) ?? (SUPPLIED_CABLES.has(cable) ? 'Supplied' : null);
		if (!size) continue;
		const key = `${size}|${cable}|${solar}`;
		areas.set(key, wire.wireSize ?? 0);
		const known = cableMetres(wire, shares);
		const conductors = parallelMultiplier(wire);
		const metres = (known ?? DEFAULT_RUN_METRES) * conductors;
		const cost =
			size === 'Supplied' || !wire.wireSize
				? (priceBookOverride([suppliedCableKey(cable)], NO_COST, CABLE) ?? NO_COST)
				: add(NO_COST, priceBookOverride([cableKey(size)], pricePerMetre(wire.wireSize), CABLE) ?? NO_COST, metres);
		const line = lines.get(key);
		if (line) {
			line.wireCount += conductors;
			line.metres += metres;
			line.estimatedRuns += known === null ? conductors : 0;
			line.cost = add(line.cost, cost);
		} else {
			lines.set(key, {
				size,
				cable,
				solar,
				wireCount: conductors,
				metres,
				estimatedRuns: known === null ? conductors : 0,
				cost
			});
		}
	}
	return [...lines.entries()].sort(([a], [b]) => (areas.get(b) ?? 0) - (areas.get(a) ?? 0)).map(([, line]) => line);
}

const STUDDED_CONNECTORS = new Set(['lug', 'ring', 'fork']);

function estimateConsumables(doc: DiagramDoc): ConsumableLine[] {
	return estimateConsumableLines(doc);
}

export function estimateConsumableLines(doc: DiagramDoc, imperial = false): ConsumableLine[] {
	const connectors = new Map<string, ConsumableLine>();
	const heatshrink = new Map<string, ConsumableLine>();
	const count = (lines: Map<string, ConsumableLine>, key: string, line: Omit<ConsumableLine, 'quantity' | 'cost'>, unit: Money, quantity: number): void => {
		const existing = lines.get(key);
		if (existing) {
			existing.quantity += quantity;
			existing.cost = add(existing.cost, unit, quantity);
		} else {
			lines.set(key, { ...line, quantity, cost: add(NO_COST, unit, quantity) });
		}
	};
	for (const wire of doc.wires) {
		if (wire.connectionType === 'direct') continue;
		const wireSize = sizeLabel(wire) ?? 'Unknown';
		const conductors = parallelMultiplier(wire);
		for (const end of [findPort(doc, wire.sourceNodeId, wire.sourcePortId), findPort(doc, wire.targetNodeId, wire.targetPortId)]) {
			if (!end) continue;
			const termination = terminationOf(end.node, end.port);
			const { connectorType } = termination;
			if (connectorType === 'none' || UNTERMINATED.has(connectorType)) continue;
			const studSize = STUDDED_CONNECTORS.has(connectorType) && termination.studSize ? studLabel(termination.studSize, imperial) : '';
			const connector = priceBookOverride(terminationKeys(connectorType, wireSize, studSize), pricing.connector, CONSUMABLES) ?? pricing.connector;
			count(
				connectors,
				`${connectorType}|${wireSize}|${studSize}`,
				{ kind: 'connector', label: `${connectorLabel(connectorType)} terminals`, connectorType, wireSize, ...(studSize ? { studSize } : {}), description: studSize ? `${wireSize} • ${studSize}` : wireSize },
				connector,
				conductors
			);
			if (termination.heatshrink === 'yes') {
				const shrink = priceBookOverride(heatshrinkKeys(wireSize), pricing.heatshrink, CONSUMABLES) ?? pricing.heatshrink;
				count(heatshrink, wireSize, { kind: 'heatshrink', label: 'Heat shrink', wireSize, description: wireSize }, shrink, conductors);
			}
		}
	}
	const byConnectorThenSize = (a: ConsumableLine, b: ConsumableLine): number =>
		(a.connectorType ?? '').localeCompare(b.connectorType ?? '') || a.wireSize.localeCompare(b.wireSize);
	return [...connectors.values(), ...heatshrink.values()].sort((a, b) => (a.kind === b.kind ? byConnectorThenSize(a, b) : a.kind === 'connector' ? -1 : 1));
}

/** A rough cost for planning, from a built-in price list. Real prices vary by supplier. */
export function estimateCost(doc: DiagramDoc): CostEstimate {
	const { parts, unpriced, partCount, pricedCount } = estimateParts(doc);
	const cables = estimateCables(doc);
	const consumables = estimateConsumables(doc);
	const partsTotal = parts.reduce((sum, line) => add(sum, line.cost), NO_COST);
	const wiringTotal = cables.reduce((sum, line) => add(sum, line.cost), NO_COST);
	const consumablesTotal = consumables.reduce((sum, line) => add(sum, line.cost), NO_COST);
	return {
		total: add(add(partsTotal, wiringTotal), consumablesTotal),
		partsTotal,
		wiringTotal,
		consumablesTotal,
		parts,
		cables,
		consumables,
		unpriced,
		partCount,
		pricedCount
	};
}

const csvCell = (value: string | number): string => {
	const text = String(value);
	return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const METRES_PER_FOOT = 0.3048;

/** A length of cable in the units someone works in. */
export function cableLength(metres: number, imperial: boolean): string {
	return imperial ? `${Number((metres / METRES_PER_FOOT).toFixed(1))} ft` : `${Number(metres.toFixed(1))} m`;
}

/** The parts list as a spreadsheet file, for sending to a supplier or a customer. */
export function costEstimateToCsv(estimate: CostEstimate, currency: Currency, imperial = false): string {
	const amount = (value: Money): string => value[currency].toFixed(2);
	const unit = currency.toUpperCase();
	const rows: (string | number)[][] = [['Section', 'Item', 'Detail', 'Quantity', `Estimate (${unit})`]];
	for (const line of estimate.parts) rows.push(['Part', line.label, '', line.count, amount(line.cost)]);
	for (const name of estimate.unpriced) rows.push(['Part', name, 'No price available', '', '']);
	for (const line of estimate.cables) {
		rows.push(['Cable', `${line.size} ${line.cable}`, line.solar ? 'Solar' : '', cableLength(line.metres, imperial), amount(line.cost)]);
	}
	for (const line of estimate.consumables) {
		rows.push([line.kind === 'connector' ? 'Terminal' : 'Heat shrink', line.label, line.description, line.quantity, amount(line.cost)]);
	}
	rows.push(['Total', '', '', '', amount(estimate.total)]);
	return `${rows.map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}
