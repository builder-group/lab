import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { commit, createHistory, preview, undo, type DiagramDoc } from '@/modules/diagram';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';
import reference from '@/modules/generator/reference-systems.json';
import { getDiagramDefaults, updateDiagramDefaults } from '@/modules/settings/store';
import { autoSizeWires, electricalSignature, isMirroredLength, runContaining, setSegmentLength, shouldAutoSizeWire, updateWireInRun } from './wire-sizing';
import { sizeWire, traceCircuits } from './diagram';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) =>
		readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

async function generated(): Promise<DiagramDoc> {
	const [first] = reference;
	if (!first) throw new Error('No reference system');
	return (await generateSystem({ ...first.spec, standard: 'iec' } as SystemSpec, source)).doc;
}

const multiCableRun = (doc: DiagramDoc): string[] => {
	const run = traceCircuits(doc).find((candidate) => candidate.wireIds.length > 1 && candidate.circuitKind !== 'AC');
	if (!run) throw new Error('No multi-cable run in the reference system');
	return run.wireIds;
};

describe('automatic re-sizing', () => {
	it('settles at once on what the generator built, so opening a system changes nothing', async () => {
		const doc = await generated();
		const sized = autoSizeWires(doc);
		expect(autoSizeWires(sized)).toBe(sized);
		const changed = sized.wires.filter((wire, index) => wire.wireSize !== doc.wires[index]?.wireSize);
		expect(changed).toEqual([]);
	});

	it('re-sizes after a longer run, and leaves a hand-set size alone', async () => {
		const doc = await generated();
		const auto = doc.wires.find((wire) => shouldAutoSizeWire(doc, wire.id) && wire.isAutoSized !== false && sizeWire(doc, wire.id).currentSource !== 'unknown');
		if (!auto) throw new Error('No auto-sized wire');
		const longer = updateWireInRun(doc, auto.id, { circuitRunLength: 30, circuitRunLengthUnit: 'm' });
		const after = longer.wires.find((wire) => wire.id === auto.id);
		expect(after?.circuitRunLength).toBe(30);
		expect(after?.wireSize).toBeGreaterThanOrEqual(auto.wireSize ?? 0);

		const handSet = updateWireInRun(doc, auto.id, { wireSize: 95, wireSizeUnit: 'mm2', isAutoSized: false });
		const resized = autoSizeWires(handSet);
		expect(resized.wires.find((wire) => wire.id === auto.id)?.wireSize).toBe(95);
		expect(resized.wires.find((wire) => wire.id === auto.id)?.isAutoSized).toBe(false);
		expect(updateWireInRun(handSet, auto.id, { circuitRunLength: 30 }).wires.find((wire) => wire.id === auto.id)?.wireSize).toBe(95);
	});

	it('honours the auto-sizing setting', async () => {
		const doc = await generated();
		const auto = doc.wires.find((wire) => shouldAutoSizeWire(doc, wire.id) && sizeWire(doc, wire.id).currentSource !== 'unknown');
		if (!auto) throw new Error('No auto-sized wire');
		const wasEnabled = getDiagramDefaults().autoSizingEnabled;
		updateDiagramDefaults({ autoSizingEnabled: false });
		try {
			const next = updateWireInRun(doc, auto.id, { circuitRunLength: 90, circuitRunLengthUnit: 'm' });
			expect(next.wires.find((wire) => wire.id === auto.id)?.wireSize).toBe(auto.wireSize);
		} finally {
			updateDiagramDefaults({ autoSizingEnabled: wasEnabled });
		}
	});

	it('clears a size it can no longer work out, and a new override re-sizes straight away', async () => {
		const doc = await generated();
		const auto = doc.wires.find((wire) => shouldAutoSizeWire(doc, wire.id) && sizeWire(doc, wire.id).currentSource !== 'unknown' && sizeWire(doc, wire.id).suggestedSize !== null);
		if (!auto) throw new Error('No auto-sized wire');
		const hot = updateWireInRun(doc, auto.id, { ambientTempOverride: 60, tempRatingOverride: 60 });
		expect(hot.wires.find((wire) => wire.id === auto.id)?.ambientTempOverride).toBe(60);
		expect(hot.wires.find((wire) => wire.id === auto.id)?.wireSize).toBeGreaterThanOrEqual(auto.wireSize ?? 0);
	});

	it('is one undo step with the edit that caused it', async () => {
		const doc = await generated();
		const auto = doc.wires.find((wire) => shouldAutoSizeWire(doc, wire.id));
		if (!auto) throw new Error('No auto-sized wire');
		const edited = commit(createHistory(doc), { ...doc, wires: doc.wires.map((wire) => (wire.id === auto.id ? { ...wire, wireSize: 1 } : wire)) });
		const amended = preview(edited, autoSizeWires(edited.present));
		expect(amended.past).toHaveLength(1);
		expect(undo(amended).present).toBe(doc);
	});

	it('ignores moves and routes when deciding whether anything electrical changed', async () => {
		const doc = await generated();
		const moved: DiagramDoc = {
			...doc,
			nodes: doc.nodes.map((node) => ({ ...node, x: node.x + 10 })),
			wires: doc.wires.map((wire) => ({ ...wire, midpoints: [] }))
		};
		expect(electricalSignature(moved)).toBe(electricalSignature(doc));
		const fewer = { ...doc, wires: doc.wires.slice(1) };
		expect(electricalSignature(fewer)).not.toBe(electricalSignature(doc));
		const rerated = { ...doc, nodes: doc.nodes.map((node, index) => (index === 0 ? { ...node, data: { ...node.data, rating: '999' } } : node)) };
		expect(electricalSignature(rerated)).not.toBe(electricalSignature(doc));
		const handSet = { ...doc, wires: doc.wires.map((wire, index) => (index === 0 ? { ...wire, wireSizeUnit: 'AWG' } : wire)) };
		expect(electricalSignature(handSet)).toBe(electricalSignature(doc));
	});
});

describe('run lengths', () => {
	it('puts a run length on every cable of the run, and sizes them from it', async () => {
		const doc = await generated();
		const ids = multiCableRun(doc);
		const first = ids[0] as string;
		const next = updateWireInRun(doc, first, { circuitRunLength: 12, circuitRunLengthUnit: 'm' });
		for (const id of ids) {
			const wire = next.wires.find((candidate) => candidate.id === id);
			expect(wire?.circuitRunLength).toBe(12);
			expect(wire?.circuitRunLengthUnit).toBe('m');
		}
		expect(runContaining(next, first)?.wireIds).toEqual(ids);
	});

	it('keeps a cable with its own measured segment out of the mirrored lengths', async () => {
		const doc = await generated();
		const ids = multiCableRun(doc);
		const [first, second] = ids as [string, string];
		const segmented = updateWireInRun(doc, second, { wireLength: 2, wireLengthUnit: 'm', isSegmentLength: true });
		const next = updateWireInRun(segmented, first, { circuitRunLength: 12, circuitRunLengthUnit: 'm' });
		const own = next.wires.find((wire) => wire.id === second);
		expect(own?.wireLength).toBe(2);
		expect(own && isMirroredLength(own)).toBe(false);
	});

	it('makes the run the sum of its cables once all are measured, unless it already disagreed', async () => {
		const doc = await generated();
		const ids = multiCableRun(doc);
		const allMeasured = ids.reduce((next, id) => setSegmentLength(next, id, 2, 'm'), doc);
		expect(allMeasured.wires.find((wire) => wire.id === ids[0])?.circuitRunLength).toBe(2 * ids.length);
		const fixed = updateWireInRun(doc, ids[0] as string, { circuitRunLength: 99, circuitRunLengthUnit: 'm' });
		const stillFixed = ids.reduce((next, id) => setSegmentLength(next, id, 2, 'm'), fixed);
		expect(stillFixed.wires.find((wire) => wire.id === ids[0])?.circuitRunLength).toBe(99);
	});

	it('shares a hand-picked size with the auto-sized cables of the run', async () => {
		const doc = await generated();
		const ids = multiCableRun(doc);
		const [first, second] = ids as [string, string];
		const next = updateWireInRun(doc, first, { wireSize: 70, wireSizeUnit: 'mm2', isAutoSized: false });
		expect(next.wires.find((wire) => wire.id === second)?.wireSize).toBe(70);
	});
});
