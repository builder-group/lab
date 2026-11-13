import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram';
import { highlightsOf } from '@/modules/dashboard/highlights';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '../index';
import { loadRequests } from './loads';
import reference from './question-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;

const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

function connectionsOf(doc: DiagramDoc): string[] {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	const endpoint = (nodeId: string, portId: string): string => {
		const node = byId.get(nodeId);
		return `${node?.componentId}:${node?.ports.find((port) => port.id === portId)?.type}`;
	};
	return doc.wires.map((wire) => [endpoint(wire.sourceNodeId, wire.sourcePortId), endpoint(wire.targetNodeId, wire.targetPortId)].sort().join(' — ')).sort();
}

describe('systems from the design questions', { timeout: 30000 }, () => {
	describe.each(reference.systems.map((system) => [system.name, system] as const))('%s', (_, expected) => {
		const generate = () => generateSystem({ ...expected.spec, standard: 'iec' } as SystemSpec, source);

		it('describes the same system', async () => {
			const built = await generate();
			expect(built.headline).toBe(expected.headline);
		});

		it('uses the same parts, models and labels', async () => {
			const { doc } = await generate();
			expect(doc.nodes.map((node) => node.componentId).sort()).toEqual(expected.parts);
			expect(doc.nodes.map((node) => node.label).sort()).toEqual(expected.labels);
		});

		it('gives parts the same figures', async () => {
			const { doc } = await generate();
			expect(doc.nodes.flatMap((node) => (node.modelProperties ?? []).map((property) => `${node.componentId}: ${property.name} = ${property.value}`)).sort()).toEqual(expected.properties);
		});

		it('fits boards the same', async () => {
			const { doc } = await generate();
			const boards = doc.nodes.filter((node) => (node.data['consumerUnitDevices'] as unknown[] | undefined)?.length).map((node) => [node.label, ...(node.data['consumerUnitDevices'] as { label?: string; ratedCurrent?: string }[]).map((device) => `${device.label ?? ''}:${device.ratedCurrent ?? ''}`)]);
			expect(boards.sort()).toEqual(expected.boards);
		});

		it('shows the same highlights on its card', async () => {
			expect(highlightsOf((await generate()).doc)).toEqual(expected.highlights);
		});

		it('makes the same connections', async () => {
			expect(connectionsOf((await generate()).doc)).toEqual(expected.connections);
		});

		it('sizes every cable the same', async () => {
			const { doc } = await generate();
			expect(doc.wires.flatMap((wire) => (wire.wireSize ? [wire.wireSize] : [])).sort((a, b) => a - b)).toEqual(expected.wireSizes);
		});
	});
});

describe('load requests', () => {
	const palette = new Map(readJson<PaletteEntry[]>('data/palette.json').map((entry) => [entry.id, entry]));
	const libraryOf = (id: string): Map<string, ComponentLibrary> => (palette.get(id)?.hasModels ? new Map([[id, readJson<ComponentLibrary>(`data/models/${id}.json`)]]) : new Map());

	it.each(reference.loadRequests.map((entry) => [entry.option.componentId, entry] as const))('%s', (id, entry) => {
		expect(loadRequests([entry.option], entry.circuit as 'dc' | 'ac', palette, libraryOf(id))).toEqual(entry.result);
	});

	it('refuses a load on the wrong circuit, and sizes a custom one from its watts', () => {
		expect(loadRequests([{ componentId: reference.refusedLoad.option }], 'dc', palette, libraryOf(reference.refusedLoad.option))).toEqual(reference.refusedLoad.result);
		expect(loadRequests([{ componentId: 'custom-component', label: 'Workshop', watts: 300 }], 'ac', palette, new Map())).toEqual(reference.customLoads);
	});
});
