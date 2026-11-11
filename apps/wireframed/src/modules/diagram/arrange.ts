import { rerouteAround } from '@/modules/engine';
import { clampNodeSize, nodeBounds, nodeTransform, rectsOverlap, segmentTouchesRect } from './geometry';
import { assignCableTags, GRID_SIZE, removeItems, snapToGrid } from './operations';
import { PANEL_ID, syncPanelTerminals } from './panel';
import { wirePath } from './routing';
import type { DiagramDoc, DiagramNode, DiagramWire, NodeData, Point, Rect } from './types';

export type FlipAxis = 'horizontal' | 'vertical';
export type ReorderMove = 'front' | 'back' | 'forward' | 'backward';

/** Nudges move by one grid step, or four with shift. */
export const NUDGE_STEP = GRID_SIZE;
export const NUDGE_LARGE_STEP = GRID_SIZE * 4;
/** What pressing the same key again within this long adds to, as one undo step. */
export const NUDGE_COALESCE_MS = 350;
export const DUPLICATE_OFFSET = 30;

export const isLocked = (node: DiagramNode): boolean => node.data.locked === true;

// Groups -----------------------------------------------------------------------

/** A group is real only while at least two nodes share it. */
export function groupMembers(nodes: DiagramNode[], groupId: string | undefined): string[] {
	if (!groupId) return [];
	const members = nodes.filter((node) => node.data.groupId === groupId).map((node) => node.id);
	return members.length >= 2 ? members : [];
}

/** Adds the rest of each node's group, leaving out one group being edited on its own. */
export function expandGroups(nodes: DiagramNode[], ids: string[], exceptGroupId?: string | null): string[] {
	const expanded = new Set(ids);
	const seen = new Set<string>();
	for (const id of ids) {
		const groupId = nodes.find((node) => node.id === id)?.data.groupId;
		if (!groupId || groupId === exceptGroupId || seen.has(groupId)) continue;
		seen.add(groupId);
		for (const member of groupMembers(nodes, groupId)) expanded.add(member);
	}
	return [...expanded];
}

export function groupNodes(doc: DiagramDoc, ids: string[]): DiagramDoc {
	const grouped = new Set(ids);
	if (grouped.size < 2) return doc;
	const groupId = crypto.randomUUID();
	return {
		...doc,
		nodes: doc.nodes.map((node) => (grouped.has(node.id) ? { ...node, data: { ...node.data, groupId } } : node))
	};
}

/** Dissolves every group these nodes belong to. */
export function ungroupNodes(doc: DiagramDoc, ids: string[]): DiagramDoc {
	const groups = new Set(doc.nodes.filter((node) => ids.includes(node.id) && node.data.groupId).map((node) => node.data.groupId));
	if (groups.size === 0) return doc;
	return {
		...doc,
		nodes: doc.nodes.map((node) => {
			if (!node.data.groupId || !groups.has(node.data.groupId)) return node;
			const { groupId: _groupId, ...data } = node.data;
			return { ...node, data };
		})
	};
}

// Locking ----------------------------------------------------------------------

/** Toggling takes its lead from the first of the nodes, so a mixed set all end up the same. */
export function setLocked(doc: DiagramDoc, ids: string[], locked: boolean | 'toggle'): DiagramDoc {
	const chosen = new Set(ids);
	if (chosen.size === 0) return doc;
	const next = locked === 'toggle' ? !doc.nodes.find((node) => chosen.has(node.id))?.data.locked : locked;
	return {
		...doc,
		nodes: doc.nodes.map((node) => (chosen.has(node.id) ? { ...node, data: { ...node.data, locked: next } } : node))
	};
}

// Z-order ----------------------------------------------------------------------

/** Moves a node in the stack. Front and back also set its zIndex; a step swaps it with a neighbour. */
export function reorderNode(doc: DiagramDoc, id: string, move: ReorderMove): DiagramDoc {
	const index = doc.nodes.findIndex((node) => node.id === id);
	const node = doc.nodes[index];
	if (!node) return doc;
	const others = doc.nodes.filter((candidate) => candidate.id !== id);
	if (move === 'front') return { ...doc, nodes: [...others, { ...node, data: { ...node.data, zIndex: 0 } }] };
	if (move === 'back') return { ...doc, nodes: [{ ...node, data: { ...node.data, zIndex: -1 } }, ...others] };
	const swapWith = move === 'forward' ? index + 1 : index - 1;
	const neighbour = doc.nodes[swapWith];
	if (!neighbour) return doc;
	const nodes = [...doc.nodes];
	nodes[index] = neighbour;
	nodes[swapWith] = node;
	return { ...doc, nodes };
}

/** Lowest zIndex first, with array order breaking ties. */
export function drawOrder(nodes: DiagramNode[]): DiagramNode[] {
	return nodes
		.map((node, index) => ({ node, index }))
		.sort((a, b) => (a.node.data.zIndex ?? 0) - (b.node.data.zIndex ?? 0) || a.index - b.index)
		.map(({ node }) => node);
}

const LOCKABLE_BACKDROPS = new Set(['rect', 'circle', 'triangle']);

/**
 * Zones, nodes sent to the back and locked shapes sit behind the wires, and so do boards and
 * enclosures, whose wiring runs across them, and any part with a terminal inside its outline.
 */
export function isBackgroundNode(node: DiagramNode): boolean {
	if ((node.data.zIndex ?? 0) < 0 || node.type === 'area') return true;
	if (node.componentId === PANEL_ID || node.componentId === 'din-rail-enclosure') return true;
	if (node.ports.some((port) => port.local && port.local.x > 0 && port.local.x < node.width && port.local.y > 0 && port.local.y < node.height)) return true;
	return isLocked(node) && LOCKABLE_BACKDROPS.has(node.type);
}

// Transforms --------------------------------------------------------------------

/** Turns parts on the spot. Locked ones stay as they are. */
export function rotateNodes(doc: DiagramDoc, nodeIds: string[], degrees = 90): DiagramDoc {
	const turned = doc.nodes.filter((node) => nodeIds.includes(node.id) && !isLocked(node)).map((node) => node.id);
	if (turned.length === 0) return doc;
	const nodes = doc.nodes.map((node) => {
		if (!turned.includes(node.id)) return node;
		const rotation = (((nodeTransform(node).rotation + degrees) % 360) + 360) % 360;
		return { ...node, data: { ...node.data, rotation } };
	});
	return rerouteAround({ ...doc, nodes }, turned);
}

export function setNodeRotation(doc: DiagramDoc, id: string, rotation: number): DiagramDoc {
	const nodes = doc.nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, rotation } } : node));
	return rerouteAround({ ...doc, nodes }, [id]);
}

export function flipNodes(doc: DiagramDoc, nodeIds: string[], axis: FlipAxis): DiagramDoc {
	const flipped = doc.nodes.filter((node) => nodeIds.includes(node.id) && !isLocked(node)).map((node) => node.id);
	if (flipped.length === 0) return doc;
	const key = axis === 'horizontal' ? 'flipHorizontal' : 'flipVertical';
	const nodes = doc.nodes.map((node) => {
		if (!flipped.includes(node.id)) return node;
		return { ...node, data: { ...node.data, [key]: node.data[key] !== true } };
	});
	return rerouteAround({ ...doc, nodes }, flipped);
}

/** Scales parts from their top-left corner, for the < and > keys. */
export function scaleNodes(doc: DiagramDoc, nodeIds: string[], factor: number): DiagramDoc {
	if (!Number.isFinite(factor) || factor <= 0) return doc;
	const scaled = doc.nodes.filter((node) => nodeIds.includes(node.id) && !isLocked(node)).map((node) => node.id);
	if (scaled.length === 0) return doc;
	const nodes = doc.nodes.map((node) => {
		if (!scaled.includes(node.id)) return node;
		return { ...node, width: clampNodeSize(node.width * factor), height: clampNodeSize(node.height * factor) };
	});
	return rerouteAround({ ...doc, nodes }, scaled);
}

export function resizeNode(doc: DiagramDoc, id: string, box: Rect): DiagramDoc {
	const nodes = doc.nodes.map((node) => (node.id === id ? syncPanelTerminals({ ...node, ...box }, doc.wires) : node));
	return rerouteAround({ ...doc, nodes }, [id]);
}

/** Shifts nodes without routing, so holding an arrow key stays quick. Locked ones stay put. */
export function shiftNodes(doc: DiagramDoc, nodeIds: string[], dx: number, dy: number): DiagramDoc {
	const moving = new Set(nodeIds);
	let moved = false;
	const nodes = doc.nodes.map((node) => {
		if (!moving.has(node.id) || isLocked(node)) return node;
		moved = true;
		return { ...node, x: node.x + dx, y: node.y + dy };
	});
	return moved ? { ...doc, nodes } : doc;
}

/** Forgets where a label was dragged to, so it goes back to its automatic place. */
export function resetLabels(doc: DiagramDoc, nodeIds: string[]): DiagramDoc {
	const chosen = new Set(nodeIds);
	if (chosen.size === 0) return doc;
	return {
		...doc,
		nodes: doc.nodes.map((node) => {
			if (!chosen.has(node.id)) return node;
			const { labelOffset: _offset, labelPositionOverride: _position, ...data } = node.data;
			return { ...node, data };
		})
	};
}

// Copies ------------------------------------------------------------------------

export interface CopiedParts {
	nodes: DiagramNode[];
	wires: DiagramWire[];
}

/** The nodes, plus only the wires with both ends among them. */
export function partsOf(doc: DiagramDoc, nodeIds: string[]): CopiedParts {
	const chosen = new Set(nodeIds);
	return {
		nodes: doc.nodes.filter((node) => chosen.has(node.id)),
		wires: doc.wires.filter((wire) => chosen.has(wire.sourceNodeId) && chosen.has(wire.targetNodeId))
	};
}

/** A board's slots on a copy: they name the copied loads, or nothing if the load stayed behind. */
function remapSlotLoads(data: NodeData, nodeIds: Map<string, string>): NodeData {
	const fuses = data['fuses'];
	if (!Array.isArray(fuses)) return data;
	return {
		...data,
		fuses: (fuses as Record<string, unknown>[]).map((slot) => {
			const { connectedNodeId, groupedNodeIds, ...rest } = slot;
			const connected = typeof connectedNodeId === 'string' ? nodeIds.get(connectedNodeId) : undefined;
			const grouped = Array.isArray(groupedNodeIds) ? (groupedNodeIds as string[]).flatMap((id) => nodeIds.get(id) ?? []) : [];
			return { ...rest, ...(connected ? { connectedNodeId: connected } : {}), ...(grouped.length > 0 ? { groupedNodeIds: grouped } : {}) };
		})
	};
}

/** Device tags have to stay unique, so a copy gets its own. */
function withoutRowTags(data: NodeData): NodeData {
	const overrides = data['scheduleRowOverrides'] as Record<string, Record<string, unknown>> | undefined;
	if (!overrides) return data;
	const { scheduleRowOverrides: _overrides, ...rest } = data;
	const kept = Object.entries(overrides).flatMap(([key, { tag: _tag, ...fields }]) => (Object.keys(fields).length > 0 ? [[key, fields] as const] : []));
	return kept.length > 0 ? { ...rest, scheduleRowOverrides: Object.fromEntries(kept) } : rest;
}

/** A bundle's line moves with its copy. What it was last drawn from names the original's wires, so it goes. */
function movedBundleSpec(spec: unknown, shift: Point): unknown {
	const { bakedKey: _bakedKey, spine, ...rest } = spec as { bakedKey?: string; spine?: Point[] };
	return { ...rest, ...(spine ? { spine: spine.map((point) => ({ ...point, x: point.x + shift.x, y: point.y + shift.y })) } : {}) };
}

function withNewIds(parts: CopiedParts, place: (node: DiagramNode) => Point, shift: Point, liveGroups: Set<string>): CopiedParts {
	const nodeIds = new Map<string, string>();
	const portIds = new Map<string, string>();
	const groupIds = new Map<string, string>();
	const nodes = parts.nodes.map((node) => {
		const id = crypto.randomUUID();
		nodeIds.set(node.id, id);
		const ports = node.ports.map((port) => {
			const portId = crypto.randomUUID();
			portIds.set(`${node.id}:${port.id}`, portId);
			return { ...port, id: portId };
		});
		const { groupId, ...data } = structuredClone(node.data);
		let newGroupId: string | undefined;
		if (groupId && liveGroups.has(groupId)) {
			newGroupId = groupIds.get(groupId) ?? crypto.randomUUID();
			groupIds.set(groupId, newGroupId);
		}
		return {
			...structuredClone(node),
			id,
			...place(node),
			ports,
			data: { ...data, ...(newGroupId ? { groupId: newGroupId } : {}) }
		};
	});
	const remapped = nodes.map((node) => {
		const data = withoutRowTags(remapSlotLoads(node.data, nodeIds));
		const attachedToId = data['attachedToId'];
		if (typeof attachedToId !== 'string') return { ...node, data };
		const { attachedToId: _attachedToId, ...rest } = data;
		const target = nodeIds.get(attachedToId);
		return { ...node, data: target ? { ...rest, attachedToId: target } : rest };
	});
	const parallelSizes = new Map<string, number>();
	for (const wire of parts.wires) {
		if (wire.parallelGroupId) parallelSizes.set(wire.parallelGroupId, (parallelSizes.get(wire.parallelGroupId) ?? 0) + 1);
	}
	const parallelIds = new Map<string, string>();
	const newParallelId = (groupId: string): string => {
		const id = parallelIds.get(groupId) ?? crypto.randomUUID();
		parallelIds.set(groupId, id);
		return id;
	};
	// Left in the original's bundle, moving a copy would drag the other's cables about. So a copy keeps
	// looking the same as its own bundle, once two or more of its wires came across.
	const bundleSizes = new Map<string, number>();
	for (const wire of parts.wires) {
		if (wire.bundleId && nodeIds.has(wire.sourceNodeId) && nodeIds.has(wire.targetNodeId)) bundleSizes.set(wire.bundleId, (bundleSizes.get(wire.bundleId) ?? 0) + 1);
	}
	const bundleIds = new Map<string, string>();
	const newBundleId = (bundleId: string): string => {
		const id = bundleIds.get(bundleId) ?? crypto.randomUUID();
		bundleIds.set(bundleId, id);
		return id;
	};
	const wires = parts.wires.flatMap((wire) => {
		const sourceNodeId = nodeIds.get(wire.sourceNodeId);
		const targetNodeId = nodeIds.get(wire.targetNodeId);
		if (!sourceNodeId || !targetNodeId) return [];
		const { cableTag: _cableTag, isAutoTagged: _isAutoTagged, bundleId, bundleOrder, bundleSpec, parallelGroupId, ...rest } = wire;
		const staysBundled = !!bundleId && (bundleSizes.get(bundleId) ?? 0) > 1;
		return [
			{
				...rest,
				...(staysBundled ? { bundleId: newBundleId(bundleId), ...(bundleOrder === undefined ? {} : { bundleOrder }), ...(bundleSpec === undefined ? {} : { bundleSpec: movedBundleSpec(bundleSpec, shift) }) } : {}),
				...(parallelGroupId && (parallelSizes.get(parallelGroupId) ?? 0) > 1 ? { parallelGroupId: newParallelId(parallelGroupId) } : {}),
				id: crypto.randomUUID(),
				sourceNodeId,
				targetNodeId,
				sourcePortId: portIds.get(`${wire.sourceNodeId}:${wire.sourcePortId}`) ?? wire.sourcePortId,
				targetPortId: portIds.get(`${wire.targetNodeId}:${wire.targetPortId}`) ?? wire.targetPortId,
				midpoints: wire.midpoints.map((point) => ({ x: point.x + shift.x, y: point.y + shift.y }))
			}
		];
	});
	return { nodes: remapped, wires };
}

/** Copies nodes (and their whole groups) next to the originals, with the wires between them. */
export function duplicateNodes(doc: DiagramDoc, nodeIds: string[], offset = DUPLICATE_OFFSET): { doc: DiagramDoc; newNodeIds: string[] } {
	const parts = partsOf(doc, expandGroups(doc.nodes, nodeIds));
	if (parts.nodes.length === 0) return { doc, newNodeIds: [] };
	const live = new Set(parts.nodes.flatMap((node) => (groupMembers(doc.nodes, node.data.groupId).length ? [node.data.groupId as string] : [])));
	const copies = withNewIds(parts, (node) => ({ x: node.x + offset, y: node.y + offset }), { x: offset, y: offset }, live);
	return {
		doc: { ...doc, nodes: [...doc.nodes, ...copies.nodes], wires: assignCableTags([...doc.wires, ...copies.wires]) },
		newNodeIds: copies.nodes.map((node) => node.id)
	};
}

/** Drops copied parts with their centre at a point, snapped to the grid. Every id is new, so nothing clashes. */
export function pasteParts(doc: DiagramDoc, parts: CopiedParts, center: Point): { doc: DiagramDoc; newNodeIds: string[] } {
	if (parts.nodes.length === 0) return { doc, newNodeIds: [] };
	const middle = {
		x: parts.nodes.reduce((sum, node) => sum + node.x, 0) / parts.nodes.length,
		y: parts.nodes.reduce((sum, node) => sum + node.y, 0) / parts.nodes.length
	};
	const shift = { x: center.x - middle.x, y: center.y - middle.y };
	const groups = new Set(parts.nodes.flatMap((node) => (node.data.groupId ? [node.data.groupId] : [])));
	const copies = withNewIds(
		parts,
		(node) => ({ x: snapToGrid(node.x + shift.x), y: snapToGrid(node.y + shift.y) }),
		shift,
		groups
	);
	return {
		doc: { ...doc, nodes: [...doc.nodes, ...copies.nodes], wires: assignCableTags([...doc.wires, ...copies.wires]) },
		newNodeIds: copies.nodes.map((node) => node.id)
	};
}

// Selecting ----------------------------------------------------------------------

export const BOX_SELECT_MIN = 5;

/** What a dragged box takes in: nodes it touches and their groups, then wires it crosses. */
export function nodesAndWiresInBox(doc: DiagramDoc, box: Rect): { nodeIds: string[]; wireIds: string[] } {
	const touched = doc.nodes.filter((node) => rectsOverlap(box, nodeBounds(node))).map((node) => node.id);
	const nodeIds = expandGroups(doc.nodes, touched);
	const inside = new Set(nodeIds);
	const wireIds = doc.wires
		.filter((wire) => {
			if (inside.has(wire.sourceNodeId) && inside.has(wire.targetNodeId)) return true;
			const path = wirePath(doc, wire);
			if (!path) return false;
			return path.some((point, index) => {
				const next = path[index + 1];
				return next !== undefined && segmentTouchesRect(point, next, box);
			});
		})
		.map((wire) => wire.id);
	return { nodeIds, wireIds };
}

export function removeSelection(doc: DiagramDoc, nodeIds: string[], wireIds: string[]): DiagramDoc {
	if (nodeIds.length === 0 && wireIds.length === 0) return doc;
	return removeItems(doc, nodeIds, wireIds);
}
