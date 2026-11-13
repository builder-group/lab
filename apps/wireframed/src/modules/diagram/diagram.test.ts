import { describe, expect, it } from 'vitest';
import type { CatalogModel, PaletteEntry } from '@/modules/catalog';
import { duplicateNodes } from './arrange';
import { commit, commitGesture, createHistory, preview, redo, undo } from './history';
import {
	addNode,
	applyModel,
	connectPorts,
	createNode,
	placeWithoutOverlap,
	refreshStaleArtwork,
	removeItems,
	updateNode
} from './operations';
import { canConnectPortTypes } from './ports';
import { migrateDoc, parseDiagramFile } from './storage';
import { EMPTY_DOC, type DiagramDoc } from './types';

function entry(id: string, type: string, overrides: Partial<PaletteEntry> = {}): PaletteEntry {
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
			{ id: 'p0', type: 'DC+', side: 'right', offset: 0.25 },
			{ id: 'p1', type: 'DC-', side: 'right', offset: 0.75 }
		],
		data: {},
		...overrides
	};
}

function twoNodes(): { doc: DiagramDoc; a: string; b: string } {
	const a = createNode(entry('battery', 'battery', { data: { 'system-voltage': 12 } }), { x: 0, y: 0 });
	const b = createNode(entry('load', 'appliance', { data: { 'system-voltage': 12 } }), { x: 400, y: 0 });
	return { doc: addNode(addNode(EMPTY_DOC, a), b), a: a.id, b: b.id };
}

describe('port compatibility', () => {
	it('rejects opposite polarities and mixed AC/DC', () => {
		expect(canConnectPortTypes('DC+', 'DC-')).toBe(false);
		expect(canConnectPortTypes('DC+', 'L')).toBe(false);
	});

	it('accepts matching conductors in either order', () => {
		expect(canConnectPortTypes('DC+', 'DC+')).toBe(true);
		expect(canConnectPortTypes('GND', 'DC-')).toBe(true);
		expect(canConnectPortTypes('DC-', 'GND')).toBe(true);
		expect(canConnectPortTypes('OPEN', 'N')).toBe(true);
	});
});

describe('connectPorts', () => {
	it('adds a wire between compatible ports', () => {
		const { doc, a, b } = twoNodes();
		const result = connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p0' });
		expect(result.ok && result.doc.wires).toHaveLength(1);
	});

	it('refuses incompatible and self connections, and makes a repeat connection a parallel conductor', () => {
		const { doc, a, b } = twoNodes();
		expect(connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p1' }).ok).toBe(false);
		expect(connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: a, portId: 'p0' }).ok).toBe(false);
		const first = connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p0' });
		if (!first.ok) throw new Error(first.reason);
		const repeat = connectPorts(first.doc, { nodeId: b, portId: 'p0' }, { nodeId: a, portId: 'p0' });
		if (!repeat.ok) throw new Error(repeat.reason);
		expect(repeat.isParallel).toBe(true);
		expect(repeat.doc.wires).toHaveLength(2);
		expect(new Set(repeat.doc.wires.map((wire) => wire.parallelGroupId)).size).toBe(1);
	});
});

describe('removeItems and duplicateNodes', () => {
	it('removes the wires of a removed node', () => {
		const { doc, a, b } = twoNodes();
		const result = connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p0' });
		if (!result.ok) throw new Error(result.reason);
		const after = removeItems(result.doc, [a], []);
		expect(after.nodes).toHaveLength(1);
		expect(after.wires).toHaveLength(0);
	});

	it('copies wires only when both ends are duplicated', () => {
		const { doc, a, b } = twoNodes();
		const result = connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p0' });
		if (!result.ok) throw new Error(result.reason);
		expect(duplicateNodes(result.doc, [a]).doc.wires).toHaveLength(1);
		expect(duplicateNodes(result.doc, [a, b]).doc.wires).toHaveLength(2);
	});
});

describe('applyModel', () => {
	const model: CatalogModel = {
		id: 'm1',
		name: 'Model One',
		properties: [],
		resolved: {
			shape: 'model-art',
			width: 120,
			height: 80,
			ports: [{ id: 'p0', type: 'DC+', side: 'right', offset: 0.5 }],
			properties: [{ id: 'capacity', name: 'Capacity', value: '50 Ah', visible: true }],
			data: { capacity: 50 }
		}
	};

	it('takes the drawing, size and properties from the model', () => {
		const { doc, a } = twoNodes();
		const changed = applyModel(doc, a, model).nodes.find((node) => node.id === a);
		expect(changed).toMatchObject({ shape: 'model-art', width: 120, height: 80, modelId: 'm1' });
		expect(changed?.modelProperties?.[0]?.value).toBe('50 Ah');
	});

	it('keeps a part turned when its model changes', () => {
		const { doc, a } = twoNodes();
		const turned = updateNode(doc, a, { data: { rotation: 90 } });
		expect(applyModel(turned, a, model).nodes.find((node) => node.id === a)?.data['rotation']).toBe(90);
	});

	it('keeps wires on surviving ports and drops wires on removed ports', () => {
		const { doc, a, b } = twoNodes();
		const positive = connectPorts(doc, { nodeId: a, portId: 'p0' }, { nodeId: b, portId: 'p0' });
		if (!positive.ok) throw new Error(positive.reason);
		const negative = connectPorts(positive.doc, { nodeId: a, portId: 'p1' }, { nodeId: b, portId: 'p1' });
		if (!negative.ok) throw new Error(negative.reason);
		const after = applyModel(negative.doc, a, model);
		const changed = after.nodes.find((node) => node.id === a);
		expect(changed?.label).toBe('battery');
		expect(changed?.subtitle).toBe('Model One');
		expect(after.wires.map((wire) => wire.id)).toEqual([positive.wire.id]);
	});
});

describe('placeWithoutOverlap', () => {
	it('keeps the requested position when it is free', () => {
		const node = createNode(entry('a', 'fuse'), { x: 0, y: 0 });
		expect(placeWithoutOverlap(EMPTY_DOC, node)).toEqual(node);
	});

	it('moves a node clear of every existing node', () => {
		let doc = EMPTY_DOC;
		for (let index = 0; index < 8; index++) {
			doc = addNode(doc, placeWithoutOverlap(doc, createNode(entry('a', 'fuse'), { x: 0, y: 0 })));
		}
		for (const [index, node] of doc.nodes.entries()) {
			for (const other of doc.nodes.slice(index + 1)) {
				const overlaps =
					node.x < other.x + other.width &&
					node.x + node.width > other.x &&
					node.y < other.y + other.height &&
					node.y + node.height > other.y;
				expect(overlaps).toBe(false);
			}
		}
	});
});

describe('history', () => {
	it('undoes and redoes commits', () => {
		const one = commit(createHistory(1), 2);
		expect(undo(one).present).toBe(1);
		expect(redo(undo(one)).present).toBe(2);
	});

	it('treats a previewed gesture as one undo step', () => {
		const start = createHistory(0);
		let history = preview(start, 1);
		history = preview(history, 2);
		history = commitGesture(history, start.present);
		expect(history.present).toBe(2);
		expect(undo(history).present).toBe(0);
		expect(redo(undo(history)).present).toBe(2);
	});

	it('records nothing for a gesture that changed nothing', () => {
		const start = createHistory(0);
		expect(commitGesture(start, start.present).past).toEqual([]);
	});

	it('clears redo after a new commit', () => {
		const history = commit(undo(commit(createHistory(1), 2)), 3);
		expect(redo(history).present).toBe(3);
		expect(history.future).toEqual([]);
	});
});

describe('refreshStaleArtwork', () => {
	const part = entry('lamp', 'appliance', { shape: 'lamp-1a2b3c4d' });

	it('points old artwork names at the current file', () => {
		const old = { ...createNode(part, { x: 0, y: 0 }), shape: 'lamp' };
		const fixed = refreshStaleArtwork(addNode(EMPTY_DOC, old), [part]);
		expect(fixed.nodes[0]?.shape).toBe('lamp-1a2b3c4d');
	});

	it('returns the same document when there is nothing to fix, so it adds no undo step', () => {
		const doc = addNode(EMPTY_DOC, createNode(part, { x: 0, y: 0 }));
		expect(refreshStaleArtwork(doc, [part])).toBe(doc);
	});
});

describe('migrateDoc', () => {
	const oldDismissals = ['V1-18|n1|', 'R-02|n2|', 'V1-02|n2|', 'MNEPV1-150|n3|'];
	const migratedDismissals = ['R-18|n1|', 'R-02|n2|', 'MNEPV1-150|n3|'];

	it('moves dismissals saved with the old rule id prefix to the new one', () => {
		expect(migrateDoc({ ...EMPTY_DOC, dismissedIssueKeys: oldDismissals }).dismissedIssueKeys).toEqual(migratedDismissals);
	});

	it('leaves a diagram with no dismissals without the field', () => {
		expect('dismissedIssueKeys' in migrateDoc(EMPTY_DOC)).toBe(false);
	});

	it('moves them in imported files too', () => {
		const file = JSON.stringify({ name: 'Old', doc: { ...EMPTY_DOC, dismissedIssueKeys: oldDismissals } });
		expect(parseDiagramFile(file).doc.dismissedIssueKeys).toEqual(migratedDismissals);
	});

	it('upgrades wires saved before the engine handled routing and sizing', () => {
		const old = {
			id: 'w',
			sourceNodeId: 'a',
			sourcePortId: 'p0',
			targetNodeId: 'b',
			targetPortId: 'p0',
			lengthM: 3,
			sizeMm2: 16,
			currentA: 40
		} as unknown as DiagramDoc['wires'][number];
		const [wire] = migrateDoc({ ...EMPTY_DOC, wires: [old] }).wires;
		expect(wire).toEqual({
			id: 'w',
			sourceNodeId: 'a',
			sourcePortId: 'p0',
			targetNodeId: 'b',
			targetPortId: 'p0',
			midpoints: [],
			routingMode: 'auto',
			wireLength: 3,
			wireSize: 16,
			wireSizeUnit: 'mm2',
			isAutoSized: false
		});
	});
});

describe('parseDiagramFile', () => {
	it('reads an exported diagram', () => {
		const parsed = parseDiagramFile(JSON.stringify({ name: 'Van', doc: EMPTY_DOC }));
		expect(parsed.name).toBe('Van');
		expect(parsed.doc.nodes).toEqual([]);
	});

	it('rejects other JSON files', () => {
		expect(() => parseDiagramFile('{"hello":1}')).toThrow("isn't a Wireframed diagram");
	});
});
