import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc, DiagramNode, DiagramWire, Point } from '@/modules/diagram/types';
import { convertLegacyDocument, type CatalogSource } from '@/modules/diagram/legacy-import';
import { awgToMm2, connectWire, currentSourceLabel, growBundleSpan, placePorts, portAnchor, sharedCorridorSpan, tidyCorridors } from '@/modules/engine';
import reference from './engine-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

const { engineRun, engineFacts } = reference;
const pointsOf = (doc: DiagramDoc): Record<string, Point[]> => Object.fromEntries(doc.wires.map((wire) => [wire.id, wire.midpoints.map(({ x, y }) => ({ x, y }))]));

describe('engine functions on a recorded drawing', () => {
	let doc: DiagramDoc;
	beforeAll(async () => {
		doc = await convertLegacyDocument({ nodes: engineRun.nodes, wires: engineRun.wires, version: 1, projectName: 'Reference' } as never, source);
	});

	it('route_new_wire lays a new wire and makes room', () => {
		expect(pointsOf(connectWire(doc, engineRun.fresh as DiagramWire))).toEqual(engineRun.routeNewWire);
	});

	it('tidy_corridors separates shared runs', () => {
		expect(pointsOf(tidyCorridors(doc))).toEqual(engineRun.tidyCorridors);
	});

	it('a turned part imports with its ports in place', () => {
		const original = engineRun.nodes.find((node) => node.data.rotation) as unknown as { id: string; data: { rotation: number } };
		expect(original.data.rotation).toBe(90);
		const node = doc.nodes.find((candidate) => candidate.id === original.id) as DiagramNode;
		const here = node.ports.map((port) => ({ id: port.id, ...portAnchor(node, port).point }));
		for (const want of placePorts(original)) {
			const got = here.find((port) => port.id === want.id);
			expect(got?.x).toBeCloseTo(node.x + want.x, 6);
			expect(got?.y).toBeCloseTo(node.y + want.y, 6);
		}
	});

	it('grow_bundle_span lengthens a bundle', () => {
		expect(pointsOf(growBundleSpan(doc, engineRun.bundleId as string))).toEqual(engineRun.growBundleSpan);
	});

	it('compute_shared_corridor_span finds the shared stretch', () => {
		const leads = engineRun.leadIds.map((id) => doc.wires.find((wire) => wire.id === id) as DiagramWire);
		expect(sharedCorridorSpan(doc, leads)).toEqual(engineRun.sharedCorridor);
	});
});

describe('small engine answers', () => {
	it.each(Object.entries(engineFacts.awg))('awg_to_mm2 %s', (name, area) => {
		expect(awgToMm2(name)).toBe(area);
	});

	it.each(Object.entries(engineFacts.currentSources))('current_source_label %s', (key, label) => {
		expect(currentSourceLabel(key)).toBe(label);
	});
});
