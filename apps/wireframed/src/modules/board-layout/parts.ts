import { matchesFamily, type ComponentMeta, type PaletteEntry } from '@/modules/catalog';
import { nodeBounds, type DiagramNode, type DiagramWire } from '@/modules/diagram';
import { describePart, partCapabilities } from '@/modules/engine';
import partsData from './parts-data.json';
import type { BoardItem } from './types';

export interface PartSize {
	widthMm: number;
	heightMm: number;
	category: string;
	boardMountable: boolean;
}

const PARTS = partsData.parts as Record<string, PartSize>;
const MODEL_SIZES = partsData.modelSizes as Record<string, Record<string, { widthMm: number; heightMm: number }>>;
const LEGACY_SIZES = partsData.legacySizes as unknown as Record<string, [number, number]>;
const ANNOTATION_TYPES = new Set(partsData.annotationTypes);
/** What a part with no catalogue size is drawn as, until someone types its real size. */
export const STAND_IN_SIZE = { widthMm: 100, heightMm: 60 };

export const CATEGORY_LABELS: Record<string, string> = {
	battery: 'Batteries',
	dcdc: 'DC-DC Chargers',
	acdc: 'AC-DC Chargers',
	'solar-controller': 'Solar Controllers',
	inverter: 'Inverters',
	fuse: 'Fuses & Protection',
	busbar: 'Bus Bars',
	'dc-outlet': 'DC Outlets',
	monitoring: 'Monitoring',
	networking: 'Networking & Data',
	distribution: 'Distribution',
	relay: 'Relays',
	switch: 'Switches',
	other: 'Other'
};

export const catalogueParts = (): [string, PartSize][] => Object.entries(PARTS);

/** The Library tab's list: what passes the search, brand and build type, and how many the build type alone hid. */
export function filterLibrary<Entry extends { entry: PaletteEntry }>(entries: Entry[], filters: { query: string; brand: string; family: string | null; meta: Record<string, ComponentMeta> | null }): { shown: Entry[]; hiddenByBuild: number } {
	const { query, brand, family, meta } = filters;
	const needle = query.trim().toLowerCase();
	const passing = entries.filter(({ entry }) => (!needle || entry.label.toLowerCase().includes(needle) || entry.id.includes(needle)) && (!brand || entry.brand === brand));
	const shown = passing.filter(({ entry }) => matchesFamily(meta?.[entry.id], family));
	return { shown, hiddenByBuild: passing.length - shown.length };
}

/** The catalogue's size for a part. A model's own size beats the component's. */
export function partSize(componentId: string, modelId?: string): PartSize | undefined {
	const part = PARTS[componentId];
	const model = modelId ? MODEL_SIZES[componentId]?.[modelId] : undefined;
	if (!model) return part;
	return { category: part?.category ?? 'other', boardMountable: part?.boardMountable ?? true, widthMm: model.widthMm, heightMm: model.heightMm };
}

export const genericPartSize = (componentId: string): PartSize =>
	PARTS[componentId] ?? { ...STAND_IN_SIZE, category: 'other', boardMountable: true };

export function plainLabel(node: DiagramNode): string {
	return node.label.replace(/<[^>]+>/g, '').trim() || node.componentId || node.type;
}

function categoryFromEngine(node: DiagramNode): string {
	const part = partCapabilities(node);
	if (part['isBattery']) return 'battery';
	if (part['isInverter'] || part['isInverterCharger']) return 'inverter';
	if (part['isDCDCCharger']) return 'dcdc';
	if (part['isACDCCharger']) return 'acdc';
	if (part['isChargeController']) return 'solar-controller';
	if (part['isBusbar'] || part['isLynxDistributor'] || part['isLynxPowerIn']) return 'busbar';
	if (part['isFuseBox'] || part['isDCFuseOrBreaker'] || part['isACProtection'] || part['isInlineFuse']) return 'fuse';
	if (part['isACDistributionPanel']) return 'distribution';
	if (part['isShunt']) return 'monitoring';
	if (part['isSelectorSwitch'] || part['isIsolationSwitch'] || part['isSwitchOrControl']) return 'switch';
	if (part['isDCOutlet']) return 'dc-outlet';
	return 'other';
}

function elsewhereReason(node: DiagramNode): string | null {
	const about = describePart(node);
	if (about['isSolarPanel']) return 'On the roof or deck';
	if (about['isWindTurbine'] || about['isHydroGenerator']) return 'Mounted outside';
	if (about['isAlternator'] || about['isMarineEngine'] || about['isElectricPropulsion'] || about['isDCGenerator']) return 'In the engine bay';
	if (about['isStarterBattery']) return 'Starter battery, by the engine';
	if (about['isChassisGround']) return 'A chassis earth point';
	const part = partCapabilities(node);
	if (part['isDCLoad'] || part['isACLoad']) return 'Where it is used';
	if (part['isShorePower']) return 'On the outside of the build';
	if (part['isMC4Connector'] || part['isPVCombiner']) return 'On the solar run';
	return null;
}

const neighboursOf = (nodeId: string, wires: DiagramWire[]): string[] =>
	wires.filter((wire) => wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId).map((wire) => (wire.sourceNodeId === nodeId ? wire.targetNodeId : wire.sourceNodeId));

const ALTERNATOR_FUSES = new Set(['mega-fuse', 'midi-fuse', 'mrbf-terminal-fuse']);

/** A fuse between a DC-DC charger and the alternator lives in the engine bay. */
export function protectsAlternatorRun(node: DiagramNode, nodes: DiagramNode[], wires: DiagramWire[]): boolean {
	if (!ALTERNATOR_FUSES.has(node.componentId)) return false;
	const neighbours = new Set(neighboursOf(node.id, wires));
	const around = nodes.filter((other) => neighbours.has(other.id));
	const hasCharger = around.some((other) => !!other.componentId && genericPartSize(other.componentId).category === 'dcdc');
	const hasAlternatorSide = around.some((other) => {
		const part = describePart(other);
		return part['isAlternator'] || part['isAlternatorRegulator'] || part['isStarterBattery'] || other.componentId === 'ignition';
	});
	return hasCharger && hasAlternatorSide;
}

export interface BoardPart {
	node: DiagramNode;
	componentId: string;
	label: string;
	category: string;
	widthMm: number;
	heightMm: number;
	kind: 'board' | 'elsewhere';
	reason?: string;
	/** True when the catalogue has no size for it. */
	genericSize: boolean;
}

function classify(node: DiagramNode, nodes: DiagramNode[], wires: DiagramWire[]): BoardPart | null {
	if (ANNOTATION_TYPES.has(node.type)) return null;
	const componentId = node.componentId || node.type;
	if (!componentId) return null;
	const known = partSize(componentId, node.modelId);
	const category = known?.category ?? categoryFromEngine(node);
	const size = known ?? STAND_IN_SIZE;
	const reason = elsewhereReason(node);
	let kind: BoardPart['kind'];
	let why: string | undefined;
	if (category === 'battery' && !describePart(node)['isStarterBattery']) {
		kind = 'board';
	} else if (known) {
		kind = known.boardMountable && !reason ? 'board' : 'elsewhere';
		if (kind === 'elsewhere') why = reason ?? 'Not usually on a board';
	} else {
		kind = reason ? 'elsewhere' : 'board';
		why = reason ?? undefined;
	}
	if (kind === 'board' && protectsAlternatorRun(node, nodes, wires)) {
		kind = 'elsewhere';
		why = 'Protects the alternator run';
	}
	return {
		node,
		componentId,
		label: plainLabel(node),
		category,
		widthMm: size.widthMm,
		heightMm: size.heightMm,
		kind,
		...(why ? { reason: why } : {}),
		genericSize: !known
	};
}

/** Every part on the schematic that could go on a board, or says why it usually doesn't. */
export function classifyParts(nodes: DiagramNode[], wires: DiagramWire[]): BoardPart[] {
	return nodes.flatMap((node) => classify(node, nodes, wires) ?? []);
}

export const isBoardPart = (node: DiagramNode, nodes: DiagramNode[], wires: DiagramWire[]): BoardPart | null => classify(node, nodes, wires);

const round = (value: number) => Math.round(value * 10) / 10;

/** Keeps placed parts in step with the schematic: their label, their component and their size. */
export function syncItems(items: BoardItem[], nodesById: Map<string, DiagramNode>): BoardItem[] {
	let changed = false;
	const next = items.map((item) => {
		if (!item.diagramNodeId) return item;
		const node = nodesById.get(item.diagramNodeId);
		if (!node) return item;
		const componentId = node.componentId || node.type;
		const label = plainLabel(node);
		const size = partSize(componentId, node.modelId);
		let synced = item;
		if (componentId && componentId !== item.componentId) synced = { ...synced, componentId, category: size?.category ?? item.category ?? 'other' };
		if (size && !item.customSize) {
			const isTurned = item.rotation === 90 || item.rotation === 270;
			const width = isTurned ? size.heightMm : size.widthMm;
			const height = isTurned ? size.widthMm : size.heightMm;
			if (Math.abs(width - synced.widthMm) > 0.01 || Math.abs(height - synced.heightMm) > 0.01) {
				synced = {
					...synced,
					xMm: round(synced.xMm + (synced.widthMm - width) / 2),
					yMm: round(synced.yMm + (synced.heightMm - height) / 2),
					widthMm: width,
					heightMm: height
				};
			}
		}
		if (label !== item.label) synced = { ...synced, label };
		if (synced !== item) changed = true;
		return synced;
	});
	return changed ? next : items;
}

/** Whether an imported item's size came from a part size that has since changed, or was typed by hand. */
export function looksHandSized(item: BoardItem, modelId: string | undefined): boolean {
	const isTurned = item.rotation === 90 || item.rotation === 270;
	const width = isTurned ? item.heightMm : item.widthMm;
	const height = isTurned ? item.widthMm : item.heightMm;
	const candidates: [number, number][] = [];
	const known = partSize(item.componentId, modelId);
	if (known) candidates.push([known.widthMm, known.heightMm]);
	const generic = PARTS[item.componentId];
	if (generic) candidates.push([generic.widthMm, generic.heightMm]);
	const legacy = LEGACY_SIZES[item.componentId];
	if (legacy) candidates.push(legacy);
	if (candidates.length === 0) candidates.push([STAND_IN_SIZE.widthMm, STAND_IN_SIZE.heightMm]);
	return !candidates.some(([w, h]) => Math.abs(width - w) < 0.6 && Math.abs(height - h) < 0.6);
}

/** What a zone holds: everything fully inside it, without half a group. */
export function zoneContents(nodes: DiagramNode[], zoneId: string): string[] {
	const zone = nodes.find((node) => node.id === zoneId);
	if (!zone || zone.type !== 'area') return [];
	const frame = nodeBounds(zone);
	const inside = new Set<string>();
	for (const node of nodes) {
		if (node.id === zoneId) continue;
		const box = nodeBounds(node);
		if (box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width && box.y + box.height <= frame.y + frame.height) inside.add(node.id);
	}
	const seen = new Set<string>();
	for (const node of nodes) {
		const { groupId } = node.data;
		if (!groupId || seen.has(groupId) || !inside.has(node.id)) continue;
		seen.add(groupId);
		const members = nodes.filter((other) => other.data.groupId === groupId).map((other) => other.id);
		if (members.length >= 2 && !members.every((id) => inside.has(id))) members.forEach((id) => inside.delete(id));
	}
	return [...inside];
}
