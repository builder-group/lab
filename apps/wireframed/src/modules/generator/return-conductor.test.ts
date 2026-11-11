import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { pairedDcRun, recalculateWires, sizeWire, traceCircuits, updateWireInRun } from '@/modules/engine';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};
const SPEC: SystemSpec = { systemVoltage: 48, chemistry: 'lithium', capacityAh: 200, inverterW: 5000, solarW: 3000, alternator: true, shore: true, loads: 'typical', brand: 'generic', standard: 'nec', acVoltage: 120 } as SystemSpec;

/** What Set Cable Run Lengths does to every row. */
async function withEveryRowAt(metres: number) {
	const { doc } = await generateSystem(SPEC, source);
	const runs = traceCircuits(doc).filter((run) => run.circuitKind !== 'DC-');
	let next = doc;
	for (const run of runs) {
		const paired = run.circuitKind === 'DC+' ? pairedDcRun(doc, run, traceCircuits(doc)) : null;
		for (const id of [...run.wireIds, ...(paired?.wireIds ?? [])]) next = updateWireInRun(next, id, { circuitRunLength: metres, circuitRunLengthUnit: 'm' });
	}
	return recalculateWires(next);
}

// The engine leaves a device's DC- to the negative busbar out of the run it belongs to, so it gets
// no run length and sizes on ampacity alone: 14 AWG feed, 18 AWG return on
// this system. That under-counts voltage drop, so what must hold is that it can't overheat.
describe('a return conductor the run lengths dialog does not reach', () => {
	it.each([5, 20])('still carries its own current at %i m', async (metres) => {
		const doc = await withEveryRowAt(metres);
		const negatives = doc.wires.filter((wire) => {
			const port = doc.nodes.find((node) => node.id === wire.sourceNodeId)?.ports.find((candidate) => candidate.id === wire.sourcePortId);
			return port?.type === 'DC-' && wire.wireSize && wire.circuitRunLength === undefined;
		});
		expect(negatives.length).toBeGreaterThan(0);
		for (const wire of negatives) {
			const sizing = sizeWire(doc, wire.id);
			expect(sizing.ampacity ?? 0).toBeGreaterThanOrEqual(sizing.currentAmps ?? 0);
		}
	});

	it('gives the expected sizes on the DC-DC converter', async () => {
		const doc = await withEveryRowAt(5);
		const converter = doc.nodes.find((node) => node.label === 'DC-DC Converter');
		const toConverter = doc.wires.filter((wire) => wire.targetNodeId === converter?.id || wire.sourceNodeId === converter?.id);
		const feed = toConverter.find((wire) => doc.nodes.find((node) => node.id === wire.sourceNodeId)?.label === 'DC Inline Breaker');
		const back = toConverter.find((wire) => doc.nodes.find((node) => node.id === wire.targetNodeId)?.label === 'Busbar');
		expect([feed?.wireSize, back?.wireSize]).toEqual([2.08, 0.82]);
		expect(back?.circuitRunLength).toBeUndefined();
		const sizing = sizeWire(doc, back?.id as string);
		expect([sizing.currentAmps, sizing.ampacity]).toEqual([11, 14]);
	});
});
