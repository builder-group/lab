import { loadComponentLibrary, loadPalette, type CatalogPort, type ComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import { nodeBounds } from '@/modules/diagram/geometry';
import { assignCableTags, withModel } from '@/modules/diagram/operations';
import { wirePath } from '@/modules/diagram/routing';
import type { DiagramDoc, DiagramNode, DiagramWire, Point, Rect } from '@/modules/diagram/types';
import { tables } from '@/modules/electrical';
import { autoLayout, bakeBundle, componentCapabilities, designAlternatives, designSystem, growBundleSpan, portAnchor, rerouteAll, routeWireWithPadding, settleAndBakeBundle, sharedCorridorSpan, sizeSystem, tieWires } from '@/modules/engine';
import { fitConsumerUnits } from './consumer-units';
import { materialisePlan, type MaterialisedSystem, type PartsCatalog } from './materialise';
import { describeAdvisory, describePlan, type DesignData, type DesignPlan, type LoadRequest, type PartAlternatives, type SystemSpec } from './plan';
import { fillSchemaProperties, listForBuild } from './questions/builds';
import { loadRequests, type EngineLoad } from './questions/loads';
import { fittedParts, partEntries, type FittedPart, type PartEntries, type PartsCatalogue } from './questions/parts';

export interface GeneratorSource {
	loadPalette: () => Promise<PaletteEntry[]>;
	loadLibrary: (componentId: string) => Promise<ComponentLibrary>;
	loadDesignData: (brand: string, chemistry: string, acVoltage: number, systemVoltage: number) => Promise<DesignData>;
	/** A wider list for choosing parts by hand, across every brand that suits the system. */
	loadWideDesignData?: (brand: string, chemistry: string, acVoltage: number, systemVoltage: number) => Promise<DesignData>;
}

async function fetchDesignData(brand: string, chemistry: string, acVoltage: number, systemVoltage: number): Promise<DesignData> {
	const response = await fetch(`/data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`);
	if (!response.ok) throw new Error(`There's no ${brand} parts list for a ${systemVoltage} V ${chemistry} system.`);
	return (await response.json()) as DesignData;
}

let wideIndex: Promise<Record<string, string>> | null = null;

async function fetchWideDesignData(brand: string, chemistry: string, acVoltage: number, systemVoltage: number): Promise<DesignData> {
	wideIndex ??= fetch('/data/design-wide/index.json').then(async (response) => {
		if (!response.ok) throw new Error('Could not load the list of parts.');
		return (await response.json()) as Record<string, string>;
	});
	const file = (await wideIndex)[`${brand}-${chemistry}-${acVoltage}-${systemVoltage}`];
	if (!file) throw new Error(`There's no ${brand} parts list for a ${systemVoltage} V ${chemistry} system.`);
	const response = await fetch(`/data/design-wide/${file}.json`);
	if (!response.ok) throw new Error('Could not load the list of parts.');
	return (await response.json()) as DesignData;
}

/** With no connection, fetch throws a TypeError whose message means nothing to anyone building a system. */
function explainingOffline<Args extends unknown[], Result>(load: (...args: Args) => Promise<Result>) {
	return async (...args: Args): Promise<Result> => {
		try {
			return await load(...args);
		} catch (cause) {
			if (cause instanceof TypeError) throw new Error("Couldn't load the parts for this system. They aren't saved on this device yet, so reconnect and try again.", { cause });
			throw cause;
		}
	};
}

const browserSource: GeneratorSource = {
	loadPalette: explainingOffline(loadPalette),
	loadLibrary: explainingOffline(loadComponentLibrary),
	loadDesignData: explainingOffline(fetchDesignData),
	loadWideDesignData: explainingOffline(fetchWideDesignData)
};

export async function loadDesignBrands(): Promise<string[]> {
	const response = await fetch('/data/design/index.json');
	if (!response.ok) throw new Error('Could not load the list of brands.');
	return ((await response.json()) as { brands: string[] }).brands;
}

// Columns of a system's layout, left to right. Each inner list is a stack of roles.
const LAYOUT_ROWS = [
	[
		['alternator', 'starterBattery', 'dcdcInFuse', 'dcdc', 'dcdcOutFuse'],
		['array', 'pvBreaker', 'mppt', 'mpptBreaker', 'mpptIsolator'],
		['shoreSource', 'shoreInlet', 'shoreConsumerUnit', 'acdc', 'acdcFuse']
	],
	[
		['bank'],
		['mainFuse', 'mainIsolator', 'shunt', 'monitor'],
		['busPos', 'busNeg', 'distributorFeed', 'distributor', 'groundDc'],
		['invFuse', 'invIsolator', 'inverter'],
		['acConsumerUnit', 'groundAc'],
		['socket']
	],
	[
		['loadsBreaker', 'loadsIsolator', 'loadsConverter', 'fuseBox'],
		['loadIsolator', 'load']
	]
];
const LAYOUT_GRID = 5;
const COLUMN_GAP = 200;
const STACK_GAP = 80;
const ROW_GAP = 240;
const STACK_GAPS: Record<string, number> = { shoreInlet: ROW_GAP };

const snap = (value: number): number => Math.round(value / LAYOUT_GRID) * LAYOUT_GRID;

function boundsOf(nodes: DiagramNode[]): Rect {
	const boxes = nodes.map(nodeBounds);
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	const right = Math.max(...boxes.map((box) => box.x + box.width));
	const bottom = Math.max(...boxes.map((box) => box.y + box.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The layout of a generated system: rows of columns of stacks, measured once every part has its final size. */
function layOut(nodes: DiagramNode[], groups: MaterialisedSystem['groups'], plan: DesignPlan): DiagramNode[] {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const instancesByRole = new Map<string, string[]>();
	for (const instance of plan.netlist.instances) {
		instancesByRole.set(instance.role, [...(instancesByRole.get(instance.role) ?? []), instance.id]);
	}
	const moves = new Map<string, { dx: number; dy: number }>();
	let rowTop = 0;
	for (const columns of LAYOUT_ROWS) {
		let columnLeft = 0;
		let rowHeight = 0;
		for (const stack of columns) {
			let y = rowTop;
			let columnWidth = 0;
			for (const role of stack) {
				for (const instanceId of instancesByRole.get(role) ?? []) {
					const members = (groups[instanceId] ?? []).flatMap((id) => byId.get(id) ?? []);
					if (members.length === 0 || members.every((node) => moves.has(node.id))) continue;
					const bounds = boundsOf(members);
					const move = { dx: snap(columnLeft - bounds.x), dy: snap(y - bounds.y) };
					for (const node of members) moves.set(node.id, move);
					y += bounds.height + (STACK_GAPS[role] ?? STACK_GAP);
					columnWidth = Math.max(columnWidth, bounds.width);
				}
			}
			if (columnWidth > 0) {
				columnLeft += columnWidth + COLUMN_GAP;
				rowHeight = Math.max(rowHeight, y - rowTop);
			}
		}
		if (rowHeight > 0) rowTop += rowHeight + ROW_GAP;
	}
	return nodes.map((node) => {
		const move = moves.get(node.id);
		return move ? { ...node, x: node.x + move.dx, y: node.y + move.dy } : node;
	});
}

const parseAmps = (value: string | undefined): number | null => {
	const parsed = Number.parseFloat(value ?? '');
	return Number.isFinite(parsed) ? parsed : null;
};

const ratedCurrent = (node: DiagramNode | undefined): number | null =>
	parseAmps(node?.modelProperties?.find((property) => property.id === 'rated-current')?.value);

const BUSBAR_RATINGS = [100, 150, 200, 250, 300, 400, 500, 600, 800, 1000];

/** The busbar rating to fit under a main fuse: at least the fuse's. */
export const busbarRatingFor = (fuseAmps: number): number => BUSBAR_RATINGS.find((value) => value >= fuseAmps) ?? Math.ceil(fuseAmps / 100) * 100;

const DISTRIBUTOR_ISOLATOR_ROLES = new Set(['invIsolator', 'mpptIsolator', 'loadsIsolator', 'loadIsolator']);

interface BoardFuse {
	amp?: string;
	connectedNodeId?: string;
	groupedNodeIds?: string[];
}

function distributorIsolatorRatings(doc: DiagramDoc, plan: DesignPlan, system: MaterialisedSystem): Map<string, number[]> {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	const ratings = new Map<string, number[]>();
	for (const instance of plan.netlist.instances) {
		const nodeId = system.ids[instance.id];
		if (!nodeId) continue;
		if (instance.role === 'mainIsolator') {
			const fuse = ratedCurrent(byId.get(system.ids[instance.id.replace('mainIsolator', 'mainFuse')] ?? ''));
			if (fuse !== null) {
				ratings.set(nodeId, [fuse]);
				continue;
			}
		} else if (!DISTRIBUTOR_ISOLATOR_ROLES.has(instance.role)) {
			continue;
		}
		const neighbours = doc.wires.flatMap((wire) => {
			if (wire.sourceNodeId === nodeId) return byId.get(wire.targetNodeId) ?? [];
			return wire.targetNodeId === nodeId ? (byId.get(wire.sourceNodeId) ?? []) : [];
		});
		const nearby = new Set([nodeId, ...neighbours.map((node) => node.id)]);
		const amps = neighbours
			.flatMap((node) => (node.data['fuses'] as BoardFuse[] | undefined) ?? [])
			.filter((fuse) => (fuse.connectedNodeId && nearby.has(fuse.connectedNodeId)) || fuse.groupedNodeIds?.some((id) => nearby.has(id)))
			.flatMap((fuse) => parseAmps(fuse.amp) ?? []);
		if (amps.length > 0) ratings.set(nodeId, amps);
	}
	return ratings;
}

/** Isolators follow the fuse beside them, so they can only be chosen once fuses are sized. */
function matchIsolatorsToFuses(doc: DiagramDoc, plan: DesignPlan, system: MaterialisedSystem, catalog: PartsCatalog): DiagramDoc {
	const { ladder } = plan.isolator;
	if (ladder.length === 0) return doc;
	const withRating = (node: DiagramNode, needed: number): DiagramNode => {
		const rung = ladder.find((candidate) => candidate.maxA >= needed) ?? ladder[ladder.length - 1];
		const model = catalog.libraries.get(node.componentId)?.models.find((candidate) => candidate.id === rung?.modelId);
		return model ? { ...withModel(node, model), id: node.id, x: node.x, y: node.y } : node;
	};
	if (plan.distributor) {
		// With a distributor, the fuses protecting an isolator sit on the board beside it.
		const needed = distributorIsolatorRatings(doc, plan, system);
		return {
			...doc,
			nodes: doc.nodes.map((node) => {
				const ratings = needed.get(node.id);
				return ratings?.length ? withRating(node, Math.max(...ratings)) : node;
			})
		};
	}
	const fusesBeside: [string, string[]][] = [
		['mainIsolator', system.ids['busPos'] ? ['mainFuse'] : ['mainFuse', 'invFuse']],
		['invIsolator', ['invFuse']]
	];
	return {
		...doc,
		nodes: doc.nodes.map((node) => {
			const pair = fusesBeside.find(([role]) => system.ids[role] === node.id);
			if (!pair) return node;
			const ratings = pair[1]
				.map((role) => ratedCurrent(doc.nodes.find((candidate) => candidate.id === system.ids[role])))
				.filter((rating): rating is number => rating !== null);
			if (ratings.length === 0) return node;
			return withRating(node, Math.max(...ratings));
		})
	};
}

/** A busbar has to be rated for at least the main fuse feeding it. */
function matchBusbarsToMainFuse(doc: DiagramDoc, system: MaterialisedSystem): DiagramDoc {
	const fuse = ratedCurrent(doc.nodes.find((node) => node.id === system.ids['mainFuse']));
	if (fuse === null) return doc;
	const busbars = new Set([system.ids['busPos'], system.ids['busNeg']]);
	return {
		...doc,
		nodes: doc.nodes.map((node) => {
			if (!busbars.has(node.id)) return node;
			const rating = node.modelProperties?.find((property) => property.id === 'max-rating');
			const current = parseAmps(rating?.value);
			if (!rating || current === null || current >= fuse) return node;
			const needed = busbarRatingFor(fuse);
			return {
				...node,
				modelProperties: node.modelProperties?.map((property) =>
					property.id === rating.id ? { ...property, value: `${needed} A` } : property
				)
			};
		})
	};
}

/** An inverter's earth bond has to carry fault current from its DC feed, so it matches that cable. */
function matchInverterGroundToFeed(doc: DiagramDoc, system: MaterialisedSystem): DiagramDoc {
	const inverter = doc.nodes.find((node) => node.id === system.ids['inverter']);
	if (!inverter) return doc;
	const inverterPort = (wire: DiagramWire): string | undefined => {
		const portId = wire.sourceNodeId === inverter.id ? wire.sourcePortId : wire.targetPortId;
		return inverter.ports.find((port) => port.id === portId)?.type;
	};
	const touchesInverter = (wire: DiagramWire): boolean => wire.sourceNodeId === inverter.id || wire.targetNodeId === inverter.id;
	const feeds = doc.wires.filter((wire) => touchesInverter(wire) && inverterPort(wire) === 'DC+');
	const feedSize = Math.max(0, ...feeds.map((wire) => wire.wireSize ?? 0));
	if (feedSize <= 0) return doc;
	const unit = feeds.find((wire) => wire.wireSize === feedSize)?.wireSizeUnit;
	const groundId = system.ids['groundAc'];
	return {
		...doc,
		wires: doc.wires.map((wire) => {
			const isBond = touchesInverter(wire) && (wire.sourceNodeId === groundId || wire.targetNodeId === groundId);
			if (!isBond || inverterPort(wire) !== 'GND' || (wire.wireSize ?? 0) >= feedSize) return wire;
			return { ...wire, wireSize: feedSize, ...(unit ? { wireSizeUnit: unit } : {}), isAutoSized: false };
		})
	};
}

const BUNDLE_REACH = 90;
const AC_CONDUCTORS = ['L', 'N', 'PE'];
const EXTRA_PHASES = ['L2', 'L3'];
const ROUTING_PADDINGS = [undefined, 35, 45];

/** An AC circuit's conductors between the same two parts, when their ends sit close together. */
function acBundleGroups(doc: DiagramDoc, includeManual: boolean): string[][] {
	const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
	const portOf = (nodeId: string, portId: string) => nodes.get(nodeId)?.ports.find((port) => port.id === portId);
	const pointOf = (nodeId: string, portId: string) => {
		const node = nodes.get(nodeId);
		const port = node?.ports.find((candidate) => candidate.id === portId);
		return node && port ? portAnchor(node, port).point : null;
	};
	const byPair = new Map<string, { wire: DiagramWire; kind: string; source: Point; target: Point }[]>();
	for (const wire of doc.wires) {
		if (wire.bundleId || wire.sourceNodeId === wire.targetNodeId || wire.connectionType === 'direct') continue;
		if (!includeManual && wire.routingMode === 'manual') continue;
		const from = portOf(wire.sourceNodeId, wire.sourcePortId);
		const to = portOf(wire.targetNodeId, wire.targetPortId);
		if (!from || !to || from.custom || from.type !== to.type) continue;
		if (!AC_CONDUCTORS.includes(from.type) && !EXTRA_PHASES.includes(from.type)) continue;
		const a = pointOf(wire.sourceNodeId, wire.sourcePortId);
		const b = pointOf(wire.targetNodeId, wire.targetPortId);
		if (!a || !b) continue;
		const inOrder = wire.sourceNodeId < wire.targetNodeId;
		const key = inOrder ? `${wire.sourceNodeId}|${wire.targetNodeId}` : `${wire.targetNodeId}|${wire.sourceNodeId}`;
		byPair.set(key, [...(byPair.get(key) ?? []), { wire, kind: from.type, source: inOrder ? a : b, target: inOrder ? b : a }]);
	}
	const groups: string[][] = [];
	for (const ends of byPair.values()) {
		const sorted = [...ends].sort((x, y) => (x.wire.id < y.wire.id ? -1 : x.wire.id > y.wire.id ? 1 : 0));
		const used = new Set<string>();
		for (const first of sorted) {
			if (used.has(first.wire.id)) continue;
			const near = (end: (typeof sorted)[number]): boolean =>
				Math.hypot(end.source.x - first.source.x, end.source.y - first.source.y) <= BUNDLE_REACH &&
				Math.hypot(end.target.x - first.target.x, end.target.y - first.target.y) <= BUNDLE_REACH;
			const matching = (kind: string) => sorted.filter((end) => !used.has(end.wire.id) && end.kind === kind && near(end));
			const found = AC_CONDUCTORS.map(matching);
			if (found.some((candidates) => candidates.length !== 1)) continue;
			const group = [...found.flat(), ...EXTRA_PHASES.flatMap((kind) => (matching(kind).length === 1 ? matching(kind) : []))];
			for (const end of group) used.add(end.wire.id);
			groups.push(group.map((end) => end.wire.id));
		}
	}
	return groups;
}

/** A fuse box way's positive and negative running to one load. */
function fuseWayGroups(doc: DiagramDoc): string[][] {
	const groups: string[][] = [];
	for (const box of doc.nodes) {
		if (!componentCapabilities(box.componentId, box.data['classifiedArchetype'] as string | undefined).isFuseBox) continue;
		const byFar = new Map<string, { wire: DiagramWire; port: CatalogPort | undefined }[]>();
		for (const wire of doc.wires) {
			if (wire.bundleId || wire.connectionType === 'direct') continue;
			const isSource = wire.sourceNodeId === box.id;
			if (!isSource && wire.targetNodeId !== box.id) continue;
			const far = isSource ? wire.targetNodeId : wire.sourceNodeId;
			if (far === box.id) continue;
			const port = box.ports.find((candidate) => candidate.id === (isSource ? wire.sourcePortId : wire.targetPortId));
			if (port) byFar.set(far, [...(byFar.get(far) ?? []), { wire, port }]);
		}
		for (const ends of byFar.values()) {
			const positive = ends.find((end) => end.port?.type === 'DC+' && end.port.role === 'out');
			const negative = ends.find((end) => end.port?.type === 'DC-' && end.port.role !== 'in');
			if (ends.length === 2 && positive && negative) groups.push([positive.wire.id, negative.wire.id]);
		}
	}
	return groups;
}

function wireCrossesAPart(doc: DiagramDoc, wire: DiagramWire): boolean {
	const boxes = doc.nodes.filter((node) => node.ports.length > 0).map(nodeBounds);
	return wire.midpoints.slice(1).some((point, index) => {
		const previous = wire.midpoints[index];
		if (!previous) return false;
		return boxes.some(
			(box) =>
				Math.max(previous.x, point.x) > box.x + 1 &&
				Math.min(previous.x, point.x) < box.x + box.width - 1 &&
				Math.max(previous.y, point.y) > box.y + 1 &&
				Math.min(previous.y, point.y) < box.y + box.height - 1
		);
	});
}

const idOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Where a point falls on a route: the nearest point along it. */
function nearestOnRoute(route: Point[], point: Point): Point {
	let best = route[0] as Point;
	let distance = Number.POSITIVE_INFINITY;
	for (let index = 0; index < route.length - 1; index += 1) {
		const from = route[index] as Point;
		const to = route[index + 1] as Point;
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const length = dx * dx + dy * dy;
		const along = length < 1e-6 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length));
		const on = { x: from.x + dx * along, y: from.y + dy * along };
		const away = Math.hypot(on.x - point.x, on.y - point.y);
		if (away < distance) {
			distance = away;
			best = on;
		}
	}
	return best;
}

/** Leads across the middle of the spine in the order they lie, so they don't cross inside the bundle. */
function leadOrder(leads: DiagramWire[], doc: DiagramDoc, spine: Point[]): DiagramWire[] {
	const middle = Math.floor((spine.length - 1) / 2);
	const from = spine[middle] as Point;
	const to = spine[Math.min(spine.length - 1, middle + 1)] as Point;
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const direction = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx || 1), y: 0 } : { x: 0, y: Math.sign(dy || 1) };
	const across = { x: -direction.y, y: direction.x };
	const centre = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
	return leads
		.map((wire) => {
			const route = wirePath(doc, wire);
			if (!route) return { wire, score: 0 };
			const on = nearestOnRoute(route, centre);
			return { wire, score: (on.x - centre.x) * across.x + (on.y - centre.y) * across.y };
		})
		.sort((a, b) => a.score - b.score || idOrder(a.wire.id, b.wire.id))
		.map((entry) => entry.wire);
}

/** Bundles wires along the corridor they share, then grows it to the whole shared run. */
function bundleAlongSharedRun(doc: DiagramDoc, wireIds: string[]): { doc: DiagramDoc; bundleId: string } | null {
	const chosen = doc.wires.filter((wire) => wireIds.includes(wire.id) && !wire.bundleId);
	if (chosen.length < 2) return null;
	const sets = new Map<string, DiagramWire[]>();
	for (const wire of chosen) {
		const key = wire.parallelGroupId ?? wire.id;
		sets.set(key, [...(sets.get(key) ?? []), wire]);
	}
	if (sets.size < 2) return null;
	const leads = [...sets.values()].map((set) => [...set].sort((a, b) => idOrder(a.id, b.id))[0] as DiagramWire);
	const spine = sharedCorridorSpan(doc, leads);
	if (!spine) return null;
	const orderOf = new Map(leadOrder(leads, doc, spine).map((wire, index) => [wire.id, index]));
	const memberOrder = new Map([...sets.values()].flatMap((set) => {
		const lead = [...set].sort((a, b) => idOrder(a.id, b.id))[0] as DiagramWire;
		return set.map((wire) => [wire.id, orderOf.get(lead.id) ?? 0] as const);
	}));
	const bundleId = crypto.randomUUID();
	const first = [...memberOrder.keys()].sort(idOrder)[0];
	const marked = doc.wires.map((wire) => {
		const order = memberOrder.get(wire.id);
		if (order === undefined) return wire;
		return { ...wire, bundleId, bundleOrder: order, routingMode: 'auto' as const, ...(wire.id === first ? { bundleSpec: { spine } } : {}) };
	});
	const settled = settleAndBakeBundle({ ...doc, wires: marked }, bundleId);
	if (!settled.wires.some((wire) => wire.bundleId === bundleId)) return null;
	return { doc: growBundleSpan(settled, bundleId), bundleId };
}

/** Routes each member with more room, bundles them, and keeps it only if nothing cuts through a part. */
function bundleWithPadding(doc: DiagramDoc, wireIds: string[], padding: number | undefined): DiagramDoc | null {
	let current = doc;
	for (const wireId of wireIds) {
		const wire = current.wires.find((candidate) => candidate.id === wireId);
		if (!wire) return null;
		const midpoints = routeWireWithPadding(current, wire, padding);
		current = { ...current, wires: current.wires.map((candidate) => (candidate.id === wireId ? { ...candidate, midpoints } : candidate)) };
	}
	const bundled = bundleAlongSharedRun(current, wireIds);
	if (!bundled) return null;
	const settled = bakeBundle(bundled.doc, bundled.bundleId);
	return settled.wires.some((wire) => wireIds.includes(wire.id) && wireCrossesAPart(settled, wire)) ? null : settled;
}

function firstThatBundles(doc: DiagramDoc, wireIds: string[]): DiagramDoc | null {
	for (const padding of ROUTING_PADDINGS) {
		const attempt = bundleWithPadding(doc, wireIds, padding);
		if (attempt) return attempt;
	}
	return null;
}

const withoutBundle = (doc: DiagramDoc, bundleId: string): DiagramDoc => ({
	...doc,
	wires: doc.wires.map((wire) => {
		if (wire.bundleId !== bundleId) return wire;
		const { bundleId: _bundleId, bundleOrder: _bundleOrder, bundleSpec: _bundleSpec, ...rest } = wire;
		return rest;
	})
});

/** Routes a finished system: route, bundle AC runs, retry any that cut through a part, then tie fuse box ways. */
function routeSystem(doc: DiagramDoc): DiagramDoc {
	const routed = rerouteAll(doc);
	let current = routed;
	for (const group of acBundleGroups(routed, false)) current = bundleAlongSharedRun(current, group)?.doc ?? current;
	const crossing = new Map<string, string[]>();
	for (const wire of current.wires) {
		if (wire.bundleId && wireCrossesAPart(current, wire)) crossing.set(wire.bundleId, []);
	}
	for (const wire of current.wires) {
		if (wire.bundleId) crossing.get(wire.bundleId)?.push(wire.id);
	}
	for (const [bundleId, wireIds] of crossing) current = firstThatBundles(withoutBundle(current, bundleId), wireIds) ?? current;
	for (const group of acBundleGroups(current, true)) current = firstThatBundles(current, group) ?? current;
	return tieWires(current, fuseWayGroups(current));
}

/** The drawing the questions put on the canvas: laid out in zones, then routed and bundled, or just routed if the layout has nothing to do. */
function zoneSystem(doc: DiagramDoc): DiagramDoc {
	const laid = autoLayout(doc, { template: true });
	if (laid === doc) return routeSystem(doc);
	let current = laid;
	for (const group of acBundleGroups(laid, true)) current = bundleAlongSharedRun(current, group)?.doc ?? current;
	return tieWires(current, fuseWayGroups(current));
}

/** A charger with an output range is set to the system it charges. */
function matchChargerVoltage(nodes: DiagramNode[], ids: Record<string, string>, systemVoltage: number): DiagramNode[] {
	return nodes.map((node) => {
		if (node.id !== ids['mppt']) return node;
		const low = node.modelProperties?.find((property) => property.id === 'dc-output-voltage-min');
		const high = node.modelProperties?.find((property) => property.id === 'dc-output-voltage-max');
		const min = Number.parseFloat(low?.value ?? '');
		const max = Number.parseFloat(high?.value ?? '');
		if (!low || !Number.isFinite(min) || !Number.isFinite(max) || min >= systemVoltage || max < systemVoltage) return node;
		return { ...node, modelProperties: node.modelProperties?.map((property) => (property === low ? { ...property, value: `${systemVoltage} V` } : property)) };
	});
}

const HYBRID_BOARDS: Record<number, Record<string, string>> = {
	120: { shoreConsumerUnit: 'Main panel', acConsumerUnit: 'Critical loads panel' },
	230: { shoreConsumerUnit: 'Main distribution board', acConsumerUnit: 'Backup distribution board' }
};

/** A home's boards go by their names in that home, not a van's. */
function nameHybridBoards(nodes: DiagramNode[], ids: Record<string, string>, acVoltage: number): DiagramNode[] {
	const names = new Map(Object.entries(HYBRID_BOARDS[acVoltage] ?? {}).map(([role, label]) => [ids[role], label]));
	return nodes.map((node) => {
		const label = names.get(node.id);
		return label ? { ...node, label } : node;
	});
}

export interface GeneratedSystem {
	doc: DiagramDoc;
	headline: string;
	advisories: string[];
	plan: DesignPlan;
	/** Each plan instance's main node. */
	ids: Record<string, string>;
}

function buildDesignInput(spec: SystemSpec, acVoltage: number, data: DesignData, dcLoads: EngineLoad[] = [], acLoads: EngineLoad[] = []) {
	return {
		spec: {
			systemVoltage: spec.systemVoltage,
			battery: { chemistry: spec.chemistry, capacityAh: spec.capacityAh },
			...(spec.inverterW ? { inverterW: spec.inverterW } : {}),
			...(spec.solarW ? { solarW: spec.solarW } : {}),
			alternator: spec.alternator,
			shore: spec.shore,
			loads: spec.loads,
			...(dcLoads.length > 0 ? { dcLoads } : {}),
			...(acLoads.length > 0 ? { acLoads } : {}),
			...(spec.monitoring === undefined ? {} : { monitoring: spec.monitoring }),
			acVoltage,
			...(spec.dcdcA === undefined ? {} : { dcdcA: spec.dcdcA }),
			...(spec.chargerA === undefined ? {} : { chargerA: spec.chargerA }),
			...(spec.pins && Object.keys(spec.pins).length > 0 ? { pins: spec.pins } : {}),
			...(spec.dcSpare === false ? { dcSpare: false } : {})
		},
		candidates: data.candidates,
		parts: data.parts
	};
}

type CandidateLists = Record<string, { componentId: string; modelId?: string; wide?: boolean }[]>;

/** The engine picks from its candidates, so a part chosen from the wider list has to be among them. */
function withPinnedCandidates(data: DesignData, wide: DesignData, pins: NonNullable<SystemSpec['pins']>): DesignData {
	const pinned = new Set(Object.values(pins).map((part) => part.componentId));
	const lists = data.candidates as CandidateLists;
	const merged: CandidateLists = { ...lists };
	for (const [key, list] of Object.entries(wide.candidates as CandidateLists)) {
		const have = new Set((merged[key] ?? []).map((part) => `${part.componentId}/${part.modelId}`));
		// `wide` marks a part as listed only, so without taking it off the engine won't fit it.
		const added = list.filter((part) => pinned.has(part.componentId) && !have.has(`${part.componentId}/${part.modelId}`)).map(({ wide: _wide, ...part }) => part);
		if (added.length > 0) merged[key] = [...(merged[key] ?? []), ...added];
	}
	return { ...data, candidates: merged };
}

/** The engine's requests for a spec's named loads, with each part's catalogue figures. */
async function namedLoads(spec: SystemSpec, source: GeneratorSource): Promise<{ dcLoads: EngineLoad[]; acLoads: EngineLoad[] }> {
	const named: LoadRequest[] = [...(spec.dcLoads ?? []), ...(spec.acLoads ?? [])];
	if (named.length === 0) return { dcLoads: [], acLoads: [] };
	const palette = new Map((await source.loadPalette()).map((entry) => [entry.id, entry]));
	const libraries = new Map<string, ComponentLibrary>();
	await Promise.all(
		[...new Set(named.map((load) => load.componentId))].map(async (componentId) => {
			if (palette.get(componentId)?.hasModels) libraries.set(componentId, await source.loadLibrary(componentId));
		})
	);
	const dc = loadRequests(spec.dcLoads ?? [], 'dc', palette, libraries);
	if (!dc.ok) throw new Error(dc.error);
	const ac = loadRequests(spec.acLoads ?? [], 'ac', palette, libraries);
	if (!ac.ok) throw new Error(ac.error);
	return { dcLoads: dc.requests, acLoads: ac.requests };
}

async function designInput(spec: SystemSpec, source: GeneratorSource) {
	const acVoltage = spec.acVoltage ?? tables.standards[spec.standard].defaultAcVoltage;
	const { dcLoads, acLoads } = await namedLoads(spec, source);
	const data = listForBuild(await source.loadDesignData(spec.brand, spec.chemistry, acVoltage, spec.systemVoltage), spec, acVoltage);
	const hasPins = !!spec.pins && Object.keys(spec.pins).length > 0;
	if (!hasPins || !source.loadWideDesignData) return buildDesignInput(spec, acVoltage, data, dcLoads, acLoads);
	const wide = listForBuild(await source.loadWideDesignData(spec.brand, spec.chemistry, acVoltage, spec.systemVoltage), spec, acVoltage);
	return buildDesignInput(spec, acVoltage, withPinnedCandidates(data, wide, spec.pins as NonNullable<SystemSpec['pins']>), dcLoads, acLoads);
}

/** The parts that could fill each role of this system by hand: every brand that suits it. */
export async function listPartAlternatives(spec: SystemSpec, source: GeneratorSource = browserSource): Promise<PartAlternatives> {
	const acVoltage = spec.acVoltage ?? tables.standards[spec.standard].defaultAcVoltage;
	const load = source.loadWideDesignData ?? source.loadDesignData;
	const { dcLoads, acLoads } = await namedLoads(spec, source);
	const data = listForBuild(await load(spec.brand, spec.chemistry, acVoltage, spec.systemVoltage), spec, acVoltage);
	return designAlternatives<PartAlternatives>(buildDesignInput(spec, acVoltage, data, dcLoads, acLoads));
}

/** The catalogue records for a set of parts, read from wherever this source keeps them. */
async function partsCatalogueFor(componentIds: Iterable<string>, source: GeneratorSource): Promise<PartsCatalogue & { order: Map<string, number> }> {
	const palette = await source.loadPalette();
	const entries = new Map(palette.map((entry) => [entry.id, entry]));
	const libraries = new Map<string, ComponentLibrary>();
	await Promise.all(
		[...new Set(componentIds)].map(async (componentId) => {
			if (entries.get(componentId)?.hasModels) libraries.set(componentId, await source.loadLibrary(componentId));
		})
	);
	return { entry: (id) => entries.get(id), library: (id) => libraries.get(id), order: new Map(palette.map((entry, index) => [entry.id, index])) };
}

export interface PartChoices {
	fitted: FittedPart[];
	entries: PartEntries;
	catalogue: PartsCatalogue;
	order: Map<string, number>;
	/** The engine reports a fitted battery that already shows its charge, so no monitor is needed. */
	monitoringBuiltIn: boolean;
}

/** Everything the chooser shows for a system: what it fits, and what else would do. */
export async function listPartChoices(spec: SystemSpec, source: GeneratorSource = browserSource): Promise<PartChoices> {
	const plan = designSystem<DesignPlan>(await designInput(spec, source));
	const acVoltage = spec.acVoltage ?? tables.standards[spec.standard].defaultAcVoltage;
	const alternatives = await listPartAlternatives(spec, source);
	const ids = [...Object.values(alternatives).flat().map((part) => part.componentId), ...plan.netlist.instances.map((instance) => instance.componentId), ...(plan.solar ? [plan.solar.array.componentId] : [])];
	const catalogue = await partsCatalogueFor(ids, source);
	const fitted = fittedParts(plan, catalogue);
	const base = listForBuild(await source.loadDesignData(spec.brand, spec.chemistry, acVoltage, spec.systemVoltage), spec, acVoltage);
	return { fitted, entries: partEntries(alternatives, base, catalogue, fitted), catalogue, order: catalogue.order, monitoringBuiltIn: plan.advisories.some((advisory) => advisory.code === 'monitoring-built-in') };
}

export async function generateSystem(
	spec: SystemSpec,
	source: GeneratorSource = browserSource,
	/** Lets a caller that already knows part of the answer put it in the plan before it's drawn. */
	adjustPlan?: (plan: DesignPlan) => DesignPlan,
	options: { zones?: boolean } = {}
): Promise<GeneratedSystem> {
	const designed = designSystem<DesignPlan>(await designInput(spec, source));
	const plan = adjustPlan ? adjustPlan(designed) : designed;

	const palette = new Map((await source.loadPalette()).map((entry) => [entry.id, entry]));
	const neededParts = new Set(plan.netlist.instances.map((instance) => instance.componentId));
	if (plan.solar) neededParts.add(plan.solar.array.componentId);
	for (const extra of ['mc4-connector-2to1', 'mc4-connector-4to1', 'inline-mc4-fuse', 'solar-combiner-box', 'din-rail-enclosure']) neededParts.add(extra);
	const libraries = new Map<string, ComponentLibrary>();
	await Promise.all(
		[...neededParts].map(async (componentId) => {
			if (palette.get(componentId)?.hasModels) libraries.set(componentId, await source.loadLibrary(componentId));
		})
	);
	const catalog: PartsCatalog = { palette, libraries };

	const system = materialisePlan(plan, catalog);
	const settings = { installationStandard: spec.standard };
	// Sizing twice, because isolators and busbars depend on the first round's fuses, and
	// their ratings can feed back into the second.
	const nodes = matchChargerVoltage(system.nodes.map((node) => (node.modelProperties ? { ...node, modelProperties: fillSchemaProperties(node.componentId, node.modelProperties) } : node)), system.ids, plan.spec.systemVoltage);
	const first = sizeSystem({ version: 1, nodes, wires: system.wires, settings });
	const matched = matchBusbarsToMainFuse(matchIsolatorsToFuses(first.doc, plan, system, catalog), system);
	const second = sizeSystem(matched);
	const fitted = fitConsumerUnits(matchInverterGroundToFeed(second.doc, system), plan, system.ids, palette);
	const placed = { ...fitted, nodes: layOut(fitted.nodes, system.groups, plan) };
	const laidOut = options.zones ? zoneSystem(placed) : routeSystem(placed);
	const named = spec.buildType === 'hybrid' ? nameHybridBoards(laidOut.nodes, system.ids, plan.spec.acVoltage) : laidOut.nodes;
	const finished = { ...laidOut, nodes: named, wires: assignCableTags(laidOut.wires) };

	return {
		doc: finished,
		headline: describePlan(plan),
		advisories: plan.advisories.map((advisory) => describeAdvisory(advisory, spec.brand)),
		plan,
		ids: system.ids
	};
}
