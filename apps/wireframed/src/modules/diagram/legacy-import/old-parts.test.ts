import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { restored } from '../joint-faces';
import { trianglePoints } from '../nodeText';
import type { DiagramNode } from '../types';
import { convertLegacyDocument, type CatalogSource } from '.';
import { wayFaceLayout, wayFacesOf, type WayFace } from '../way-face';
import fixture from './old-part-cases.json';
import { migrateOldFile, type OldNode } from './migrations';
import type { OldWire } from './geometry-fixes';
import { splitOldPlugs, type OldPlugNode } from './plug-split';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

type Port = { id: string; label?: string; ordinal?: number; placement?: { side?: string; offset?: number } };
type Node = { id: string; x?: number; y?: number; ports?: Port[]; data?: Record<string, unknown> };

const close = (value: number | null | undefined) => (typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : (value ?? null));
const shapeOf = (node: Node) => ({
	id: node.id,
	x: close(node.x),
	y: close(node.y),
	width: close(node.data?.['width'] as number),
	height: close(node.data?.['height'] as number),
	plugHalf: node.data?.['plugHalf'] ?? null,
	socketStyle: node.data?.['socketStyle'] ?? null,
	ports: (node.ports ?? []).map((port) => ({ id: port.id, side: port.placement?.side, offset: close(port.placement?.offset), label: port.label ?? null, ordinal: port.ordinal ?? null }))
});
const expected = (answer: (typeof fixture.lynx)[number]['answer']) => ({
	id: answer.id,
	x: close(answer.x),
	y: close(answer.y),
	width: close(answer.width),
	height: close(answer.height),
	plugHalf: answer.plugHalf,
	socketStyle: answer.socketStyle,
	ports: answer.ports.map((port) => ({ id: port.id, side: port.side, offset: close(port.offset), label: port.label, ordinal: port.ordinal }))
});

describe('Lynx terminals on old files', () => {
	it.each(fixture.lynx.map((item) => [item.name, item] as const))('%s', (_name, item) => {
		const { nodes } = migrateOldFile([item.node as unknown as OldNode], []);
		expect(shapeOf(nodes[0] as Node)).toEqual(expected(item.answer));
	});
});

describe('joined Lynx rows on old files are judged and seated', () => {
	const directOnes = (wires: { id: string; connectionType?: string | null | undefined }[]) => wires.filter((wire) => wire.connectionType === 'direct').map((wire) => wire.id).sort();
	const placed = (node: { id: string; x?: number | null; y?: number | null; width?: number | null; height?: number | null }) => ({ id: node.id, x: close(node.x), y: close(node.y), width: close(node.width), height: close(node.height) });

	it.each(fixture.lynxRows.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
		const doc = await convertLegacyDocument({ nodes: item.nodes, wires: item.wires, version: 1 } as never, source);
		expect(doc.nodes.map(placed)).toEqual(item.answer.map(placed));
		expect(doc.wires.length).toBe(item.wireCount);
		expect(directOnes(doc.wires)).toEqual(directOnes(item.joints));
	});
});

describe('judging a fuse bolted to a post', () => {
	it.each(fixture.fuseJoints.map((item) => [item.name, item] as const))('%s', (_name, item) => {
		const { wires } = migrateOldFile(item.nodes as unknown as OldNode[], item.wires as unknown as OldWire[]);
		expect((wires[0] as OldWire).connectionType === 'direct').toBe(item.joints[0]?.connectionType === 'direct');
	});
});

describe('modules go back to their slots', () => {
	it.each(fixture.dinSeats.map((item) => [item.name, item] as const))('%s', (_name, item) => {
		const { nodes } = migrateOldFile(item.nodes as unknown as OldNode[], []);
		const place = (list: { id: string; x?: number; y?: number; width?: number; height?: number }[]) => list.map(({ id, x, y, width, height }) => ({ id, x, y, width: close(width), height: close(height) }));
		expect(place((nodes as Node[]).map((node) => ({ id: node.id, x: node.x as number, y: node.y as number, width: node.data?.['width'] as number, height: node.data?.['height'] as number })))).toEqual(place(item.answer as never));
	});
});

describe('a fuse that has lost its foot gets it back', () => {
	it.each(fixture.footRestores.map((item) => [item.componentId, item] as const))('%s', (componentId, item) => {
		const node = {
			id: 'fuse',
			componentId,
			type: 'component',
			label: '',
			brand: '',
			hasModels: false,
			shape: null,
			x: 0,
			y: 0,
			width: 90,
			height: 64,
			data: {},
			ports: item.outs.map((port) => ({ id: port.id, type: port.type, side: port.side, offset: 0.5, ...(port.role ? { role: port.role } : {}) }))
		} as unknown as DiagramNode;
		const got = restored(node);
		expect(got.ports.slice(item.outs.length).map(({ id, type, side, offset, role }) => ({ id, type, side, offset, role: role ?? null }))).toEqual(item.added);
		expect(restored(got)).toBe(got);
	});
});

describe('a module on a board shows its way', () => {
	it.each(fixture.wayCases.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
		const doc = await convertLegacyDocument({ nodes: item.nodes, wires: item.wires, version: 1 } as never, source);
		const faces = wayFacesOf(doc);
		expect([...faces.keys()].sort()).toEqual(item.faces.map((face) => face.id).sort());
		for (const want of item.faces) {
			const face = faces.get(want.id) as WayFace;
			expect({ circuit: face.circuit, rating: face.rating, alone: face.alone }).toEqual({ circuit: want.circuit, rating: want.rating, alone: want.alone });
			const node = doc.nodes.find((candidate) => candidate.id === want.id) as DiagramNode;
			const layout = wayFaceLayout(face, node.width, node.height);
			expect({ lines: layout.circuit.lines, cy: layout.circuit.cy, h: layout.circuit.h, w: layout.circuit.w, ys: layout.circuit.lineYs, ratingLines: layout.rating?.lines ?? null, ratingCy: layout.rating?.cy ?? null }).toEqual(want.layout);
		}
	});
});

describe('triangles keep their corners', () => {
	it.each(fixture.triangleCorners.map((item) => [item.width, item] as const))('%i wide', (_width, item) => {
		const points = trianglePoints(item.x, item.y, item.width, item.height);
		for (const want of item.points) expect(points.some((point) => Math.abs(point.x - want.x) < 1e-6 && Math.abs(point.y - want.y) < 1e-6)).toBe(true);
		const middle = points[1] as { x: number; y: number };
		expect(middle.y).toBeGreaterThan(item.y);
	});
});

describe('old connectors split into halves', () => {
	it.each(fixture.plugs.map((item) => [item.name, item] as const))('%s', (_name, item) => {
		const { nodes, wires } = splitOldPlugs(item.nodes as unknown as OldPlugNode[], item.wires as OldWire[]);
		expect(nodes.map((node) => node.id)).toEqual(item.answer.nodes.map((node) => node.id));
		for (const node of nodes) {
			const want = item.answer.nodes.find((candidate) => candidate.id === node.id);
			if (!want) throw new Error(node.id);
			if (node.id === 'far') {
				expect(node.data?.['fuses']).toEqual(want.fuses);
				continue;
			}
			expect(shapeOf(node as unknown as Node)).toEqual(expected(want as never));
			expect(node.data?.['rotation'] ?? null).toEqual(want.rotation);
			expect(node.data?.['flipHorizontal'] ?? null).toEqual(want.flipHorizontal);
		}
		const plain = (list: { id: string; sourceNodeId: string; sourcePortId: string; targetNodeId: string; targetPortId: string; connectionType?: string | null }[]) =>
			list.map(({ sourceNodeId, sourcePortId, targetNodeId, targetPortId, connectionType }) => ({ sourceNodeId, sourcePortId, targetNodeId, targetPortId, connectionType: connectionType ?? null }));
		expect(plain(wires as never)).toEqual(plain(item.answer.wires));
	});
});
