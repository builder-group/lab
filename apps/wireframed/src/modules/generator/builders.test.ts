import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { createNode, wirePath, type DiagramDoc, type DiagramNode } from '@/modules/diagram';
import { portAnchor, validateDiagram } from '@/modules/engine';
import {
	buildArray,
	buildBank,
	findArray,
	findBank,
	insertGroup,
	isBuildError,
	type ArrayOptions,
	type BankOptions,
	type BuiltGroup
} from './builders';
import { canAddDevice, coveredBoard, makeBoardDevice, wayNumbers, type BoardDeviceType } from './board';
import type { PartsCatalog } from './materialise';
import reference from './builder-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;

const palette = new Map(readJson<PaletteEntry[]>('data/palette.json').map((entry) => [entry.id, entry]));
const libraries = new Map<string, ComponentLibrary>();
for (const id of ['busbar', 'lithium-battery', 'agm-battery', 'monocrystalline-panel']) {
	libraries.set(id, readJson<ComponentLibrary>(`data/models/${id}.json`));
}
const catalog: PartsCatalog = { palette, libraries };
const anchor = { x: 100, y: 200 };

const entryOf = (id: string): PaletteEntry => {
	const entry = palette.get(id);
	if (!entry) throw new Error(id);
	return entry;
};

function compare(built: BuiltGroup, expected: { nodes: { componentId: string; label: string; x: number; y: number; width: number; height: number; rotation: number; polarity?: string; seriesAllowed?: boolean; ports: { type: string; side?: string; role?: string; marking?: string }[] }[]; wires: number[][]; takeoff?: { pos: number[]; neg: number[] } | null; bounds: { x: number; y: number; width: number; height: number } }) {
	expect(built.nodes.map((node) => node.componentId)).toEqual(expected.nodes.map((node) => node.componentId));
	for (const [index, want] of expected.nodes.entries()) {
		const node = built.nodes[index] as DiagramNode;
		// The recorded sizes keep fractions of a pixel that the catalogue rounds.
		expect(Math.abs(node.x - want.x), `x of ${index}`).toBeLessThanOrEqual(5);
		expect(Math.abs(node.y - want.y), `y of ${index}`).toBeLessThanOrEqual(5);
		expect(Math.abs(node.width - want.width), `width of ${index}`).toBeLessThanOrEqual(1);
		expect(Math.abs(node.height - want.height), `height of ${index}`).toBeLessThanOrEqual(1);
		expect(node.label).toBe(want.label);
		expect(node.data.rotation ?? 0).toBe(want.rotation);
		if (want.polarity) expect(node.data['polarity']).toBe(want.polarity);
		if (want.seriesAllowed) expect(node.data['seriesAllowed']).toBe(true);
		expect(node.ports.map((port) => [port.type, port.side, port.marking ?? null])).toEqual(want.ports.map((port) => [port.type, port.side, port.marking ?? null]));
	}
	const indexOf = new Map(built.nodes.map((node, index) => [node.id, index]));
	const portIndex = (nodeId: string, portId: string): number => (built.nodes[indexOf.get(nodeId) as number] as DiagramNode).ports.findIndex((port) => port.id === portId);
	const wires = built.wires.map((wire) => [indexOf.get(wire.sourceNodeId), portIndex(wire.sourceNodeId, wire.sourcePortId), indexOf.get(wire.targetNodeId), portIndex(wire.targetNodeId, wire.targetPortId)]);
	const sortWires = (list: unknown[][]) => list.map((wire) => wire.join(',')).sort();
	expect(sortWires(wires)).toEqual(sortWires(expected.wires));
	if (expected.takeoff) {
		const end = (ref: { nodeId: string; portId: string }) => [indexOf.get(ref.nodeId), portIndex(ref.nodeId, ref.portId)];
		expect(built.takeoff && { pos: end(built.takeoff.pos), neg: end(built.takeoff.neg) }).toEqual(expected.takeoff);
	}
	expect(Math.abs(built.bounds.x - expected.bounds.x)).toBeLessThanOrEqual(5);
	expect(Math.abs(built.bounds.width - expected.bounds.width)).toBeLessThanOrEqual(5);
}

describe('battery bank builder', () => {
	it.each(reference.banks.map((entry) => [JSON.stringify(entry.spec), entry] as const))('%s', (_, expected) => {
		const { componentId, ...spec } = expected.spec;
		const built = buildBank({ ...(spec as Omit<BankOptions, 'entry' | 'anchor'>), entry: entryOf(componentId), anchor }, catalog);
		if (isBuildError(built)) throw new Error(built.error);
		compare(built, expected as Parameters<typeof compare>[1]);
	});

	it('puts the busbar studs where the engine puts them', () => {
		const built = buildBank({ entry: entryOf('lithium-battery'), count: 4, series: 1, rows: 4, cols: 1, parallelMode: 'busbar', anchor }, catalog);
		if (isBuildError(built)) throw new Error(built.error);
		const bar = built.nodes.find((node) => node.type === 'busbar') as DiagramNode;
		const studs = bar.ports.filter((port) => port.side === 'top');
		expect(new Set(studs.map((port) => port.offset)).size).toBe(4);
		for (const port of bar.ports) expect(() => portAnchor(bar, port)).not.toThrow();
	});
});

describe('solar array builder', () => {
	it.each(reference.arrays.map((entry) => [JSON.stringify(entry.spec), entry] as const))('%s', (_, expected) => {
		const { componentId, ...spec } = expected.spec;
		const built = buildArray({ ...(spec as Omit<ArrayOptions, 'entry' | 'anchor'>), entry: entryOf(componentId), anchor }, catalog);
		if ('error' in expected) {
			expect(isBuildError(built) ? built.error : '').toBe(expected.error);
			return;
		}
		if (isBuildError(built)) throw new Error(built.error);
		compare(built, expected as unknown as Parameters<typeof compare>[1]);
		expect(built.combinerKind).toBe(expected.combinerKind);
		expect(built.fuseNodeIds).toHaveLength(expected.fuses);
	});
});

const empty: DiagramDoc = { version: 1, nodes: [], wires: [] };

describe('putting a group on the canvas', () => {
	function bank(count: number, parallelMode: BankOptions['parallelMode'] = 'busbar') {
		const built = buildBank({ entry: entryOf('lithium-battery'), count, series: 1, rows: count, cols: 1, parallelMode, anchor }, catalog);
		if (isBuildError(built)) throw new Error(built.error);
		return built;
	}

	it('routes every wire orthogonally', () => {
		const { doc } = insertGroup(empty, bank(4), null, 'storage');
		for (const wire of doc.wires) {
			const points = wirePath(doc, wire) ?? [];
			expect(points.length).toBeGreaterThanOrEqual(2);
			expect(points.slice(1).every((point, index) => point.x === points[index]?.x || point.y === points[index]?.y)).toBe(true);
		}
	});

	it('keeps clear of what is already there', () => {
		const first = insertGroup(empty, bank(2), null, 'storage');
		const second = insertGroup(first.doc, bank(2), null, 'storage');
		const added = second.doc.nodes.filter((node) => second.insertedNodeIds.includes(node.id));
		const existing = second.doc.nodes.filter((node) => !second.insertedNodeIds.includes(node.id));
		for (const node of added) {
			for (const other of existing) {
				const apart = node.x >= other.x + other.width || node.x + node.width <= other.x || node.y >= other.y + other.height || node.y + node.height <= other.y;
				expect(apart).toBe(true);
			}
		}
	});

	it('replaces a bank, reconnecting what it fed by polarity', () => {
		const placed = insertGroup(empty, bank(4), null, 'storage');
		const fuse = { ...createNode(entryOf('anl-fuse'), { x: 1500, y: 300 }), id: 'fuse' };
		const inverter = { ...createNode(entryOf('shunt'), { x: 1500, y: 600 }), id: 'shunt' };
		const barPos = placed.doc.nodes.find((node) => node.data['polarity'] === 'dc+') as DiagramNode;
		const barNeg = placed.doc.nodes.find((node) => node.data['polarity'] === 'dc-') as DiagramNode;
		const out = (bar: DiagramNode) => bar.ports.find((port) => port.side === 'bottom')?.id as string;
		const withLoads: DiagramDoc = {
			...placed.doc,
			nodes: [...placed.doc.nodes, fuse, inverter],
			wires: [
				...placed.doc.wires,
				{ id: 'feed-pos', sourceNodeId: barPos.id, sourcePortId: out(barPos), targetNodeId: fuse.id, targetPortId: fuse.ports[0]?.id as string, midpoints: [], routingMode: 'auto' },
				{ id: 'feed-neg', sourceNodeId: barNeg.id, sourcePortId: out(barNeg), targetNodeId: inverter.id, targetPortId: inverter.ports[0]?.id as string, midpoints: [], routingMode: 'auto' }
			]
		};
		const battery = withLoads.nodes.find((node) => node.type === 'battery') as DiagramNode;
		const existing = findBank(withLoads, battery.id);
		expect(existing?.count).toBe(4);
		expect(existing?.allIds).toHaveLength(6);
		expect(existing?.externalConnections.map((connection) => connection.polarity).sort()).toEqual(['neg', 'pos']);

		const replacement = buildBank({ entry: entryOf('lithium-battery'), count: 6, series: 2, rows: 3, cols: 2, parallelMode: 'busbar', anchor: existing?.anchor ?? anchor }, catalog);
		if (isBuildError(replacement)) throw new Error(replacement.error);
		const result = insertGroup(withLoads, replacement, existing, 'storage', battery.id);
		expect(result.reconnected).toBe(2);
		expect(result.doc.nodes.filter((node) => node.type === 'battery')).toHaveLength(6);
		expect(result.doc.nodes.filter((node) => node.type === 'busbar')).toHaveLength(2);
		const posBar = result.doc.nodes.find((node) => node.data['polarity'] === 'dc+') as DiagramNode;
		const negBar = result.doc.nodes.find((node) => node.data['polarity'] === 'dc-') as DiagramNode;
		expect(result.doc.wires.some((wire) => wire.sourceNodeId === posBar.id && wire.targetNodeId === fuse.id)).toBe(true);
		expect(result.doc.wires.some((wire) => wire.sourceNodeId === negBar.id && wire.targetNodeId === inverter.id)).toBe(true);
	});

	it('finds a whole array with its combiners and fuses', () => {
		const built = buildArray({ entry: entryOf('monocrystalline-panel'), count: 6, series: 2, rows: 3, cols: 2, combineMode: 'mc4', fuseStrings: true, anchor }, catalog);
		if (isBuildError(built)) throw new Error(built.error);
		const { doc } = insertGroup(empty, built, null, 'solar');
		const panel = doc.nodes.find((node) => node.type === 'solarPanel') as DiagramNode;
		const found = findArray(doc, panel.id);
		expect(found?.count).toBe(6);
		expect(found?.allIds).toHaveLength(11);
	});

	it('gives a bank built by the builder no safety issues of its own making', () => {
		const { doc } = insertGroup(empty, bank(4), null, 'storage');
		expect(() => validateDiagram(doc)).not.toThrow();
	});
});

describe('distribution board', () => {
	it.each(reference.boards.map((entry) => [entry.kinds.join(', '), entry] as const))('%s', (_, expected) => {
		const devices = expected.kinds.map((kind) => makeBoardDevice(kind as BoardDeviceType));
		expect(wayNumbers(devices)).toEqual(expected.ways);
		expect(canAddDevice(devices, 'isolator')).toBe(expected.isolatorAllowed);
		const board = coveredBoard(entryOf('consumer-unit'), devices, { x: 0, y: 0 });
		expect(board.width).toBe(expected.width);
		expect(board.height).toBe(expected.height);
		expect(board.ports.map((port) => [port.type, port.side, port.role ?? null, port.ordinal ?? null, port.marking ?? null])).toEqual(
			expected.ports.map((port) => [port.type, port.side, port.role ?? null, port.ordinal ?? null, port.marking ?? null])
		);
		expect(board.data['consumerUnitDevices']).toEqual(devices);
		expect(devices.map(({ id: _id, ...device }) => device)).toEqual(expected.devices);
	});

	it('uses the device templates', () => {
		for (const [kind, template] of Object.entries(reference.deviceTemplates)) {
			const { id: _id, ...device } = makeBoardDevice(kind as BoardDeviceType);
			expect(device).toEqual(template);
		}
	});
});
