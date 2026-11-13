import { loadComponentLibrary, loadPalette, type CatalogPort, type ComponentLibrary, type ModelProperty, type PaletteEntry, type PortSide } from '@/modules/catalog';
import { placePorts, rerouteAround } from '@/modules/engine';
import { assignCableTags } from '../operations';
import { PANEL_ID, panelTerminals, syncPanelTerminals } from '../panel';
import { migrateDoc, parseDiagramFile } from '../storage';
import { migrateOldFile, type OldNode } from './migrations';
import type { DiagramDoc, DiagramNode, DiagramWire, Point } from '../types';
import importData from './renamed-parts.json';

/**
 * Reads files exported by the previous version: `{ nodes, wires, version, projectName }`. They go
 * through a long chain of migrations on load: `migrations.ts` has them, and corrections to
 * particular drawings' size or port layout come from the catalogue.
 */

interface LegacyPort {
	id: string;
	type?: string;
	kind?: string;
	side?: PortSide;
	offset?: number;
	placement?: { side?: PortSide; offset?: number; local?: { x: number; y: number } };
	label?: string;
	marking?: string;
	role?: string;
	ordinal?: number;
	termination?: CatalogPort['termination'];
	custom?: { id?: string; name?: string; color?: string };
	customPortId?: string;
	customPortName?: string;
	customColor?: string;
}

interface LegacyNode {
	id: string;
	type: string;
	x?: number;
	y?: number;
	position?: Point;
	ports?: LegacyPort[];
	data?: Record<string, unknown>;
}

type LegacyWire = Partial<DiagramWire> & {
	id: string;
	wireLengthUnit?: string;
	parallelCount?: number;
	parallelGroupId?: string;
	labelPosition?: unknown;
	connectionType?: string;
};

export interface LegacyDocument {
	nodes: LegacyNode[];
	wires: LegacyWire[];
	projectName?: string;
	boardLayout?: unknown;
}

export interface CatalogSource {
	loadPalette: () => Promise<PaletteEntry[]>;
	loadLibrary: (componentId: string) => Promise<ComponentLibrary>;
}

const DEFAULT_SOURCE: CatalogSource = { loadPalette, loadLibrary: loadComponentLibrary };

const MAX_PARALLEL = 8;
const OPEN_PORT = 'OPEN';
const METRES_PER_UNIT: Record<string, number> = { cm: 0.01, m: 1, inch: 0.0254, feet: 0.3048 };
const propertyBaseId = (id: string): string => id.replace(/-\d{10,}-\w+$/, '');

// Port kinds from before ports had a conductor type.
function portTypeFromKind(kind: string | undefined, label: string | undefined): string | undefined {
	switch (kind) {
		case undefined:
			return undefined;
		case 'CUSTOM':
			return undefined;
		case 'CHASSIS':
			return 'GND';
		case 'D+':
			return 'SIG';
		case 'GEN':
			return OPEN_PORT;
		case 'SIG':
			return /hdmi/i.test(label ?? '') ? 'HDMI' : 'SIG';
		default:
			return kind;
	}
}

const isOldPort = (port: LegacyPort): boolean => !port.placement || 'kind' in port || 'side' in port || 'offset' in port;

function modernisePort(port: LegacyPort): LegacyPort {
	if (!isOldPort(port)) return port;
	const { kind, side, offset, customPortId, customPortName, customColor, ...rest } = port;
	const custom =
		port.custom ??
		(kind === 'CUSTOM'
			? {
					...(customPortId ? { id: customPortId } : {}),
					...(customPortName ? { name: customPortName } : {}),
					...(customColor ? { color: customColor } : {})
				}
			: undefined);
	const type = port.type ?? portTypeFromKind(kind, port.label);
	return {
		...rest,
		placement: { ...port.placement, ...(side ? { side } : {}), ...(offset === undefined ? {} : { offset }) },
		...(type ? { type } : {}),
		...(custom ? { custom } : {}),
		...(kind === 'D+' && !port.label && port.marking === undefined ? { marking: 'D+' } : {})
	};
}

const twoPoleIsolator = (data: Record<string, unknown>): boolean => {
	const properties = (data['properties'] as { id: string; value?: unknown }[] | undefined) ?? [];
	const poles = properties.find((property) => propertyBaseId(property.id) === 'poles')?.value ?? data['poles'];
	return /^(2p|2-pole|double|dp)/i.test(String(poles ?? '').trim());
};

/** Parts that moved to a new id, or models that became components of their own. */
function currentComponentId(node: LegacyNode, ports: LegacyPort[]): { componentId: string; data: Record<string, unknown> } {
	const data = node.data ?? {};
	const original = String(data['componentId'] ?? node.type);
	const aliases = importData.componentAliases as Record<string, string>;
	let componentId = aliases[original] ?? original;
	let next = data;
	if (componentId === 'dc-isolator' && twoPoleIsolator(data) && ports.some((port) => port.type === 'DC-')) {
		componentId = 'dc-isolator-dual';
	}
	const moved = importData.movedModels.find((entry) => entry.from === original && entry.models.includes(String(data['model'])));
	if (moved && moved.to !== original) {
		componentId = moved.to;
		if (data['brandShape'] === original) next = { ...next, brandShape: moved.to };
	}
	return { componentId, data: next };
}

// Fields a current node holds itself, which an older node keeps inside `data`.
const NODE_FIELDS = new Set(['brand', 'category', 'componentId', 'width', 'height', 'label', 'properties', 'model', 'modelName', 'subtitle', 'isBranded', 'portKind']);

const cleanProperties = (properties: unknown): ModelProperty[] | undefined =>
	Array.isArray(properties)
		? (properties as ModelProperty[]).map(({ isDefault, ...property }) => ({
				...property,
				...(isDefault === false ? { isDefault: false } : {}),
				id: propertyBaseId(property.id)
			}))
		: undefined;

function toCatalogPorts(node: LegacyNode, ports: LegacyPort[], width: number, height: number): CatalogPort[] {
	// Ports that don't give an offset are spread along their side by the engine. It answers for the
	// part as drawn, so a turned or flipped part is asked about upright: offsets run along the unturned side.
	const needsEngine = ports.some((port) => port.placement?.offset === undefined);
	const placed = needsEngine
		? new Map(placePorts({ id: node.id, type: node.type, x: 0, y: 0, ports, data: { ...node.data, width, height, rotation: 0, flipHorizontal: false, flipVertical: false } }).map((port) => [port.id, port]))
		: null;
	return ports.map((port) => {
		const side = port.placement?.side ?? 'left';
		const position = placed?.get(port.id);
		const engineOffset = position && (side === 'top' || side === 'bottom' ? position.x / width : position.y / height);
		return {
			id: port.id,
			type: port.type ?? OPEN_PORT,
			side,
			offset: port.placement?.offset ?? engineOffset ?? 0.5,
			...(port.placement?.local ? { local: port.placement.local } : {}),
			...(port.role ? { role: port.role } : {}),
			...(port.ordinal === undefined ? {} : { ordinal: port.ordinal }),
			...(port.marking ? { marking: port.marking } : {}),
			...(port.label ? { label: port.label } : {}),
			...(port.custom ? { custom: port.custom } : {}),
			...(port.termination ? { termination: port.termination } : {})
		};
	});
}

function toDiagramNode(node: LegacyNode, entry: PaletteEntry | undefined, library: ComponentLibrary | undefined): DiagramNode {
	const ports = (node.ports ?? []).map((port) => modernisePort(port));
	const { componentId, data } = currentComponentId(node, ports);
	const width = Number(data['width']) || entry?.width || 100;
	const height = Number(data['height']) || entry?.height || 100;
	const modelId = typeof data['model'] === 'string' ? data['model'] : undefined;
	const resolved = modelId ? library?.models.find((model) => model.id === modelId)?.resolved : undefined;
	const subtitle = data['subtitle'] ?? data['modelName'];
	const properties = cleanProperties(data['properties']);
	const price = resolved?.price ?? entry?.price;
	const fusePrice = resolved?.fusePrice ?? entry?.fusePrice;
	const brand = typeof data['brand'] === 'string' ? data['brand'] : entry?.brand;
	const category = typeof data['category'] === 'string' ? data['category'] : (entry?.category ?? entry?.categories[0]);
	return {
		id: node.id,
		componentId,
		// Older files wrote the solar panel's type with a hyphen.
		type: node.type === 'solar-panel' ? 'solarPanel' : node.type,
		label: typeof data['label'] === 'string' ? data['label'] : (entry?.label ?? componentId),
		brand: brand ?? 'generic',
		hasModels: entry?.hasModels ?? false,
		...(entry?.brandColor ? { brandColor: entry.brandColor } : {}),
		...(category ? { category } : {}),
		shape: resolved?.shape ?? entry?.shape ?? null,
		x: node.x ?? node.position?.x ?? 0,
		y: node.y ?? node.position?.y ?? 0,
		width,
		height,
		ports: toCatalogPorts(node, ports, width, height),
		data: {
			...Object.fromEntries(Object.entries(data).filter(([key]) => !NODE_FIELDS.has(key))),
			...(node.type === 'solar-panel' && !('seriesAllowed' in data) ? { seriesAllowed: true } : {}),
			...(typeof data['portKind'] === 'string' ? { carries: { type: portTypeFromKind(data['portKind'], undefined) ?? OPEN_PORT } } : {})
		},
		...(modelId ? { modelId } : {}),
		...(typeof subtitle === 'string' ? { subtitle } : {}),
		...(properties ? { modelProperties: properties } : {}),
		...(price ? { price } : {}),
		...(fusePrice ? { fusePrice } : {})
	};
}

/** Older files stored parallel runs as a count on one wire. Each conductor is its own wire now. */
function expandParallelRuns(wires: LegacyWire[]): LegacyWire[] {
	return wires.flatMap((wire) => {
		const { parallelCount, ...rest } = wire;
		const count = typeof parallelCount === 'number' && Number.isFinite(parallelCount) ? Math.floor(parallelCount) : 1;
		if (count <= 1 || wire.parallelGroupId) return [rest];
		const parallelGroupId = `pg_${wire.id}`;
		const extras = Array.from({ length: Math.min(MAX_PARALLEL, count) - 1 }, (_, index): LegacyWire => {
			const { labelPosition: _labelPosition, cableTag: _cableTag, ...copy } = rest;
			return { ...copy, id: `${wire.id}__par${index + 1}`, parallelGroupId, midpoints: [], routingMode: 'auto' };
		});
		return [{ ...rest, parallelGroupId }, ...extras];
	});
}

function lengthInMetres(wire: LegacyWire): number | undefined {
	if (typeof wire.wireLength !== 'number') return undefined;
	return wire.wireLength * (METRES_PER_UNIT[wire.wireLengthUnit ?? 'cm'] ?? METRES_PER_UNIT['cm'] as number);
}

function toDiagramWire(wire: LegacyWire): DiagramWire {
	const { wireLengthUnit: _wireLengthUnit, connectionType, midpoints, ...rest } = wire;
	const wireLength = lengthInMetres(wire);
	const { wireLength: _wireLength, circuitRunLengthUnit, circuitRunLength, ...fields } = rest as typeof rest & { circuitRunLength?: unknown; circuitRunLengthUnit?: string };
	// Run lengths come across in metres too, as a cable mirroring its run has to keep the same number.
	const runInMetres = typeof circuitRunLength === 'number' ? circuitRunLength * (METRES_PER_UNIT[circuitRunLengthUnit ?? 'cm'] ?? (METRES_PER_UNIT['cm'] as number)) : undefined;
	return {
		...(fields as DiagramWire),
		...(runInMetres === undefined ? {} : { circuitRunLength: runInMetres }),
		midpoints: (midpoints ?? []).map(({ x, y, isPortStub }) => (isPortStub ? { x, y, isPortStub } : { x, y })),
		routingMode: wire.routingMode ?? 'auto',
		...(wireLength === undefined ? {} : { wireLength }),
		...(wire.wireSize === undefined ? {} : { wireSizeUnit: wire.wireSizeUnit ?? 'mm2' }),
		...(connectionType === 'direct' ? { connectionType: 'direct' as const } : {})
	};
}

export const isLegacyDocument = (value: unknown): value is LegacyDocument => {
	const candidate = value as Partial<LegacyDocument> | null;
	return Boolean(candidate && !('doc' in candidate) && Array.isArray(candidate.nodes) && Array.isArray(candidate.wires));
};

/** Turns an older file into a current document. Anything that couldn't come across is listed in `notes`. */
export async function convertLegacyDocument(file: LegacyDocument, source: CatalogSource = DEFAULT_SOURCE): Promise<DiagramDoc> {
	const palette = new Map((await source.loadPalette()).map((entry) => [entry.id, entry]));
	const libraries = new Map<string, ComponentLibrary>();
	const built: DiagramNode[] = [];
	const unknownParts = new Set<string>();
	const migrated = migrateOldFile(file.nodes as OldNode[], file.wires);
	for (const node of migrated.nodes as LegacyNode[]) {
		const { componentId } = currentComponentId(node, (node.ports ?? []).map((port) => modernisePort(port)));
		const entry = palette.get(componentId);
		if (entry?.hasModels && !libraries.has(componentId)) {
			const library = await source.loadLibrary(componentId).catch(() => null);
			if (library) libraries.set(componentId, library);
		}
		if (!entry && !String(node.data?.['label'] ?? '')) unknownParts.add(componentId);
		else if (!entry) unknownParts.add(String(node.data?.['label']));
		built.push(toDiagramNode(node, entry, libraries.get(componentId)));
	}

	const wires = expandParallelRuns(migrated.wires).map((wire) => toDiagramWire(wire));
	// A panel's neutral and earth bars follow the rows it has.
	const nodes = built.map((node) => {
		if (node.componentId !== PANEL_ID) return node;
		const hasBars = node.ports.some((port) => port.local);
		return syncPanelTerminals(hasBars ? node : { ...node, ports: [...node.ports, ...panelTerminals(node.width, node.height, node.data)] }, wires);
	});
	const portIds = new Map(nodes.map((node) => [node.id, new Set(node.ports.map((port) => port.id))]));
	const attached = wires.filter(
		(wire) => portIds.get(wire.sourceNodeId)?.has(wire.sourcePortId) && portIds.get(wire.targetNodeId)?.has(wire.targetPortId)
	);
	const lostWires = wires.length - attached.length;
	const notes = [
		...(unknownParts.size > 0
			? [`These parts aren't in the catalogue, so they show as plain boxes: ${[...unknownParts].join(', ')}.`]
			: []),
		...(lostWires > 0 ? [`${lostWires} ${lostWires === 1 ? 'wire was' : 'wires were'} left out because a port they joined no longer exists.`] : [])
	];
	const doc = migrateDoc({
		version: 1,
		nodes,
		wires: assignCableTags(attached),
		...(notes.length > 0 ? { notes } : {}),
		...(file.boardLayout ? { boardLayout: file.boardLayout } : {})
	});
	if (migrated.moved.size === 0) return doc;
	try {
		return rerouteAround(doc, [...migrated.moved]);
	} catch {
		return doc;
	}
}

/** Reads any diagram file, current or older. */
export async function importDiagramFile(text: string, source: CatalogSource = DEFAULT_SOURCE): Promise<ReturnType<typeof parseDiagramFile>> {
	const parsed = JSON.parse(text) as unknown;
	if (isLegacyDocument(parsed)) {
		return {
			...(typeof parsed.projectName === 'string' ? { name: parsed.projectName } : {}),
			doc: await convertLegacyDocument(parsed, source)
		};
	}
	return parseDiagramFile(text);
}
