import type { CatalogModel, CatalogPort, PaletteEntry } from '@/modules/catalog';
import { BOARD_COMPONENT_ID, legacyBoardDevices } from './board';
import { bundleWires, connectWire, rerouteAround, routeNewWire } from '@/modules/engine';
import { connectionRefusal, type WirablePort } from './ports';
import { modelOnPlug } from './plug-halves';
import { findPort, wirePath } from './routing';
import type { DiagramDoc, DiagramNode, DiagramSettings, DiagramWire, Point } from './types';
import { createWireBend, setWireRoute, tidyAfterRemoval } from './wire-ops';

export const GRID_SIZE = 5;
const PLACEMENT_GAP = 40;
const PLACEMENT_STEP = 60;
const PLACEMENT_MAX_RINGS = 30;
const CABLE_TAG_PREFIX = 'C';

export const snapToGrid = (value: number): number => Math.round(value / GRID_SIZE) * GRID_SIZE;

export function createNode(entry: PaletteEntry, center: Point): DiagramNode {
	const node = nodeFromEntry(entry, center);
	return node.componentId === BOARD_COMPONENT_ID && node.data['consumerUnitDevices'] === undefined
		? { ...node, data: { ...node.data, consumerUnitDevices: legacyBoardDevices(node, [], [node]) } }
		: node;
}

function nodeFromEntry(entry: PaletteEntry, center: Point): DiagramNode {
	return {
		id: crypto.randomUUID(),
		componentId: entry.baseComponentId ?? entry.id,
		type: entry.type,
		label: entry.label,
		brand: entry.brand,
		hasModels: entry.hasModels,
		...((entry.category ?? entry.categories[0]) ? { category: entry.category ?? entry.categories[0] } : {}),
		...(entry.brandColor ? { brandColor: entry.brandColor } : {}),
		shape: entry.shape,
		x: snapToGrid(center.x - entry.width / 2),
		y: snapToGrid(center.y - entry.height / 2),
		width: entry.width,
		height: entry.height,
		ports: entry.ports.map((port) => ({ ...port })),
		data: { ...entry.data },
		...(entry.properties ? { modelProperties: entry.properties.map((property) => ({ ...property })) } : {}),
		...(entry.modelId ? { modelId: entry.modelId } : {}),
		...(entry.subtitle ? { subtitle: entry.subtitle } : {}),
		...(entry.price ? { price: entry.price } : {}),
		...(entry.fusePrice ? { fusePrice: entry.fusePrice } : {})
	};
}

const HASHED_ARTWORK = /-[0-9a-f]{8}$/;

/**
 * Diagrams saved before artwork files were named by content point at files that no longer
 * exist. Returns the same document when there's nothing to fix.
 */
export function refreshStaleArtwork(doc: DiagramDoc, palette: PaletteEntry[]): DiagramDoc {
	const stale = doc.nodes.filter((node) => node.shape && !HASHED_ARTWORK.test(node.shape));
	if (stale.length === 0) return doc;
	const parts = new Map(palette.map((entry) => [entry.id, entry]));
	return {
		...doc,
		nodes: doc.nodes.map((node) => {
			if (!stale.includes(node)) return node;
			const part = parts.get(node.componentId);
			return part ? { ...node, shape: part.shape } : node;
		})
	};
}

/** Finds the nearest position to a node's current one that doesn't overlap another node. */
export function placeWithoutOverlap(doc: DiagramDoc, node: DiagramNode): DiagramNode {
	const isFree = (x: number, y: number): boolean =>
		doc.nodes.every((other) => {
			return (
				x + node.width + PLACEMENT_GAP <= other.x ||
				x >= other.x + other.width + PLACEMENT_GAP ||
				y + node.height + PLACEMENT_GAP <= other.y ||
				y >= other.y + other.height + PLACEMENT_GAP
			);
		});
	for (let ring = 0; ring <= PLACEMENT_MAX_RINGS; ring++) {
		for (let row = -ring; row <= ring; row++) {
			for (let column = -ring; column <= ring; column++) {
				if (Math.max(Math.abs(row), Math.abs(column)) !== ring) continue;
				const x = snapToGrid(node.x + column * PLACEMENT_STEP);
				const y = snapToGrid(node.y + row * PLACEMENT_STEP);
				if (isFree(x, y)) return { ...node, x, y };
			}
		}
	}
	return node;
}

export function addNode(doc: DiagramDoc, node: DiagramNode): DiagramDoc {
	return { ...doc, nodes: [...doc.nodes, node] };
}

/**
 * Moves nodes and keeps their wires attached. A wire with both ends moving travels with
 * them; the engine reroutes the rest.
 */
export function moveNodes(doc: DiagramDoc, positions: Map<string, Point>): DiagramDoc {
	const deltas = new Map<string, Point>();
	const nodes = doc.nodes.map((node) => {
		const position = positions.get(node.id);
		if (!position) return node;
		deltas.set(node.id, { x: position.x - node.x, y: position.y - node.y });
		return { ...node, ...position };
	});
	const wires = doc.wires.map((wire) => {
		const source = deltas.get(wire.sourceNodeId);
		const target = deltas.get(wire.targetNodeId);
		if (!source || !target || source.x !== target.x || source.y !== target.y) return wire;
		return { ...wire, midpoints: wire.midpoints.map((point) => ({ x: point.x + source.x, y: point.y + source.y })) };
	});
	return rerouteAround({ ...doc, nodes, wires }, [...positions.keys()]);
}

/** Moves a diagram to a standard, whose own cable unit replaces any unit it was keeping. */
export function withStandard(doc: DiagramDoc, installationStandard: NonNullable<DiagramSettings['installationStandard']>): DiagramDoc {
	const { preferredUnit: _unit, ...settings } = doc.settings ?? {};
	return { ...doc, settings: { ...settings, installationStandard } };
}

export function updateNode(doc: DiagramDoc, nodeId: string, patch: Partial<DiagramNode>): DiagramDoc {
	return { ...doc, nodes: doc.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)) };
}

export function updateWire(doc: DiagramDoc, wireId: string, patch: Partial<DiagramWire>): DiagramDoc {
	return { ...doc, wires: doc.wires.map((wire) => (wire.id === wireId ? { ...wire, ...patch } : wire)) };
}

export function removeItems(doc: DiagramDoc, nodeIds: string[], wireIds: string[]): DiagramDoc {
	const removedNodes = new Set(nodeIds);
	const removedWires = new Set(wireIds);
	const isRemoved = (wire: DiagramWire): boolean =>
		removedWires.has(wire.id) || removedNodes.has(wire.sourceNodeId) || removedNodes.has(wire.targetNodeId);
	const next = {
		...doc,
		nodes: doc.nodes.filter((node) => !removedNodes.has(node.id)),
		wires: doc.wires.filter((wire) => !isRemoved(wire))
	};
	return tidyAfterRemoval(next, doc.wires.filter(isRemoved));
}

/** Gives every real cable a unique tag, keeping any already set. Bolted links aren't cables. */
export function assignCableTags(wires: DiagramWire[]): DiagramWire[] {
	const used = new Set(wires.flatMap((wire) => (wire.cableTag ? [wire.cableTag.trim().toLowerCase()] : [])));
	const pattern = new RegExp(`^${CABLE_TAG_PREFIX}(\\d+)$`, 'i');
	let next = Math.max(0, ...wires.map((wire) => Number(pattern.exec(wire.cableTag?.trim() ?? '')?.[1] ?? 0)));
	return wires.map((wire) => {
		if (wire.connectionType === 'direct' || wire.cableTag?.trim()) return wire;
		let tag: string;
		do {
			next += 1;
			tag = `${CABLE_TAG_PREFIX}${next}`;
		} while (used.has(tag.toLowerCase()));
		used.add(tag.toLowerCase());
		return { ...wire, cableTag: tag };
	});
}

export type ConnectResult =
	| { ok: true; doc: DiagramDoc; wire: DiagramWire; isParallel: boolean }
	| { ok: false; reason: string };

/**
 * Wires two ports, under the connection rules. Wiring a pair of terminals again adds a parallel
 * conductor, which keeps to the first one's route.
 */
export function connectPorts(
	doc: DiagramDoc,
	from: { nodeId: string; portId: string },
	to: { nodeId: string; portId: string }
): ConnectResult {
	const source = findPort(doc, from.nodeId, from.portId);
	const target = findPort(doc, to.nodeId, to.portId);
	if (!source || !target) return { ok: false, reason: 'That port no longer exists.' };
	if (from.nodeId === to.nodeId && from.portId === to.portId) return { ok: false, reason: 'A wire needs two different ports.' };
	const refusal = connectionRefusal(source.port as WirablePort, target.port as WirablePort, source.node, target.node);
	if (refusal) return { ok: false, reason: refusal };
	const existing = doc.wires.find((wire) => {
		const forward =
			wire.sourceNodeId === from.nodeId &&
			wire.sourcePortId === from.portId &&
			wire.targetNodeId === to.nodeId &&
			wire.targetPortId === to.portId;
		const backward =
			wire.sourceNodeId === to.nodeId &&
			wire.sourcePortId === to.portId &&
			wire.targetNodeId === from.nodeId &&
			wire.targetPortId === from.portId;
		return forward || backward;
	});
	const unrouted: DiagramWire = {
		id: crypto.randomUUID(),
		sourceNodeId: from.nodeId,
		sourcePortId: from.portId,
		targetNodeId: to.nodeId,
		targetPortId: to.portId,
		midpoints: [],
		routingMode: 'auto'
	};
	if (existing) {
		const parallelGroupId = existing.parallelGroupId ?? crypto.randomUUID();
		const grouped = doc.wires.map((wire) => {
			const isMember = wire.id === existing.id || (existing.parallelGroupId != null && wire.parallelGroupId === existing.parallelGroupId);
			if (!isMember) return wire;
			const { parallelCount: _count, ...rest } = wire;
			return { ...rest, parallelGroupId };
		});
		const midpoints = existing.sourceNodeId === from.nodeId && existing.sourcePortId === from.portId ? existing.midpoints : [...existing.midpoints].reverse();
		const added: DiagramWire = { ...unrouted, parallelGroupId, midpoints: midpoints.map((point) => ({ ...point })), routingMode: existing.routingMode };
		const wires = assignCableTags([...grouped, added]);
		return { ok: true, isParallel: true, wire: wires[wires.length - 1] as DiagramWire, doc: { ...doc, wires } };
	}
	const wires = assignCableTags(connectWire(doc, unrouted).wires);
	const wire = wires[wires.length - 1] as DiagramWire;
	return { ok: true, isParallel: false, wire, doc: { ...doc, wires } };
}

const ORIENTATION_KEYS = ['rotation', 'flipHorizontal', 'flipVertical'] as const;

/**
 * A node with a catalog model applied: its drawing, size, properties and data. Ports that
 * still exist keep their ids so their wires survive.
 */
export function withModel(node: DiagramNode, model: CatalogModel, current?: CatalogModel): DiagramNode {
	const { resolved } = model;
	if (!resolved) return { ...node, modelId: model.id, subtitle: model.subtitle ?? model.name };
	const unclaimed = [...node.ports];
	const ports: CatalogPort[] = resolved.ports.map((port, index) => {
		const match = unclaimed.findIndex((existing) => existing.type === port.type && existing.side === port.side);
		const fallback = match >= 0 ? match : unclaimed.findIndex((existing) => existing.type === port.type);
		const reused = fallback >= 0 ? unclaimed.splice(fallback, 1)[0] : undefined;
		return { ...port, id: reused?.id ?? `${model.id}-${index}` };
	});
	const { price: _price, fusePrice: _fusePrice, ...base } = node;
	const orientation = Object.fromEntries(
		ORIENTATION_KEYS.flatMap((key) => (node.data[key] !== undefined ? [[key, node.data[key]]] : []))
	);
	const { rating: _rating, modelWarning: _warning, ...kept } = node.data;
	const taken = new Set(resolved.properties.map((property) => property.id));
	const added = (node.modelProperties ?? []).filter((property) => property.isDefault === false && !taken.has(property.id));
	// A part resized by hand keeps that scale on the new model.
	const scale = (size: number, was: number | undefined, nominal: number): number => (was ? (size * nominal) / was : nominal);
	return {
		...base,
		...(resolved.price ? { price: resolved.price } : {}),
		...(resolved.fusePrice ? { fusePrice: resolved.fusePrice } : {}),
		modelId: model.id,
		subtitle: model.subtitle ?? model.name,
		shape: resolved.shape,
		width: scale(node.width, current?.resolved?.width, resolved.width),
		height: scale(node.height, current?.resolved?.height, resolved.height),
		ports,
		modelProperties: [...resolved.properties.map((property) => ({ ...property })), ...added],
		data: { ...kept, ...resolved.data, ...orientation }
	};
}

/** Applies a model to a node in a diagram. Wires on ports the model doesn't have are removed. */
export function applyModel(doc: DiagramDoc, nodeId: string, model: CatalogModel, current?: CatalogModel): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return doc;
	const plug = modelOnPlug(doc, node, (half) => withModel(half, model, current), model.id);
	if (plug) return rerouteAround(plug.doc, plug.changedIds);
	const updated = withModel(node, model, current);
	const portIds = new Set(updated.ports.map((port) => port.id));
	return rerouteAround(
		{
			...doc,
			nodes: doc.nodes.map((candidate) => (candidate.id === nodeId ? updated : candidate)),
			wires: doc.wires.filter((wire) => {
				return (
					(wire.sourceNodeId !== nodeId || portIds.has(wire.sourcePortId)) &&
					(wire.targetNodeId !== nodeId || portIds.has(wire.targetPortId))
				);
			})
		},
		[nodeId]
	);
}

function spreadPorts(ports: CatalogPort[], side: CatalogPort['side']): CatalogPort[] {
	const onSide = ports.filter((port) => port.side === side);
	return ports.map((port) => {
		const index = onSide.indexOf(port);
		return index < 0 ? port : { ...port, offset: (index + 1) / (onSide.length + 1) };
	});
}

export function addNodePort(doc: DiagramDoc, nodeId: string, type: string, side: CatalogPort['side']): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return doc;
	const port: CatalogPort = { id: crypto.randomUUID(), type, side, offset: 0.5 };
	const updated = { ...node, ports: spreadPorts([...node.ports, port], side) };
	return rerouteAround(updateNode(doc, nodeId, updated), [nodeId]);
}

export function removeNodePort(doc: DiagramDoc, nodeId: string, portId: string): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	const port = node?.ports.find((candidate) => candidate.id === portId);
	if (!node || !port) return doc;
	const ports = spreadPorts(node.ports.filter((candidate) => candidate.id !== portId), port.side);
	const wires = doc.wires.filter((wire) => {
		const onSource = wire.sourceNodeId === nodeId && wire.sourcePortId === portId;
		const onTarget = wire.targetNodeId === nodeId && wire.targetPortId === portId;
		return !onSource && !onTarget;
	});
	return rerouteAround({ ...updateNode(doc, nodeId, { ports }), wires }, [nodeId]);
}

/** A palette entry from a part on the canvas, so it can be reused from "My parts". */
export function toSavedPart(node: DiagramNode, name: string = node.label): PaletteEntry {
	// Where this copy sits, and what's only true of it, doesn't belong in the saved part.
	const { locked: _locked, groupId: _groupId, zIndex: _zIndex, attachedToId: _attachedToId, rotation: _rotation, flipHorizontal: _flipH, flipVertical: _flipV, ...data } = node.data;
	return {
		id: `my-part-${crypto.randomUUID()}`,
		baseComponentId: node.componentId,
		type: node.type,
		label: name,
		brand: 'my parts',
		hasModels: false,
		categories: ['my-parts'],
		shape: node.shape,
		width: node.width,
		height: node.height,
		ports: node.ports.map((port) => ({ ...port })),
		data,
		...(node.modelProperties ? { properties: node.modelProperties.map(({ calculationInfo: _calculationInfo, ...property }) => property) } : {})
	};
}

export interface WireHandle {
	/** Index of the segment's first point in the wire's path. */
	index: number;
	x: number;
	y: number;
	orientation: 'horizontal' | 'vertical';
}

const MIN_DRAGGABLE_SEGMENT = 15;

/** The stretches of a wire that can be dragged. The stubs leaving each port can't be. */
export function wireHandles(points: Point[]): WireHandle[] {
	const handles: WireHandle[] = [];
	for (let index = 1; index < points.length - 2; index++) {
		const start = points[index] as Point;
		const end = points[index + 1] as Point;
		const spanX = Math.abs(end.x - start.x);
		const spanY = Math.abs(end.y - start.y);
		if (Math.max(spanX, spanY) <= MIN_DRAGGABLE_SEGMENT) continue;
		handles.push({
			index,
			x: (start.x + end.x) / 2,
			y: (start.y + end.y) / 2,
			orientation: spanX >= spanY ? 'horizontal' : 'vertical'
		});
	}
	return handles;
}

/** Slides one stretch of a wire sideways, which pins the wire's route until it's reset. */
export function moveWireSegment(doc: DiagramDoc, wireId: string, handle: WireHandle, position: number): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	const path = wire && wirePath(doc, wire);
	if (!path) return doc;
	const value = snapToGrid(position);
	const moved = path.map((point, index) => {
		if (index !== handle.index && index !== handle.index + 1) return point;
		return handle.orientation === 'horizontal' ? { ...point, y: value } : { ...point, x: value };
	});
	return setWireRoute(doc, wireId, moved.slice(1, -1), 'manual');
}

/** Hands a wire's route back to the engine. */
export function resetWireRoute(doc: DiagramDoc, wireId: string): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return doc;
	const others = { ...doc, wires: doc.wires.filter((candidate) => candidate.id !== wireId) };
	return updateWire(doc, wireId, { midpoints: routeNewWire(others, wire), routingMode: 'auto' });
}

/** Adds a step to a wire at the point closest to `at`, which pins its route. Null means the point isn't on the wire. */
export function addWireBend(doc: DiagramDoc, wireId: string, at: Point): DiagramDoc | null {
	return createWireBend(doc, wireId, at);
}

/** Moves one port to another spot on its node's outline, and reroutes what's wired to it. */
export function movePort(doc: DiagramDoc, nodeId: string, portId: string, placement: Pick<CatalogPort, 'side' | 'offset'>): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return doc;
	const ports = node.ports.map((port) => {
		if (port.id !== portId) return port;
		const { local: _local, ...rest } = port;
		return { ...rest, ...placement };
	});
	return rerouteAround(updateNode(doc, nodeId, { ports }), [nodeId]);
}

/** Wires running between the same two parts, which can be bundled into one run. */
export function parallelWires(doc: DiagramDoc, wire: DiagramWire): DiagramWire[] {
	const ends = new Set([wire.sourceNodeId, wire.targetNodeId]);
	return doc.wires.filter(
		(candidate) => !candidate.bundleId && ends.has(candidate.sourceNodeId) && ends.has(candidate.targetNodeId)
	);
}

export function bundleParallelWires(doc: DiagramDoc, wire: DiagramWire): DiagramDoc | null {
	return bundleWires(doc, parallelWires(doc, wire).map((member) => member.id));
}

export function unbundle(doc: DiagramDoc, bundleId: string): DiagramDoc {
	const separated: DiagramDoc = {
		...doc,
		wires: doc.wires.map((wire) => {
			if (wire.bundleId !== bundleId) return wire;
			const { bundleId: _bundleId, bundleOrder: _bundleOrder, bundleSpec: _bundleSpec, ...rest } = wire;
			return { ...rest, midpoints: [] };
		})
	};
	return separated.wires.reduce((current, wire) => {
		if (wire.midpoints.length > 0) return current;
		return resetWireRoute(current, wire.id);
	}, separated);
}

