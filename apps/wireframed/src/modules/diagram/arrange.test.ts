import { describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import {
	drawOrder,
	duplicateNodes,
	expandGroups,
	flipNodes,
	groupMembers,
	groupNodes,
	isBackgroundNode,
	nodesAndWiresInBox,
	partsOf,
	pasteParts,
	reorderNode,
	resetLabels,
	rotateNodes,
	scaleNodes,
	setLocked,
	shiftNodes,
	ungroupNodes
} from './arrange';
import { parseParts, serializeParts } from './clipboard';
import { addNode, addWireBend, connectPorts, createNode, movePort } from './operations';
import { migrateDoc } from './storage';
import { EMPTY_DOC, type DiagramDoc, type DiagramNode } from './types';

function entry(id: string, type = 'load'): PaletteEntry {
	return {
		id,
		type,
		label: id,
		brand: 'generic',
		hasModels: false,
		categories: [],
		shape: null,
		width: 100,
		height: 100,
		ports: [
			{ id: 'p0', type: 'DC+', side: 'right', offset: 0.5 },
			{ id: 'p1', type: 'DC+', side: 'left', offset: 0.5 }
		],
		data: {}
	};
}

function placed(doc: DiagramDoc, id: string, x: number, y: number, type = 'load'): { doc: DiagramDoc; node: DiagramNode } {
	const node = createNode(entry(id, type), { x, y });
	return { doc: addNode(doc, node), node };
}

function threeNodes() {
	const first = placed(EMPTY_DOC, 'a', 50, 50);
	const second = placed(first.doc, 'b', 300, 50);
	const third = placed(second.doc, 'c', 550, 50);
	return { doc: third.doc, a: first.node.id, b: second.node.id, c: third.node.id };
}

function wired() {
	const { doc, a, b, c } = threeNodes();
	const result = connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p1' });
	if (!result.ok) throw new Error(result.reason);
	return { doc: result.doc, a, b, c, wire: result.wire };
}

const nodeById = (doc: DiagramDoc, id: string): DiagramNode => {
	const node = doc.nodes.find((candidate) => candidate.id === id);
	if (!node) throw new Error(`No node ${id}`);
	return node;
};

describe('groups', () => {
	it('needs two nodes, and a group of one is no group', () => {
		const { doc, a, b } = threeNodes();
		expect(groupNodes(doc, [a])).toBe(doc);
		const grouped = groupNodes(doc, [a, b]);
		const groupId = nodeById(grouped, a).data.groupId;
		expect(groupId).toBeTruthy();
		expect(groupMembers(grouped.nodes, groupId)).toEqual([a, b]);
		const shrunk = { ...grouped, nodes: grouped.nodes.filter((node) => node.id !== b) };
		expect(groupMembers(shrunk.nodes, groupId)).toEqual([]);
	});

	it('expands to whole groups, except one being edited', () => {
		const { doc, a, b, c } = threeNodes();
		const grouped = groupNodes(doc, [a, b]);
		expect(expandGroups(grouped.nodes, [a]).sort()).toEqual([a, b].sort());
		expect(expandGroups(grouped.nodes, [c])).toEqual([c]);
		expect(expandGroups(grouped.nodes, [a], nodeById(grouped, a).data.groupId)).toEqual([a]);
	});

	it('ungroups every member from any one of them', () => {
		const { doc, a, b } = threeNodes();
		const free = ungroupNodes(groupNodes(doc, [a, b]), [b]);
		expect(nodeById(free, a).data.groupId).toBeUndefined();
		expect(nodeById(free, b).data.groupId).toBeUndefined();
		expect(ungroupNodes(free, [a])).toBe(free);
	});
});

describe('locks', () => {
	it('toggles from the first node, so a mixed set ends up the same', () => {
		const { doc, a, b } = threeNodes();
		const one = setLocked(doc, [a], true);
		const toggled = setLocked(one, [a, b], 'toggle');
		expect(nodeById(toggled, a).data.locked).toBe(false);
		expect(nodeById(toggled, b).data.locked).toBe(false);
	});

	it('leaves locked nodes alone when rotating, flipping, scaling or nudging', () => {
		const { doc, a, b } = threeNodes();
		const locked = setLocked(doc, [a], true);
		const rotated = rotateNodes(locked, [a, b]);
		expect(nodeById(rotated, a).data.rotation).toBeUndefined();
		expect(nodeById(rotated, b).data.rotation).toBe(90);
		const flipped = flipNodes(locked, [a, b], 'horizontal');
		expect(nodeById(flipped, a).data.flipHorizontal).toBeUndefined();
		expect(nodeById(flipped, b).data.flipHorizontal).toBe(true);
		const scaled = scaleNodes(locked, [a, b], 1.1);
		expect(nodeById(scaled, a).width).toBe(100);
		expect(nodeById(scaled, b).width).toBe(110);
		const nudged = shiftNodes(locked, [a, b], 5, 0);
		expect(nodeById(nudged, a).x).toBe(nodeById(locked, a).x);
		expect(nodeById(nudged, b).x).toBe(nodeById(locked, b).x + 5);
	});

	it('gives back the same document when only locked nodes were targeted, so no undo step is added', () => {
		const { doc, a } = threeNodes();
		const locked = setLocked(doc, [a], true);
		expect(rotateNodes(locked, [a])).toBe(locked);
		expect(flipNodes(locked, [a], 'vertical')).toBe(locked);
		expect(scaleNodes(locked, [a], 1.1)).toBe(locked);
		expect(shiftNodes(locked, [a], 5, 5)).toBe(locked);
	});
});

describe('z-order', () => {
	it('moves to the front and back', () => {
		const { doc, a, b, c } = threeNodes();
		const front = reorderNode(doc, a, 'front');
		expect(front.nodes.map((node) => node.id)).toEqual([b, c, a]);
		expect(nodeById(front, a).data.zIndex).toBe(0);
		const back = reorderNode(doc, c, 'back');
		expect(back.nodes.map((node) => node.id)).toEqual([c, a, b]);
		expect(nodeById(back, c).data.zIndex).toBe(-1);
	});

	it('steps by swapping neighbours, and stops at the ends', () => {
		const { doc, a, b, c } = threeNodes();
		expect(reorderNode(doc, a, 'forward').nodes.map((node) => node.id)).toEqual([b, a, c]);
		expect(reorderNode(doc, c, 'backward').nodes.map((node) => node.id)).toEqual([a, c, b]);
		expect(reorderNode(doc, c, 'forward')).toBe(doc);
		expect(reorderNode(doc, a, 'backward')).toBe(doc);
	});

	it('draws lowest zIndex first and keeps zones behind the wires', () => {
		const { doc, a, b, c } = threeNodes();
		const back = reorderNode(doc, c, 'back');
		expect(drawOrder(back.nodes).map((node) => node.id)).toEqual([c, a, b]);
		const zone = placed(doc, 'zone', 0, 0, 'area').node;
		expect(isBackgroundNode(zone)).toBe(true);
		expect(isBackgroundNode(nodeById(back, c))).toBe(true);
		expect(isBackgroundNode(nodeById(back, a))).toBe(false);
		const shape = placed(doc, 'shape', 0, 0, 'rect').node;
		expect(isBackgroundNode(shape)).toBe(false);
		expect(isBackgroundNode({ ...shape, data: { locked: true } })).toBe(true);
	});
});

describe('duplicate', () => {
	it('offsets by 30, gives new ids throughout and keeps wires between copies', () => {
		const { doc, a, b, wire } = wired();
		const { doc: after, newNodeIds } = duplicateNodes(doc, [a, b]);
		expect(after.nodes).toHaveLength(5);
		const [copyA, copyB] = newNodeIds as [string, string];
		expect(nodeById(after, copyA).x).toBe(nodeById(doc, a).x + 30);
		expect(nodeById(after, copyA).y).toBe(nodeById(doc, a).y + 30);
		const copy = after.wires.find((candidate) => candidate.id !== wire.id);
		expect(copy?.sourceNodeId).toBe(copyA);
		expect(copy?.targetNodeId).toBe(copyB);
		const copiedPort = nodeById(after, copyA).ports[0]?.id;
		expect(copiedPort).not.toBe('p0');
		expect(copy?.sourcePortId).toBe(copiedPort);
		expect(copy?.cableTag).toBeTruthy();
		expect(copy?.cableTag).not.toBe(wire.cableTag);
	});

	it('takes the rest of a group along, in a new group of their own', () => {
		const { doc, a, b } = threeNodes();
		const grouped = groupNodes(doc, [a, b]);
		const { doc: after, newNodeIds } = duplicateNodes(grouped, [a]);
		expect(newNodeIds).toHaveLength(2);
		const newGroup = nodeById(after, newNodeIds[0] as string).data.groupId;
		expect(newGroup).toBeTruthy();
		expect(newGroup).not.toBe(nodeById(grouped, a).data.groupId);
		expect(nodeById(after, newNodeIds[1] as string).data.groupId).toBe(newGroup);
	});
});

describe('copy and paste', () => {
	it('round-trips through clipboard text, keeping only wires inside the copied set', () => {
		const { doc, a, b, c } = wired();
		const text = serializeParts(partsOf(doc, [a, b]));
		const parts = parseParts(text);
		expect(parts?.nodes).toHaveLength(2);
		expect(parts?.wires).toHaveLength(1);
		expect(partsOf(doc, [a, c]).wires).toHaveLength(0);
		expect(parseParts('hello')).toBeNull();
		expect(parseParts('{"kind":"other"}')).toBeNull();
		expect(parseParts(null)).toBeNull();
	});

	it('pastes into another diagram centred on the point, snapped to the grid, with new ids', () => {
		const { doc, a, b, wire } = wired();
		const parts = partsOf(doc, [a, b]);
		const { doc: after, newNodeIds } = pasteParts(EMPTY_DOC, parts, { x: 1003, y: 502 });
		expect(after.nodes).toHaveLength(2);
		expect(newNodeIds).not.toContain(a);
		const middle = (nodeById(doc, a).x + nodeById(doc, b).x) / 2;
		const pastedA = nodeById(after, newNodeIds[0] as string);
		expect(pastedA.x % 5).toBe(0);
		expect(pastedA.y % 5).toBe(0);
		expect(Math.abs(pastedA.x - (nodeById(doc, a).x + 1003 - middle))).toBeLessThanOrEqual(2.5);
		const [pastedWire] = after.wires;
		expect(pastedWire?.id).not.toBe(wire.id);
		expect(pastedWire?.sourceNodeId).toBe(pastedA.id);
		expect(pastedA.ports.map((port) => port.id)).toContain(pastedWire?.sourcePortId);
		expect(pastedWire?.cableTag).toBeTruthy();
	});

	it('gives pasted groups a fresh id and drops links to parts left behind', () => {
		const { doc, a, b } = threeNodes();
		const grouped = groupNodes(doc, [a, b]);
		const attached = { ...grouped, nodes: grouped.nodes.map((node) => (node.id === b ? { ...node, data: { ...node.data, attachedToId: 'gone' } } : node)) };
		const { doc: after, newNodeIds } = pasteParts(attached, partsOf(attached, [a, b]), { x: 0, y: 0 });
		const pasted = nodeById(after, newNodeIds[1] as string);
		expect(pasted.data.groupId).not.toBe(nodeById(grouped, a).data.groupId);
		expect(pasted.data['attachedToId']).toBeUndefined();
	});
});

describe('box selection', () => {
	it('takes in touched nodes, their groups, and wires it crosses', () => {
		const { doc, a, b, c, wire } = wired();
		const grouped = groupNodes(doc, [b, c]);
		const box = { x: nodeById(doc, a).x - 10, y: nodeById(doc, a).y - 10, width: 40, height: 40 };
		expect(nodesAndWiresInBox(grouped, box).nodeIds).toEqual([a]);
		const onGroup = { x: nodeById(doc, b).x + 10, y: nodeById(doc, b).y + 10, width: 10, height: 10 };
		const hits = nodesAndWiresInBox(grouped, onGroup);
		expect(hits.nodeIds.sort()).toEqual([b, c].sort());
		const middle = { x: nodeById(doc, a).x + 150, y: nodeById(doc, a).y - 200, width: 10, height: 600 };
		expect(nodesAndWiresInBox(doc, middle)).toEqual({ nodeIds: [], wireIds: [wire.id] });
	});
});

describe('labels, ports and bends', () => {
	it('resets a dragged label', () => {
		const { doc, a } = threeNodes();
		const moved = { ...doc, nodes: doc.nodes.map((node) => ({ ...node, data: { labelOffset: { x: 1, y: 2 }, labelPositionOverride: 'top' as const } })) };
		const reset = resetLabels(moved, [a]);
		expect(nodeById(reset, a).data.labelOffset).toBeUndefined();
		expect(nodeById(reset, a).data.labelPositionOverride).toBeUndefined();
	});

	it('moves a port and keeps its wire', () => {
		const { doc, a, wire } = wired();
		const moved = movePort(doc, a, 'p0', { side: 'top', offset: 0.25 });
		const port = nodeById(moved, a).ports.find((candidate) => candidate.id === 'p0');
		expect(port).toMatchObject({ side: 'top', offset: 0.25 });
		expect(moved.wires[0]?.id).toBe(wire.id);
	});

	it('adds a bend that pins the wire and stays orthogonal', () => {
		const { doc, a, wire } = wired();
		const node = nodeById(doc, a);
		const bent = addWireBend(doc, wire.id, { x: node.x + 180, y: node.y + 50 });
		expect(bent?.wires[0]?.routingMode).toBe('manual');
		expect(bent?.wires[0]?.midpoints.length).toBeGreaterThan(wire.midpoints.length);
		expect(addWireBend(doc, 'missing', { x: 0, y: 0 })).toBeNull();
	});
});

describe('migrateDoc', () => {
	it('leaves old nodes as they were and repairs mistyped state', () => {
		const { doc, a } = threeNodes();
		expect(nodeById(migrateDoc(doc), a).data).toEqual(nodeById(doc, a).data);
		const broken = {
			...doc,
			nodes: doc.nodes.map((node) => ({ ...node, data: { locked: 1, groupId: 3, zIndex: 'x', rotation: 45 } }))
		} as unknown as DiagramDoc;
		const repaired = nodeById(migrateDoc(broken), a);
		expect(repaired.data).toEqual({ locked: true, rotation: 45 });
	});
});
