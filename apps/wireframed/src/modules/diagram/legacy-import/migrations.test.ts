import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import distributorFixture from './distributor-ports.json';
import fixture from './migration-cases.json';
import { fillDistributorPorts, type OldNode } from './migrations';
import type { OldWire } from './geometry-fixes';
import { importDiagramFile, type CatalogSource } from '.';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

describe('migrations of old drawings', () => {
	const load = async () => (await importDiagramFile(JSON.stringify(fixture.legacy), source)).doc;
	const expected = (id: string) => fixture.expected.find((node) => node.id === id) as (typeof fixture.expected)[number];

	it.each(fixture.expected.map((node) => node.id))('%s comes out as expected', async (id) => {
		const doc = await load();
		const node = doc.nodes.find((candidate) => candidate.id === id);
		const want = expected(id);
		expect(node?.componentId).toBe(want.componentId);
		expect(node?.modelId ?? null).toBe(want.model);
		expect((node?.data['switchTopology'] as string | undefined) ?? null).toBe(want.switchTopology);
		expect((node?.data['socketStyle'] as string | undefined) ?? null).toBe(want.socketStyle);
		expect((node?.data['fuses'] as unknown) ?? null).toEqual(want.fuses);
		expect(node?.ports.map((port) => port.type)).toEqual(want.ports.map((port) => port.type));
		expect(node?.ports.map((port) => port.label ?? null)).toEqual(want.ports.map((port) => port.label));
		expect((node?.modelProperties ?? []).map((property) => [property.name, property.value])).toEqual(want.properties.map((property) => [property.name, property.value]));
	});

	it('fills in the devices of a legacy consumer unit', async () => {
		const doc = await load();
		const board = doc.nodes.find((node) => node.id === 'board');
		const devices = board?.data['consumerUnitDevices'] as { id: string; type: string; label: string; ratedCurrent?: string; residualCurrent?: string }[];
		expect(devices.map(({ id, type, label, ratedCurrent, residualCurrent }) => ({ id, type, label, ratedCurrent: ratedCurrent ?? null, residualCurrent: residualCurrent ?? null }))).toEqual(expected('board').devices);
	});
});

describe('filling in a distributor from before it had a terminal per way', () => {
	it.each(distributorFixture.cases.map((item) => [`${item.id}: ${item.name}`, item] as const))('%s', (_name, item) => {
		const answer = fillDistributorPorts(item.node as unknown as OldNode, item.wires as unknown as OldWire[]);
		expect(answer.ports).toEqual(item.answer.ports);
		expect(answer.data?.['bladeCount']).toEqual(item.answer.bladeCount);
		expect(answer.data?.['fuses']).toEqual(item.answer.fuses);
	});
});
