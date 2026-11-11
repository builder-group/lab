import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import fixture from './geometry-cases.json';
import { importDiagramFile, type CatalogSource } from '.';
import { migrateOldFile, type OldNode } from './migrations';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};
const close = (a: unknown, b: unknown): boolean => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6);
type Shape = (typeof fixture.expected)[number];

function shapeOf(node: OldNode): Shape {
	return {
		id: node.id,
		x: node['x'] as number,
		y: node['y'] as number,
		width: (node.data?.['width'] as number | undefined) ?? null,
		height: (node.data?.['height'] as number | undefined) ?? null,
		ports: (node.ports ?? []).map((port) => ({ side: port.placement?.side as string, offset: port.placement?.offset ?? null }))
	} as Shape;
}

const sameShape = (got: Shape, want: Shape): boolean =>
	close(got.x, want.x) &&
	close(got.y, want.y) &&
	close(got.width, want.width) &&
	close(got.height, want.height) &&
	got.ports.length === want.ports.length &&
	got.ports.every((port, index) => port.side === want.ports[index]?.side && close(port.offset, want.ports[index]?.offset));

// A part drawn here with no terminals says nothing about them: the fixes fill some in, from tables of what each part should carry.
const whereDrawn = (got: Shape, want: Shape): Shape => (got.ports.length === 0 ? { ...want, ports: [] } : want);

describe('geometry fixes for old drawings', () => {
	it(`puts all ${fixture.nodes.length} drawings where they belong`, () => {
		const expected = new Map(fixture.expected.map((node) => [node.id, node]));
		const wrong = fixture.nodes.flatMap((node) => {
			const [fixed] = migrateOldFile([node as OldNode], []).nodes;
			const want = expected.get(node.id) as Shape;
			const got = shapeOf(fixed as OldNode);
			return sameShape(got, whereDrawn(got, want)) ? [] : [node.id];
		});
		expect(wrong).toEqual([]);
	});

	it('actually moves most of them', () => {
		const moved = fixture.expected.filter((want, index) => {
			const node = fixture.nodes[index] as { x: number; y: number; data: { width?: number; height?: number } };
			return want.x !== node.x || want.y !== node.y || want.width !== node.data.width || want.height !== node.data.height;
		});
		expect(moved.length).toBeGreaterThan(1000);
	});

	it('moves DIN modules with their rail, and manual routes inside it', () => {
		const { nodes, wires } = migrateOldFile(fixture.dinFile.nodes as OldNode[], fixture.dinFile.wires);
		expect(nodes.map(shapeOf).filter((node, index) => !sameShape(node, whereDrawn(node, fixture.dinExpected.nodes[index] as Shape)))).toEqual([]);
		expect(wires.map((wire) => ({ id: wire.id, midpoints: wire.midpoints.map(({ x, y }) => ({ x, y })) }))).toEqual(fixture.dinExpected.wires);
	});

	it('gives an old panel its bar terminals', async () => {
		const { doc } = await importDiagramFile(JSON.stringify({ nodes: fixture.dinFile.nodes, wires: [], version: 1 }), source);
		const want = fixture.dinExpected.nodes.find((node) => node.id === 'panel');
		expect(doc.nodes.find((node) => node.id === 'panel')?.ports.map((port) => port.side)).toEqual(want?.ports.map((port) => port.side));
	});

	it('reaches a current document at the fixed positions', async () => {
		const expected = new Map(fixture.expected.map((node) => [node.id, node]));
		const named = fixture.nodes.filter((node) => !/^(old|aspect|free)-/.test(node.id)).map((node) => ({ ...node, ports: node.ports.map((port, index) => ({ ...port, id: `${node.id}-${index}` })) }));
		const { doc } = await importDiagramFile(JSON.stringify({ nodes: named, wires: [], version: 1 }), source);
		for (const node of doc.nodes) {
			const want = expected.get(node.id) as Shape;
			expect([node.id, node.x, node.y]).toEqual([node.id, want.x, want.y]);
			if (want.width !== null) expect(node.width).toBeCloseTo(want.width, 6);
			if (want.height !== null) expect(node.height).toBeCloseTo(want.height, 6);
			want.ports.forEach((port, index) => {
				expect(node.ports[index]?.side).toBe(port.side);
				if (port.offset !== null) expect(node.ports[index]?.offset).toBeCloseTo(port.offset, 6);
			});
		}
	});
});
