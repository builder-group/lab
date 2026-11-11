import type { CatalogPort, Money, ModelProperty, PaletteEntry } from '@/modules/catalog';
import pricing from '@/modules/costs/pricing.json';
import type { DiagramDoc, DiagramNode, MaterialPriceLock } from '@/modules/diagram/types';
import { cableMetres, parallelMultiplier, runLengthShares } from '@/modules/costs/estimate';
import { formatWireSize, getEngine, sessionFor, toEngineNode } from '@/modules/engine';
import { isAnnotation } from './annotations';
import { terminationKeys } from '@/modules/pricebook/book';
import { brandKey, categoryOf, markupFor, type PricingRules } from '@/modules/pricebook/rules';
import { priceLine } from '@/modules/schedules/pricing';
import data from './schedule-data.json';
import { capabilitiesOf, connectorLabel, studLabel, terminationOf, wireConductor } from './schedules';

// The bill of materials.

type Currency = keyof Money;

export interface PriceEntry {
	cost?: number;
	price?: number;
	supplier?: string;
	sku?: string;
	/** Absent means it's in the schedule's currency. */
	currency?: string;
	unit?: string;
}

export interface MaterialOptions {
	palette: PaletteEntry[];
	currency?: Currency;
	/** Your own prices and suppliers, by their keys. */
	priceFor?: (keys: string[]) => PriceEntry | null;
	/** Markups and tax from the price book's rules. */
	rules?: PricingRules | null;
	imperial?: boolean;
}

export interface MaterialRow {
	key: string;
	category: string;
	categoryLabel: string;
	description: string;
	brand: string;
	spec: string;
	quantity: number;
	unit: string;
	supplier: string;
	sku: string;
	unitCostMinor: number | null;
	unitSellMinor: number | null;
	lineCostMinor: number | null;
	lineSellMinor: number | null;
	marginPct: number | null;
	source: string;
	sourceKey: 'book' | 'markup' | 'estimate' | 'typed' | null;
	notes: string;
	excluded: boolean;
	meta: MaterialMeta;
}

/** Why a line says what it says, for the schedules drawer. */
export interface MaterialMeta {
	derived: { description: string; quantity: number; supplier: string; sku: string; unitCostMinor: number | null; unitSellMinor: number | null };
	live: { bookCostMinor: number | null; bookSellMinor: number | null; estimateSellMinor: number | null; markupPct: number | null; markupFrom: string | null };
	overridden: { description: boolean; quantity: boolean; supplier: boolean; sku: boolean; cost: boolean; sell: boolean; notes: boolean };
	costSource: 'typed' | 'book' | null;
	sellSource: 'typed' | 'book' | 'markup' | 'estimate' | null;
	markupPct: number | null;
	markupFrom: string | null;
	lock: MaterialPriceLock | null;
	lockChanged: boolean;
	staleCurrency: string | null;
	priceKey: string;
	bookEntry: PriceEntry | null;
	sourceNodeIds: string[];
	sourceWireIds: string[];
	kind: LineKind;
	/** The parts on the drawing this line counts, leaving out the boards a device line is fitted in. */
	drawingNodeIds: string[];
	instanceLabels: string[];
	/** No cable on the line has a length, so one metre each is assumed. */
	lengthUnknown: boolean;
}

export interface MaterialTotals {
	costMinor: number;
	sellMinor: number;
	marginMinor: number | null;
	marginPct: number | null;
	taxPct: number | null;
	taxMinor: number | null;
	sellIncTaxMinor: number | null;
	included: number;
	excluded: number;
	costed: number;
	estimated: number;
	unpriced: number;
}

export type LineKind = 'component' | 'fuse' | 'cable' | 'termination' | 'heatshrink';

export interface Line {
	key: string;
	kind: LineKind;
	category: string;
	description: string;
	brand: string;
	/** The brand's id, which is what a markup rule is set against. Blank when a line mixes brands. */
	brandKey?: string;
	spec: string;
	quantity: number;
	unit: string;
	priceKeys: string[];
	estimate: number | null;
	sku: string;
	sourceNodeIds: string[];
	sourceWireIds: string[];
	drawingNodeIds?: string[];
	instanceLabels?: string[];
	lengthUnknown?: boolean;
}

type FuseEntry = { description: string; billId: string; estimateId?: string; brand?: string; legacyKeyLabel?: string; partNumber?: string };

const CATEGORY_LABELS = new Map(data.materialCategories.map((category) => [category.id, category.label]));
const CATEGORY_ORDER = new Map(data.materialCategories.map((category, index) => [category.id, index]));
const BRAND_LABELS = data.brandLabels as Record<string, string>;
const CABLE_NAMES = data.cableNames as Record<string, string>;
const EMBEDDED = data.embeddedFuses as Record<string, { holderId: string; fuseId: string; fuseLabel: string; fusePriceId: string }>;
const FUSE_CATALOGUE = data.fuseCatalogue as unknown as Record<string, FuseEntry>;
const LIBRARY_TITLES = data.libraryTitles as Record<string, string>;
const FAMILY_TYPES = data.familyTypes as Record<string, string[]>;
const COMPONENT_FAMILY_TYPES = data.componentFamilyTypes as Record<string, Record<string, string[]>>;
const SINGLE_FUSES = data.singleFuses as Record<string, string>;
const BOARDS = data.boards as unknown as Record<string, { soldFilled?: boolean; twoPole: string; branch: string; modelStyles?: Record<string, { twoPole: string; branch: string }>; fitted?: Record<string, { mains?: number; branches?: number; branchA?: number }> }>;
const FITTED_FUSES = data.fittedFuses as unknown as Record<string, Record<string, { count: number; amp: number }>>;
const MODEL_FITTED = data.modelFitted as unknown as Record<string, Record<string, { fittedSlotA?: number }>>;
const NO_SLOT_BILL = new Set(data.noSlotBill);
const ELECTRONIC_TRIP = new Set(data.electronicTrip);
const ELECTRONIC_POSITIONS = data.electronicTripPositions as Record<string, number[]>;
const FUSE_PRICES = data.fusePrices as unknown as Record<string, Money>;
const PROPERTY_RANK = data.propertyRank as Record<string, number>;
const PROPERTY_GROUPS = data.propertyGroups as Record<string, string[]>;
const EXCLUDED_PARTS = new Set(pricing.excludedComponents);
const CUSTOM_PARTS = new Set(['custom-component', 'custom-dc', 'custom-ac']);
const DATA_LEADS = new Set(pricing.suppliedCables);
const UNTERMINATED = new Set(['RJ12', 'RJ45', 'USB', 'VE.Direct', 'HDMI']);
const MODEL_LOOKS_LIKE_A_RATING = /^[\d.,/x×-]+\s*[A-Za-z²]{0,4}$/;

const isCustom = (node: DiagramNode): boolean => node.type === 'custom' || CUSTOM_PARTS.has(node.componentId || node.type);
const METRES_PER_FOOT = 0.3048;
const brandLabel = (brand: string): string => (brand ? (BRAND_LABELS[brand] ?? brand) : '');

/** Every brand with a proper name, for the Brand cell's list. */
export const brandNames = (): string[] => Object.values(BRAND_LABELS).sort((a, b) => a.localeCompare(b));
/** The brand id for a name someone typed, when it is one we know. */
export const brandIdOf = (name: string): string | null => Object.entries(BRAND_LABELS).find(([, label]) => label.toLowerCase() === name.trim().toLowerCase())?.[0] ?? null;

const PROPERTY_ALIAS = /-\d+-[a-z0-9]+$/;

function propertyRank(id: string, archetype: string | undefined): number {
	const base = id.replace(PROPERTY_ALIAS, '');
	const grouped = archetype ? PROPERTY_GROUPS[archetype]?.indexOf(base) : undefined;
	if (grouped !== undefined && grouped !== -1) return data.propertyRankBase + grouped;
	return PROPERTY_RANK[base] ?? data.propertyRankFallback;
}

function specOf(node: DiagramNode, archetype: string | undefined): string {
	const shown = (node.modelProperties ?? []).filter((property: ModelProperty) => property.visible && property.value);
	const sorted = [...shown].sort((a, b) => {
		const rankA = propertyRank(a.id, archetype);
		const rankB = propertyRank(b.id, archetype);
		if (rankA !== rankB) return rankA - rankB;
		const baseA = a.id.replace(PROPERTY_ALIAS, '');
		const baseB = b.id.replace(PROPERTY_ALIAS, '');
		if (baseA !== baseB) return baseA < baseB ? -1 : 1;
		return (a.name ?? '').localeCompare(b.name ?? '');
	});
	return sorted.map((property) => `${property.name}: ${property.value}`).join('; ');
}

const wordsOf = (text: string): Set<string> =>
	new Set(
		text
			.toLowerCase()
			.split(/[^a-z0-9]+/)
			.filter((word) => word.length >= 3 && !/^\d+$/.test(word))
	);

function describePart(modelName: string | undefined, label: string, partLabel: string | undefined, libraryTitle: string): string {
	if (!modelName) return label;
	const name = modelName.trim();
	const prefix = partLabel?.trim() || libraryTitle;
	if (!prefix) return name;
	if (MODEL_LOOKS_LIKE_A_RATING.test(name)) return `${prefix} · ${name}`;
	const known = wordsOf(`${prefix} ${libraryTitle}`);
	return [...wordsOf(name)].some((word) => known.has(word)) ? name : `${prefix} · ${name}`;
}

const normaliseAmps = (value: string): string => {
	const match = /^\s*(\d+(?:\.\d+)?)\s*a?\s*$/i.exec(value);
	return match ? `${Number(match[1])}A` : value.trim();
};

interface EngineNodeFacts {
	isProtectionDevice?: boolean;
	isFuseHolderBlock?: boolean;
	isDistributorComponent?: boolean;
	fuseRating?: number | null;
}

const factsOf = (node: DiagramNode): EngineNodeFacts => {
	const { id, type, data: nodeData } = toEngineNode(node);
	return JSON.parse(getEngine().describe_node(JSON.stringify({ id, type, data: nodeData }))) as EngineNodeFacts;
};

const singleFuseOf = (id: string): FuseEntry | null => {
	const fuse = SINGLE_FUSES[id];
	return fuse ? (FUSE_CATALOGUE[fuse] ?? null) : null;
};

/** The fuse a holder or distributor needs buying, when the holder is its own line. */
function holdsFuses(node: DiagramNode): boolean {
	const id = node.componentId || node.type;
	const facts = factsOf(node);
	return (
		!!EMBEDDED[id] ||
		!!singleFuseOf(id) ||
		(!!facts.isDistributorComponent && !NO_SLOT_BILL.has(id) && !ELECTRONIC_TRIP.has(id)) ||
		(!!(node.data['consumerUnitDevices'] as unknown[] | undefined)?.length && !!BOARDS[id])
	);
}

/** A rating when the part is itself the fuse or breaker: "16A" on a PV MCB. */
function ownFuseRating(node: DiagramNode, hasLibrary: boolean): string | null {
	if (isCustom(node) || hasLibrary) return null;
	const capabilities = capabilitiesOf(node);
	const facts = factsOf(node);
	if (!facts.isProtectionDevice || capabilities.isFuseBox || facts.isFuseHolderBlock || capabilities.isFusedBusbar || holdsFuses(node) || capabilities.isACDistributionPanel) return null;
	return facts.fuseRating && facts.fuseRating > 0 ? `${facts.fuseRating}A` : null;
}

interface PurchasedFuse {
	componentId: string;
	priceId: string;
	amp: string;
	description: string;
	brand: string;
	partNumber: string;
	/** A slot's own label, which the supplies list keeps apart. */
	slotLabel?: string;
}

const fromEntry = (entry: FuseEntry, amp: string, slotLabel?: string): PurchasedFuse => ({
	componentId: entry.billId,
	priceId: entry.estimateId ?? entry.billId,
	amp,
	description: entry.description,
	brand: entry.brand ?? '',
	partNumber: '',
	...(slotLabel ? { slotLabel } : {})
});

function fusesInNode(doc: DiagramDoc, node: DiagramNode): PurchasedFuse[] {
	const id = node.componentId || node.type;
	const facts = factsOf(node);
	const rating = facts.fuseRating;
	const embedded = EMBEDDED[id];
	if (embedded) {
		if (!rating || rating <= 0) return [];
		const entry = Object.values(FUSE_CATALOGUE).find((candidate) => candidate.billId === embedded.fuseId);
		return [
			{
				componentId: embedded.fuseId,
				priceId: embedded.fusePriceId,
				amp: `${rating}A`,
				description: entry?.description ?? embedded.fuseLabel,
				brand: '',
				partNumber: ''
			}
		];
	}
	const single = singleFuseOf(id);
	if (single) return rating && rating > 0 ? [fromEntry(single, `${rating}A`)] : [];

	const fromBoard: PurchasedFuse[] = [];
	const board = BOARDS[id];
	const devices = (node.data['consumerUnitDevices'] as { type?: string; poles?: string; ratedCurrent?: string }[] | undefined) ?? [];
	if (board && !board.soldFilled && devices.length > 0) {
		const style = (node.modelId && board.modelStyles?.[node.modelId]) || board;
		const fitted = node.modelId ? board.fitted?.[node.modelId] : undefined;
		let mains = fitted?.mains ?? 0;
		let branches = fitted?.branches ?? 0;
		for (const device of devices) {
			if (device.type !== 'mcb' && device.type !== 'isolator') continue;
			const amps = Number.parseFloat(device.ratedCurrent ?? '');
			if (!Number.isFinite(amps) || amps <= 0) continue;
			if (device.type === 'isolator' || device.poles === 'Double') {
				if (mains > 0) mains -= 1;
				else fromBoard.push(fromEntry(FUSE_CATALOGUE[style.twoPole] as FuseEntry, `${amps}A`));
				continue;
			}
			if (branches > 0 && amps === fitted?.branchA) branches -= 1;
			else fromBoard.push(fromEntry(FUSE_CATALOGUE[style.branch] as FuseEntry, `${amps}A`));
		}
	}
	if (!facts.isDistributorComponent || NO_SLOT_BILL.has(id) || ELECTRONIC_TRIP.has(id)) return fromBoard;

	const fuses = (node.data['fuses'] as { amp?: string; style?: string; position?: number; label?: string }[] | undefined) ?? [];
	if (fuses.length === 0) return fromBoard;
	const fittedAmp = node.modelId ? MODEL_FITTED[id]?.[node.modelId]?.fittedSlotA : undefined;
	const preFitted = node.modelId ? FITTED_FUSES[id]?.[node.modelId] : undefined;
	let preFittedLeft = preFitted?.count ?? 0;
	const bought: PurchasedFuse[] = [];
	const handle = doc.wires.length > 0 ? sessionFor(doc) : 0;
	fuses.forEach((fuse, index) => {
		const position = fuse.position ?? index + 1;
		if (ELECTRONIC_POSITIONS[id]?.includes(position)) return;
		const text = (fuse.amp ?? '').trim();
		const amps = Number.parseFloat(text);
		if (!Number.isFinite(amps) || amps <= 0 || (fittedAmp !== undefined && amps === fittedAmp)) return;
		if (preFittedLeft > 0 && amps === preFitted?.amp) {
			preFittedLeft -= 1;
			return;
		}
		const family = doc.wires.length > 0 ? (JSON.parse((getEngine() as unknown as { slot_fuse_family(a: number, b: string, c: string, d: number): string }).slot_fuse_family(handle, node.id, JSON.stringify(fuse.style ? [fuse.style] : []), position)) as string | null) : null;
		const options = family ? (COMPONENT_FAMILY_TYPES[id]?.[family] ?? FAMILY_TYPES[family] ?? []) : [];
		const type = options.find((option) => option === fuse.style) ?? options[0];
		const entry = type ? FUSE_CATALOGUE[type] : undefined;
		if (entry) bought.push(fromEntry(entry, text, fuse.label?.trim()));
	});
	return [...bought, ...fromBoard];
}

function partLines(doc: DiagramDoc, nodes: DiagramNode[], paletteById: Map<string, PaletteEntry>, money: (value: Money | null | undefined) => number | null): Line[] {
	const lines = new Map<string, Line>();
	for (const node of nodes) {
		if (isAnnotation(node)) continue;
		const id = node.componentId || node.type;
		if (EXCLUDED_PARTS.has(id)) continue;
		const custom = isCustom(node);
		const category = categoryOf(node.category);
		if (category === 'general' && !custom) continue;
		const entry = paletteById.get(id);
		const hasLibrary = node.hasModels || entry?.hasModels === true;
		if (ownFuseRating(node, hasLibrary)) continue;
		const archetype = (getEngine() as unknown as { effective_archetype(a: string, b?: string): string | undefined }).effective_archetype(id, typeof node.data['classifiedArchetype'] === 'string' ? (node.data['classifiedArchetype'] as string) : undefined);
		const spec = EMBEDDED[id] ? '' : specOf(node, archetype);
		const modelId = node.modelId ?? null;
		const holderId = EMBEDDED[id]?.holderId ?? id;
		const brand = brandKey(node);
		const key = custom ? `component:custom|${node.label}` : `component:${holderId}|${brand}|${modelId ? `model:${modelId}` : `spec:${spec}`}`;
		const isOnDrawing = doc.nodes.find((candidate) => candidate.id === node.id)?.componentId === node.componentId;
		const existing = lines.get(key);
		if (existing) {
			existing.quantity += 1;
			if (!existing.sourceNodeIds.includes(node.id)) existing.sourceNodeIds.push(node.id);
			if (isOnDrawing) existing.drawingNodeIds?.push(node.id);
			existing.instanceLabels?.push(node.label);
			continue;
		}
		const needsModel = !custom && !modelId && hasLibrary;
		lines.set(key, {
			key,
			kind: 'component',
			category: custom ? 'custom' : category,
			description: describePart(modelId ? node.subtitle : undefined, node.label, entry?.label, LIBRARY_TITLES[id] ?? ''),
			brand: brandLabel(brand),
			brandKey: brand,
			spec,
			quantity: 1,
			unit: 'each',
			priceKeys: custom ? [key, `custom:${node.label}`] : modelId ? [`component:${holderId}|${modelId}`, `component:${holderId}`] : [`component:${holderId}`],
			estimate: needsModel ? null : money(node.price),
			sku: '',
			sourceNodeIds: [node.id],
			sourceWireIds: [],
			drawingNodeIds: isOnDrawing ? [node.id] : [],
			instanceLabels: [node.label]
		});
	}
	return [...lines.values()];
}

function fuseLines(doc: DiagramDoc, nodes: DiagramNode[], paletteById: Map<string, PaletteEntry>, money: (value: Money | null | undefined) => number | null): Line[] {
	const lines = new Map<string, Line & { brandKeySeen?: string }>();
	const add = (key: string, make: () => Line, brand: string, nodeId: string): void => {
		const existing = lines.get(key);
		if (existing) {
			existing.quantity += 1;
			if (!existing.sourceNodeIds.includes(nodeId)) existing.sourceNodeIds.push(nodeId);
			if (existing.brandKeySeen !== brand) {
				existing.brandKeySeen = '';
				existing.brand = '';
				existing.brandKey = '';
			}
			return;
		}
		lines.set(key, { ...make(), brandKeySeen: brand });
	};
	for (const node of nodes) {
		if (isAnnotation(node)) continue;
		const id = node.componentId || node.type;
		if (EXCLUDED_PARTS.has(id)) continue;
		const entry = paletteById.get(id);
		const hasLibrary = node.hasModels || entry?.hasModels === true;
		const own = ownFuseRating(node, hasLibrary);
		if (own) {
			const key = `fuse:${id}|${normaliseAmps(own)}`;
			const catalogued = Object.values(FUSE_CATALOGUE).find((candidate) => candidate.billId === id);
			add(
				key,
				() => ({
					key,
					kind: 'fuse',
					category: 'fuses-breakers',
					description: catalogued?.description ?? entry?.label ?? node.label,
					brand: brandLabel(brandKey(node)),
					brandKey: brandKey(node),
					spec: own,
					quantity: 1,
					unit: 'each',
					priceKeys: [key],
					estimate: money(node.price),
					sku: '',
					sourceNodeIds: [node.id],
					sourceWireIds: []
				}),
				brandKey(node),
				node.id
			);
			continue;
		}
		for (const fuse of fusesInNode(doc, node)) {
			const spec = normaliseAmps(fuse.amp);
			const key = `fuse:${fuse.componentId}|${spec}`;
			add(
				key,
				() => ({
					key,
					kind: 'fuse',
					category: 'fuses-breakers',
					description: fuse.description || fuse.componentId,
					brand: brandLabel(fuse.brand),
					spec,
					quantity: 1,
					unit: 'each',
					priceKeys: [key],
					estimate: money(FUSE_PRICES[fuse.priceId]),
					sku: fuse.partNumber,
					sourceNodeIds: [node.id],
					sourceWireIds: []
				}),
				fuse.brand,
				node.id
			);
		}
	}
	return [...lines.values()];
}

export interface SupplyItem {
	key: string;
	label: string;
	brand: string;
	properties: string;
	quantity: number;
	category: string;
	unitPrice: Money | null;
}

/** The supplies list's parts: named as on the drawing and grouped by label too. */
export function supplyItems(doc: DiagramDoc, palette: PaletteEntry[]): SupplyItem[] {
	const paletteById = new Map(palette.map((entry) => [entry.id, entry]));
	const nodes = expandBoardDevices(doc.nodes, paletteById);
	const items = new Map<string, SupplyItem>();
	for (const node of nodes) {
		if (isAnnotation(node)) continue;
		const id = node.componentId || node.type;
		if (EXCLUDED_PARTS.has(id)) continue;
		const category = categoryOf(node.category);
		if (category === 'general') continue;
		const archetype = (getEngine() as unknown as { effective_archetype(a: string, b?: string): string | undefined }).effective_archetype(id, typeof node.data['classifiedArchetype'] === 'string' ? (node.data['classifiedArchetype'] as string) : undefined);
		const properties = specOf(node, archetype);
		const label = node.label || node.type;
		const custom = node.data['customBrand'];
		const brand = (typeof custom === 'string' && custom) || node.brand || '';
		const key = `${id}|${label}|${brand}|${properties}`;
		const existing = items.get(key);
		if (existing) existing.quantity += 1;
		else items.set(key, { key, label, brand: brand === 'generic' ? '' : brand, properties, quantity: 1, category, unitPrice: node.price ?? paletteById.get(id)?.price ?? null });
	}
	for (const node of nodes) {
		if (isAnnotation(node)) continue;
		const id = node.componentId || node.type;
		if (EXCLUDED_PARTS.has(id)) continue;
		for (const fuse of fusesInNode(doc, node)) {
			const label = fuse.slotLabel ? `${fuse.description} (${fuse.slotLabel})` : fuse.description;
			const key = `fuse|${fuse.description}|${label}|${fuse.amp}`;
			const existing = items.get(key);
			if (existing) existing.quantity += 1;
			else items.set(key, { key, label, brand: fuse.brand, properties: fuse.partNumber ? `${fuse.amp} (part ${fuse.partNumber})` : fuse.amp, quantity: 1, category: 'fuses-breakers', unitPrice: FUSE_PRICES[fuse.priceId] ?? null });
		}
	}
	return [...items.values()].filter((item) => CATEGORY_ORDER.has(item.category)).sort((a, b) => (CATEGORY_ORDER.get(a.category) as number) - (CATEGORY_ORDER.get(b.category) as number));
}

export interface SupplyCable {
	size: string;
	cable: string;
	solar: boolean;
	wireCount: number;
	totalLength: number;
	lengthUnit: string;
}

// Cable lines of one size sort by these, which is the order they read in.
const SUPPLY_SORT_COLOURS: Record<string, string> = {
	'DC+': 'hsl(0 75% 50%)',
	'DC-': 'hsl(0 0% 15%)',
	L: 'hsl(25 60% 40%)',
	L1: 'hsl(25 60% 40%)',
	L2: 'hsl(0 75% 45%)',
	L3: 'hsl(0 0% 58%)',
	N: 'hsl(210 80% 50%)',
	EARTH: 'hsl(142 60% 35%)',
	SIG: 'hsl(300 60% 50%)',
	OPEN: 'hsl(210 10% 55%)'
};
const CM_PER_UNIT: Record<string, number> = { m: 100, cm: 1, inch: 2.54, feet: 30.48 };

/** The supplies list's cable lines, in the unit it reads best. A run with no length counts as a metre. */
export function supplyCables(doc: DiagramDoc, imperial: boolean): SupplyCable[] {
	const groups = new Map<string, { size: string; cable: string; solar: boolean; wireCount: number; totalCm: number; color: string }>();
	const shares = runLengthShares(doc);
	for (const wire of doc.wires) {
		if (wire.connectionType === 'direct') continue;
		const unit = wire.wireSizeUnit || 'mm2';
		const size = wire.wireSize ? formatWireSize(wire.wireSize, unit) : null;
		const sourcePort = doc.nodes.find((node) => node.id === wire.sourceNodeId)?.ports.find((port) => port.id === wire.sourcePortId);
		const targetPort = doc.nodes.find((node) => node.id === wire.targetNodeId)?.ports.find((port) => port.id === wire.targetPortId);
		const conductor = sourcePort?.custom ? 'CUSTOM' : (wireConductor(doc, wire) ?? 'OPEN');
		const cable = conductor === 'PV+' ? 'DC+' : conductor === 'PV-' ? 'DC-' : conductor;
		const solar = conductor !== 'CUSTOM' && [sourcePort, targetPort].some((port: CatalogPort | undefined) => port?.type === 'PV+' || port?.type === 'PV-');
		const label = size ?? (DATA_LEADS.has(cable) ? 'Supplied' : null);
		if (!label) continue;
		const known = cableMetres(wire, shares);
		const cm = known !== null ? known * 100 : wire.wireLength ? wire.wireLength * (CM_PER_UNIT[wire.wireLengthUnit ?? 'cm'] ?? 1) : 100;
		const count = parallelMultiplier(wire);
		const custom = conductor === 'CUSTOM' ? `|${sourcePort?.custom?.id ?? sourcePort?.custom?.color ?? ''}` : '';
		const key = `${label}|${unit}|${cable}${solar ? '|solar' : ''}${custom}`;
		const group = groups.get(key);
		if (group) {
			group.totalCm += cm * count;
			group.wireCount += count;
		} else {
			groups.set(key, { size: label, cable, solar, wireCount: count, totalCm: cm * count, color: sourcePort?.custom?.color ?? SUPPLY_SORT_COLOURS[cable] ?? SUPPLY_SORT_COLOURS['OPEN'] ?? '' });
		}
	}
	return [...groups.values()]
		.map(({ size, cable, solar, wireCount, totalCm, color }) => {
			const length =
				totalCm <= 0
					? { totalLength: 0, lengthUnit: '-' }
					: imperial
						? totalCm >= 30.48
							? { totalLength: Math.round((totalCm / 30.48) * 10) / 10, lengthUnit: 'ft' }
							: { totalLength: Math.round((totalCm / 2.54) * 10) / 10, lengthUnit: 'in' }
						: totalCm >= 100
							? { totalLength: Math.round(totalCm) / 100, lengthUnit: 'm' }
							: { totalLength: Math.round(totalCm), lengthUnit: 'cm' };
			return { size, cable, solar, wireCount, color, ...length };
		})
		.sort((a, b) => {
			const areaA = Number.parseFloat(a.size);
			const areaB = Number.parseFloat(b.size);
			if (!Number.isNaN(areaA) && !Number.isNaN(areaB)) {
				if (areaA !== areaB) return areaB - areaA;
			} else {
				const bySize = a.size.localeCompare(b.size);
				if (bySize !== 0) return bySize;
			}
			return a.color.localeCompare(b.color);
		})
		.map(({ color: _color, ...line }) => line);
}

/** Metres a run counts for: its own length, or a metre when it hasn't got one yet. */
const DEFAULT_RUN_METRES = 1;

function cableLines(doc: DiagramDoc, imperial: boolean, money: (value: Money | null | undefined) => number | null): Line[] {
	type Group = { size: string; name: string; solar: boolean; metres: number; count: number; area: number | null; unit: string; wireIds: string[]; lengthUnknown: boolean };
	const groups = new Map<string, Group>();
	const shares = runLengthShares(doc);
	for (const wire of doc.wires) {
		if (wire.connectionType === 'direct') continue;
		const unit = wire.wireSizeUnit || 'mm2';
		const size = wire.wireSize ? formatWireSize(wire.wireSize, unit) : null;
		const sourcePort = doc.nodes.find((node) => node.id === wire.sourceNodeId)?.ports.find((port) => port.id === wire.sourcePortId);
		const targetPort = doc.nodes.find((node) => node.id === wire.targetNodeId)?.ports.find((port) => port.id === wire.targetPortId);
		const conductor = wireConductor(doc, wire) ?? 'OPEN';
		const name = conductor === 'PV+' ? 'DC+' : conductor === 'PV-' ? 'DC-' : conductor;
		const isSolar = [sourcePort, targetPort].some((port: CatalogPort | undefined) => port?.type === 'PV+' || port?.type === 'PV-');
		const label = size ?? (DATA_LEADS.has(name) ? 'Supplied' : null);
		if (!label) continue;
		const known = cableMetres(wire, shares);
		const metres = known ?? DEFAULT_RUN_METRES;
		const count = parallelMultiplier(wire);
		const key = `${label}|${unit}|${name}${isSolar ? '|solar' : ''}`;
		const group = groups.get(key);
		if (group) {
			group.metres += metres * count;
			group.count += count;
			group.wireIds.push(wire.id);
			group.lengthUnknown &&= known === null;
		} else {
			groups.set(key, { size: label, name, solar: isSolar, metres: metres * count, count, area: wire.wireSize ?? null, unit, wireIds: [wire.id], lengthUnknown: known === null });
		}
	}
	const merged = new Map<string, Line>();
	for (const group of groups.values()) {
		const spec = group.solar ? (group.name === 'DC-' ? 'Solar Negative' : 'Solar Positive') : (CABLE_NAMES[group.name] ?? group.name);
		const isSupplied = group.size === 'Supplied';
		const lengthUnit = imperial ? 'ft' : 'm';
		const unit = isSupplied ? 'each' : lengthUnit;
		const key = isSupplied ? `cable:Supplied|each|${spec}` : `cable:${group.size}|${lengthUnit}|${spec}`;
		const quantity = isSupplied ? group.count : Math.round((imperial ? group.metres / METRES_PER_FOOT : group.metres) * 100) / 100;
		const existing = merged.get(key);
		if (existing) {
			existing.quantity = Math.round((existing.quantity + quantity) * 100) / 100;
			existing.sourceWireIds.push(...group.wireIds);
			existing.lengthUnknown &&= group.lengthUnknown;
			continue;
		}
		const nearest = group.area === null ? null : Object.keys(pricing.cablePerMetre).reduce((best, size) => (Math.abs(Number.parseFloat(size) - (group.area as number)) < Math.abs(Number.parseFloat(best) - (group.area as number)) ? size : best), '2.5');
		const perMetre = isSupplied || !nearest ? null : money(pricing.cablePerMetre[nearest as keyof typeof pricing.cablePerMetre]);
		merged.set(key, {
			key,
			kind: 'cable',
			category: 'cable',
			description: isSupplied ? spec : `${group.size} cable`,
			brand: '',
			spec: isSupplied ? 'Pre-terminated lead' : spec,
			quantity,
			unit,
			priceKeys: isSupplied ? [`cable:supplied|${group.name}`] : [`cable:${group.size}`],
			estimate: perMetre === null ? null : imperial ? Math.round(perMetre * METRES_PER_FOOT) : perMetre,
			sku: '',
			sourceNodeIds: [],
			sourceWireIds: group.wireIds,
			lengthUnknown: !isSupplied && group.lengthUnknown
		});
	}
	return [...merged.values()];
}

function consumableLines(doc: DiagramDoc, imperial: boolean, money: (value: Money | null | undefined) => number | null): Line[] {
	const connectors = new Map<string, { connector: string; size: string; stud: string; quantity: number; wireIds: Set<string> }>();
	const shrink = new Map<string, { size: string; quantity: number; wireIds: Set<string> }>();
	for (const wire of doc.wires) {
		if (wire.connectionType === 'direct') continue;
		const unit = wire.wireSizeUnit || 'mm2';
		const size = wire.wireSize ? formatWireSize(wire.wireSize, unit) : 'Unknown';
		const parallel = (wire as { parallelCount?: number }).parallelCount;
		const count = typeof parallel === 'number' && parallel > 1 ? Math.floor(parallel) : 1;
		const ends: [string, string][] = [
			[wire.sourceNodeId, wire.sourcePortId],
			[wire.targetNodeId, wire.targetPortId]
		];
		for (const [nodeId, portId] of ends) {
			const node = doc.nodes.find((candidate) => candidate.id === nodeId);
			const port = node?.ports.find((candidate) => candidate.id === portId);
			if (!node || !port) continue;
			const termination = terminationOf(node, port);
			if (UNTERMINATED.has(termination.connectorType) || termination.connectorType === 'none') continue;
			const hasStud = ['lug', 'ring', 'fork'].includes(termination.connectorType) && !!termination.studSize;
			const stud = hasStud ? studLabel(termination.studSize as string, imperial) : '';
			const key = `${termination.connectorType}|${size}|${stud}`;
			const existing = connectors.get(key);
			if (existing) {
				existing.quantity += count;
				existing.wireIds.add(wire.id);
			} else connectors.set(key, { connector: termination.connectorType, size, stud, quantity: count, wireIds: new Set([wire.id]) });
			if (termination.heatshrink === 'yes') {
				const held = shrink.get(size);
				if (held) {
					held.quantity += count;
					held.wireIds.add(wire.id);
				} else shrink.set(size, { size, quantity: count, wireIds: new Set([wire.id]) });
			}
		}
	}
	const lines: Line[] = [];
	for (const [key, item] of connectors) {
		lines.push({
			key: `termination:${key}`,
			kind: 'termination',
			category: 'consumables',
			description: `${connectorLabel(item.connector)} terminal`,
			brand: '',
			spec: [item.stud, item.size].filter(Boolean).join(' · '),
			quantity: item.quantity,
			unit: 'each',
			priceKeys: terminationKeys(item.connector, item.size, item.stud),
			estimate: money(pricing.connector),
			sku: '',
			sourceNodeIds: [],
			sourceWireIds: [...item.wireIds]
		});
	}
	for (const [size, item] of shrink) {
		lines.push({
			key: `heatshrink:${size}`,
			kind: 'heatshrink',
			category: 'consumables',
			description: 'Heat shrink',
			brand: '',
			spec: size,
			quantity: item.quantity,
			unit: 'each',
			priceKeys: [`heatshrink:${size}`, 'heatshrink:'],
			estimate: money(pricing.heatshrink),
			sku: '',
			sourceNodeIds: [],
			sourceWireIds: [...item.wireIds]
		});
	}
	return lines;
}

const leadingNumber = /^\d+(?:\.\d+)?/;

function compareNatural(a: string, b: string): number {
	const first = leadingNumber.exec(a);
	const second = leadingNumber.exec(b);
	if (first && second) {
		const difference = Number.parseFloat(first[0]) - Number.parseFloat(second[0]);
		if (difference !== 0) return difference;
	}
	return a.localeCompare(b, undefined, { numeric: true });
}

// A consumer unit's devices count as parts of their own, with the catalogue's properties.
function expandBoardDevices(nodes: DiagramNode[], paletteById: Map<string, PaletteEntry>): DiagramNode[] {
	return nodes.flatMap((node) => {
		const devices = (node.data['consumerUnitDevices'] as { type?: string; poles?: string; ratedCurrent?: string; tripCurve?: string; residualCurrent?: string; rcdType?: string; spdType?: string; label?: string }[] | undefined) ?? [];
		if (devices.length === 0) return [node];
		const board = BOARDS[node.componentId];
		const isPanel = capabilitiesOf(node).isACDistributionPanel;
		if (!isPanel) return [node];
		const fitted = board ? (board.soldFilled ? [] : devices.filter((device) => device.type !== 'mcb' && device.type !== 'isolator')) : devices;
		return [
			node,
			...fitted.flatMap((device) => {
				const id = device.type === 'mcb' || !device.type ? (device.poles === 'Double' ? 'ac-mcb-double' : 'ac-mcb') : device.type === 'isolator' ? 'isolation-switch' : device.type;
				const entry = paletteById.get(id);
				if (!entry) return [];
				const values: Record<string, string | undefined> = {
					'rated-current': device.ratedCurrent,
					'max-rating': device.type === 'isolator' ? device.ratedCurrent : undefined,
					poles: device.type === 'isolator' ? device.poles : undefined,
					'trip-curve': device.tripCurve,
					'residual-current': device.residualCurrent,
					'rcd-type': device.rcdType ?? device.spdType
				};
				const part: DiagramNode = {
					id: node.id,
					componentId: id,
					type: entry.type,
					label: entry.label,
					brand: entry.brand,
					hasModels: entry.hasModels,
					shape: null,
					ports: [],
					data: { ...(entry.data ?? {}), ...(device.label ? { circuitLabel: device.label } : {}) },
					x: 0,
					y: 0,
					width: 0,
					height: 0,
					// "Type" is the RCD type, which is listed with the device and not in the spec.
					modelProperties: (entry.properties ?? []).map((property) => ({
						...property,
						visible: property.visible && property.id !== 'type',
						value: values[property.id.replace(PROPERTY_ALIAS, '')] ?? property.value
					}))
				};
				return [part];
			})
		];
	});
}

export function buildMaterials(doc: DiagramDoc, options: MaterialOptions): { rows: MaterialRow[]; totals: MaterialTotals } {
	const currency = options.currency ?? 'gbp';
	const money = (value: Money | null | undefined): number | null => {
		const amount = value?.[currency];
		return typeof amount === 'number' && amount > 0 ? Math.round(amount * 100) : null;
	};
	const paletteById = new Map(options.palette.map((entry) => [entry.id, entry]));
	const nodes = expandBoardDevices(doc.nodes, paletteById);
	const lines = [
		...partLines(doc, nodes, paletteById, money),
		...fuseLines(doc, nodes, paletteById, money),
		...cableLines(doc, options.imperial ?? false, money),
		...consumableLines(doc, options.imperial ?? false, money)
	];
	const rows = lines
		.map((line): MaterialRow => {
			const priced = priceLine(line, options.priceFor?.(line.priceKeys) ?? null, doc.materialsOverrides?.[line.key] ?? null, currency, markupFor(line.category, line.brandKey ?? '', options.rules));
			return {
				key: line.key,
				category: line.category,
				categoryLabel: CATEGORY_LABELS.get(line.category) ?? line.category,
				brand: line.brand,
				spec: line.spec,
				unit: line.unit,
				...priced
			};
		})
		.sort((a, b) => {
			const orderA = CATEGORY_ORDER.get(a.category) ?? 999;
			const orderB = CATEGORY_ORDER.get(b.category) ?? 999;
			if (orderA !== orderB) return orderA - orderB;
			return compareNatural(a.description, b.description) || compareNatural(a.spec, b.spec);
		});
	return { rows, totals: totalsOf(rows, options.rules?.taxPct ?? null) };
}

export function totalsOf(rows: MaterialRow[], taxRate: number | null = null): MaterialTotals {
	let costMinor = 0;
	let sellMinor = 0;
	let pairedCost = 0;
	let pairedSell = 0;
	let included = 0;
	let excluded = 0;
	let costed = 0;
	let estimated = 0;
	let unpriced = 0;
	for (const row of rows) {
		if (row.excluded) {
			excluded += 1;
			continue;
		}
		included += 1;
		if (row.lineCostMinor !== null) {
			costMinor += row.lineCostMinor;
			costed += 1;
		}
		if (row.lineSellMinor !== null) sellMinor += row.lineSellMinor;
		if (row.lineCostMinor !== null && row.lineSellMinor !== null) {
			pairedCost += row.lineCostMinor;
			pairedSell += row.lineSellMinor;
		}
		if (row.sourceKey === 'estimate') estimated += 1;
		if (row.unitSellMinor === null) unpriced += 1;
	}
	const marginMinor = pairedSell > 0 ? pairedSell - pairedCost : null;
	const taxPct = typeof taxRate === 'number' && Number.isFinite(taxRate) && taxRate > 0 ? taxRate : null;
	const taxMinor = taxPct === null ? null : Math.round(sellMinor * (taxPct / 100));
	return {
		costMinor,
		sellMinor,
		marginMinor,
		marginPct: marginMinor === null ? null : (marginMinor / pairedSell) * 100,
		taxPct,
		taxMinor,
		sellIncTaxMinor: taxMinor === null ? null : sellMinor + taxMinor,
		included,
		excluded,
		costed,
		estimated,
		unpriced
	};
}

