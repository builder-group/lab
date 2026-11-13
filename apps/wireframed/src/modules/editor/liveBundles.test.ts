import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc, Point } from '@/modules/diagram/types';
import { convertLegacyDocument, type CatalogSource } from '@/modules/diagram/legacy-import';
import { bundleChipLayout, bundleChipRows, bundlesOf, type Bundle } from '@/modules/diagram/wire-ops';
import engineReference from '@/modules/generator/questions/engine-cases.json';
import { rebakeBundle, reshapeBundle, startLiveBundles } from './liveBundles';
import reference from './live-bundle-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

const plain = (points: Point[]) => points.map(({ x, y }) => ({ x, y }));

describe('a bundle chip lists what it should', () => {
	it.each(reference.chipCases.map((item) => [item.name, item] as const))('%s', (_name, item) => {
		const bundle = { spec: { spine: [] }, members: item.members } as unknown as Bundle;
		expect(bundleChipRows(bundle).rows).toEqual(item.rows.map(({ wireId, text }) => ({ wireId, text })));
	});

	it('shows a swatch only when the sizes differ', () => {
		const rows = (name: string) => bundleChipLayout(bundleChipRows({ spec: { spine: [] }, members: reference.chipCases.find((item) => item.name === name)?.members } as unknown as Bundle), 10).rows;
		expect(rows('one size').every((row) => row.wireId === null)).toBe(true);
		expect(rows('two sizes').map((row) => row.wireId)).toEqual(['a', 'b']);
		expect(new Set(rows('two sizes').map((row) => row.y)).size).toBe(2);
	});
});

describe('a bundle follows a drag', () => {
	let doc: DiagramDoc;
	beforeAll(async () => {
		const { engineRun } = engineReference;
		doc = await convertLegacyDocument({ nodes: engineRun.nodes, wires: engineRun.wires, version: 1, projectName: 'Reference' } as never, source);
	});

	it('as it reshapes', () => {
		const checked = reference.answers.flatMap((move) => move.bundles.map((bundle) => ({ move, bundle })));
		expect(checked.length).toBeGreaterThan(2);
		for (const { move, bundle } of checked) {
			const moved = { ...doc, nodes: doc.nodes.map((node) => (node.id === move.nodeId ? { ...node, x: node.x + move.dx, y: node.y + move.dy } : node)) };
			const live = reshapeBundle(moved, bundlesOf(doc).get(bundle.bundleId) as Bundle);
			if (bundle.span) expect(live.spine).toEqual(bundle.span);
			expect(Object.fromEntries([...live.midpoints].map(([id, points]) => [id, plain(points)]))).toEqual(bundle.midpoints);
		}
	});

	it('at no more than the set pace, so the drag stays smooth', () => {
		const move = reference.answers[0];
		if (!move) throw new Error('no reference');
		let clock = 1000;
		const live = startLiveBundles(doc, new Set([move.nodeId]), () => clock);
		const node = doc.nodes.find((candidate) => candidate.id === move.nodeId);
		if (!node) throw new Error('no node');
		const at = (dx: number) => new Map([[node.id, { x: node.x + dx, y: node.y }]]);
		const spineOf = (shapes: ReturnType<typeof live.step>) => [...(shapes?.values() ?? [])].map((shape) => shape.spine);
		const first = live.step(at(10));
		expect(first?.size).toBe(1);
		expect(live.spinesMoved).toBe(true);
		clock += 40;
		const between = live.step(at(20));
		expect(live.spinesMoved).toBe(false);
		expect(spineOf(between)).toEqual(spineOf(first));
		clock += 60;
		expect(live.step(at(30))?.size).toBe(1);
		expect(live.spinesMoved).toBe(true);
	});

	it('redraws its wires between those', () => {
		const checked = reference.between.flatMap((move) => move.bundles.map((bundle) => ({ move, bundle })));
		expect(checked.length).toBeGreaterThan(2);
		for (const { move, bundle } of checked) {
			const moved = { ...doc, nodes: doc.nodes.map((node) => (node.id === move.nodeId ? { ...node, x: node.x + move.dx, y: node.y + move.dy } : node)) };
			const live = rebakeBundle(moved, bundlesOf(doc).get(bundle.bundleId) as Bundle, bundle.spine ?? undefined);
			expect(Object.fromEntries([...live.midpoints].map(([id, points]) => [id, plain(points)]))).toEqual(bundle.midpoints);
		}
	});

	it('moves a bundle whole when both its ends are dragged', () => {
		const bundle = [...bundlesOf(doc).values()][0];
		if (!bundle) throw new Error('no bundle');
		const moving = new Set(bundle.members.flatMap((member) => member.wires.flatMap((wire) => [wire.sourceNodeId, wire.targetNodeId])));
		const live = startLiveBundles(doc, moving);
		expect(live.whole.map((one) => one.id)).toContain(bundle.id);
	});
});
