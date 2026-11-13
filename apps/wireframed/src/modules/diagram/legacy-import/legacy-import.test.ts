import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { estimateCost } from '@/modules/costs/estimate';
import { rerouteAround, sizeSystem, validateDiagram } from '@/modules/engine';
import { wirePath } from '../routing';
import type { DiagramDoc } from '../types';
import fixture from './exported-files.json';
import { importDiagramFile, isLegacyDocument, type CatalogSource } from '.';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

function connectionsOf(doc: DiagramDoc): string[] {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	const endpoint = (nodeId: string, portId: string): string => {
		const node = byId.get(nodeId);
		return `${node?.componentId}:${node?.ports.find((port) => port.id === portId)?.type}`;
	};
	return doc.wires
		.map((wire) => [endpoint(wire.sourceNodeId, wire.sourcePortId), endpoint(wire.targetNodeId, wire.targetPortId)].sort().join(' — '))
		.sort();
}

describe('importing an exported older file', () => {
	const load = () => importDiagramFile(JSON.stringify(fixture.current), source);

	it('recognises the format and keeps the project name', async () => {
		expect(isLegacyDocument(fixture.current)).toBe(true);
		expect((await load()).name).toBe('Imported van');
	});

	it('keeps every part, connection and pinned wire size', async () => {
		const { doc } = await load();
		const { currentExpected: expected } = fixture;
		expect(doc.nodes.map((node) => node.componentId).sort()).toEqual(expected.parts);
		expect(connectionsOf(doc)).toEqual(expected.connections);
		expect(doc.wires.flatMap((wire) => (wire.wireSize ? [wire.wireSize] : [])).sort((a, b) => a - b)).toEqual(expected.wireSizes);
		expect(doc.wires.every((wire) => wire.wireSize === undefined || wire.isAutoSized === false)).toBe(true);
		expect(doc.notes).toBeUndefined();
	});

	it('finds the artwork, models and prices in the catalogue', async () => {
		const { doc } = await load();
		const battery = doc.nodes.find((node) => node.componentId === 'victron-superpack-ng');
		expect(battery?.shape).toBeTruthy();
		expect(fs.existsSync(path.join(publicDir, `shapes/${battery?.shape}.svg`))).toBe(true);
		expect(battery?.modelId).toBeTruthy();
		expect(battery?.modelProperties?.some((property) => property.id === 'capacity')).toBe(true);
		expect(doc.nodes.filter((node) => node.brand === 'victron').every((node) => node.hasModels)).toBe(true);
	});

	it('costs what the recorded estimate says', async () => {
		const { doc } = await load();
		const estimate = estimateCost(doc);
		const { currentExpected: expected } = fixture;
		expect(estimate.parts.map((line) => [line.label, line.count, Math.round(line.cost.gbp * 100) / 100])).toEqual(expected.costParts);
		expect(estimate.wiringTotal.gbp).toBeCloseTo(expected.wiringGbp, 2);
		// The recorded total prices terminals on an unsized control lead slightly differently.
		expect(Math.abs(estimate.total.gbp - expected.totalGbp)).toBeLessThan(1);
	});

	it('works with the engine as a normal diagram', async () => {
		const { doc } = await load();
		expect(validateDiagram(doc).filter((issue) => issue.severity === 'safety')).toEqual([]);
		for (const wire of doc.wires) expect(wirePath(doc, wire)?.length).toBeGreaterThan(1);
		expect(() => sizeSystem(doc)).not.toThrow();
		expect(rerouteAround(doc, [doc.nodes[0]?.id ?? '']).nodes).toHaveLength(doc.nodes.length);
	});
});

describe('migrating an older file', () => {
	const load = () => importDiagramFile(JSON.stringify(fixture.legacy), source);
	const { legacyMigrated: expected } = fixture;
	const expectedNode = (id: string) => expected.nodes.find((node) => node.id === id);

	it('gives old-style ports a conductor type and a placement', async () => {
		const { doc } = await load();
		for (const node of doc.nodes) {
			const want = expectedNode(node.id)?.ports ?? [];
			expect(node.ports.map((port) => port.id)).toEqual(want.map((port) => port.id));
			node.ports.forEach((port, index) => {
				const wanted = want[index] as (typeof want)[number] & { type?: string; marking?: string };
				expect(port.side).toBe(wanted.placement.side);
				expect(port.offset).toBe(wanted.placement.offset);
				expect(port.type).toBe(wanted.type ?? 'OPEN');
				expect(port.marking).toBe(wanted.marking);
			});
		}
	});

	it('renames parts and types', async () => {
		const { doc } = await load();
		for (const node of doc.nodes) {
			const want = expectedNode(node.id);
			expect(node.type).toBe(want?.type);
			expect(node.componentId).toBe(want?.data.componentId);
		}
	});

	it('carries moved data across, and strips random property suffixes', async () => {
		const { doc } = await load();
		expect(doc.nodes.find((node) => node.id === 'battery')?.data['carries']).toEqual(expectedNode('battery')?.data.carries);
		const panel = doc.nodes.find((node) => node.id === 'panel');
		expect(panel?.data['seriesAllowed']).toBe(true);
		expect(panel?.modelProperties?.[0]?.id).toBe('wattage');
	});

	it('expands parallel runs into separate wires with the same group', async () => {
		const { doc } = await load();
		expect(doc.wires.map((wire) => wire.id)).toEqual(expected.wires.map((wire) => wire.id));
		const group = doc.wires.filter((wire) => (wire as { parallelGroupId?: string }).parallelGroupId === 'pg_w2');
		expect(group).toHaveLength(3);
		expect(group[0]?.midpoints).toEqual([{ x: 5, y: 5 }]);
		expect(group[0]?.routingMode).toBe('manual');
		expect(group[1]?.routingMode).toBe('auto');
	});

	it('converts lengths to metres, reading no unit as centimetres', async () => {
		const { doc } = await load();
		expect(doc.wires.find((wire) => wire.id === 'w1')?.wireLength).toBeCloseTo(2.5);
		expect(doc.wires.find((wire) => wire.id === 'w2')?.wireLength).toBeCloseTo(3.048);
		expect(doc.wires.find((wire) => wire.id === 'w3')?.wireLength).toBeUndefined();
	});

	it('gives every wire a unique cable tag, keeping those already set', async () => {
		const { doc } = await load();
		const tags = doc.wires.map((wire) => wire.cableTag);
		expect(new Set(tags).size).toBe(tags.length);
		expect(doc.wires.find((wire) => wire.id === 'w2')?.cableTag).toBe('BAT');
		expect(tags.every(Boolean)).toBe(true);
	});

	it('says which parts it could not find', async () => {
		const { doc } = await load();
		expect(doc.notes?.join(' ')).toContain('Mystery');
		expect(doc.nodes.find((node) => node.id === 'mystery')?.shape).toBeNull();
	});

	it('leaves out wires whose ports have gone, and says so', async () => {
		const file = { ...fixture.legacy, wires: [...fixture.legacy.wires, { id: 'gone', sourceNodeId: 'panel', sourcePortId: 'nope', targetNodeId: 'battery', targetPortId: 'p1', midpoints: [] }] };
		const { doc } = await importDiagramFile(JSON.stringify(file), source);
		expect(doc.wires.some((wire) => wire.id === 'gone')).toBe(false);
		expect(doc.notes?.join(' ')).toContain('1 wire was left out');
	});
});

describe('other files', () => {
	it('still reads current files', async () => {
		const { name, doc } = await importDiagramFile(JSON.stringify({ name: 'Van', doc: { version: 1, nodes: [], wires: [] } }), source);
		expect(name).toBe('Van');
		expect(doc.nodes).toEqual([]);
	});

	it('rejects anything else', async () => {
		await expect(importDiagramFile('{"hello":1}', source)).rejects.toThrow("isn't a Wireframed diagram");
	});
});
