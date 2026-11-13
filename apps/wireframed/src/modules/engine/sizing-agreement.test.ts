import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawCalculatorSpec } from '@/modules/calculators/draw/draw';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { partsOf, pasteParts, type DiagramDoc } from '@/modules/diagram';
import type { StandardId } from '@/modules/electrical';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';
import reference from '@/modules/generator/reference-systems.json';
import { recalculateFuses, sizeSystem, validateDiagram } from './diagram';
import { autoSizeWires, recalculateWires, settleFusesAround } from './wire-sizing';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const UNDERSIZED = 'R-41';
const STANDARDS: StandardId[] = ['iec', 'abyc', 'nec'];
const undersized = (doc: DiagramDoc): string[] =>
	validateDiagram(doc)
		.filter((issue) => issue.ruleId === UNDERSIZED)
		.map((issue) => issue.message);
const sizes = (doc: DiagramDoc): string[] => doc.wires.map((wire) => `${wire.id} ${wire.wireSize} ${wire.wireSizeUnit}`);

const wireSizeSpec = (cableMm2: number, cableUnit: 'mm2' | 'AWG') => ({
	kind: 'circuit' as const,
	voltage: 12,
	amps: 30,
	lengthM: 3,
	continuous: true,
	fuse: { family: 'blade', ratingA: 40 },
	cableMm2,
	cableUnit,
	cable: { voltageDropOverride: 3, tempRatingOverride: 90, ambientTempOverride: 30, groupedCircuitsOverride: 1, installationMethodOverride: 'raceway' }
});

/** What the editor does after a paste: settle fuses around the new wires, then re-check cables. */
function paste(doc: DiagramDoc, other: DiagramDoc): DiagramDoc {
	const known = new Set(doc.wires.map((wire) => wire.id));
	const pasted = pasteParts(doc, partsOf(other, other.nodes.map((node) => node.id)), { x: 4000, y: 4000 }).doc;
	return autoSizeWires(settleFusesAround(pasted, pasted.wires.filter((wire) => !known.has(wire.id)).map((wire) => wire.id)));
}

describe('a drawn circuit keeps what the calculator said', () => {
	it('recalculating under NEC leaves the wires at the size the checks want', async () => {
		const { doc } = await drawCalculatorSpec(wireSizeSpec(21.15, 'AWG'), source, 'nec', 'AWG');
		expect(undersized(doc)).toEqual([]);
		expect(doc.wires.slice(0, 3).map((wire) => wire.wireSize)).toEqual([21.15, 21.15, 21.15]);
		const recalculated = recalculateWires(doc);
		expect(sizes(recalculated)).toEqual(sizes(doc));
		expect(undersized(recalculated)).toEqual([]);
		expect(undersized(recalculateWires(doc, true))).toEqual([]);
	});

	it("keeps the calculator's fuse and counts it as chosen", async () => {
		const { doc } = await drawCalculatorSpec(wireSizeSpec(21.15, 'AWG'), source, 'nec', 'AWG');
		const rating = (current: DiagramDoc) => current.nodes.find((node) => /fuse/.test(node.componentId))?.modelProperties?.find((property) => property.id === 'rated-current')?.value;
		expect(rating(doc)).toBe('40 A');
		expect(rating(sizeSystem(doc).doc)).toBe('40 A');
		expect(rating(recalculateFuses(doc).doc)).toBe('40 A');
	});

	it('pasting something unrelated leaves its fuse and cables alone', async () => {
		const { doc } = await drawCalculatorSpec(wireSizeSpec(21.15, 'AWG'), source, 'nec', 'AWG');
		const { doc: other } = await drawCalculatorSpec({ kind: 'circuit', voltage: 12, amps: 8, lengthM: 2, fuse: { family: 'blade', ratingA: 15 } }, source, 'nec', 'AWG');
		const after = paste(doc, other);
		expect(after.wires.slice(0, doc.wires.length).map((wire) => wire.wireSize)).toEqual(doc.wires.map((wire) => wire.wireSize));
		expect(undersized(after)).toEqual([]);
	});

	it('a new wire leaves a separate circuit\'s unrated fuse alone', async () => {
		const { doc } = await drawCalculatorSpec(wireSizeSpec(21.15, 'AWG'), source, 'nec', 'AWG');
		const unrated = {
			...doc,
			nodes: doc.nodes.map((node) => ({ ...node, modelProperties: node.modelProperties?.map(({ calculationInfo: _info, ...property }) => property) }))
		};
		const { doc: other } = await drawCalculatorSpec({ kind: 'circuit', voltage: 12, amps: 8, lengthM: 2, fuse: { family: 'blade', ratingA: 15 } }, source, 'nec', 'AWG');
		const after = paste(unrated, other);
		expect(after.wires.slice(0, doc.wires.length).map((wire) => wire.wireSize)).toEqual(doc.wires.map((wire) => wire.wireSize));
	});

	it.each([
		['mm2', 16],
		['AWG', 21.15]
	] as const)('draws the calculator\'s size in %s under NEC', async (unit, size) => {
		const { doc } = await drawCalculatorSpec(wireSizeSpec(size, unit), source, 'nec', unit);
		expect(doc.wires.slice(1, 3).map((wire) => [wire.wireSize, wire.wireSizeUnit])).toEqual([
			[size, unit],
			[size, unit]
		]);
		expect(undersized(doc)).toEqual([]);
		expect(undersized(recalculateWires(doc))).toEqual([]);
	});
});

describe('a drawn battery bank', () => {
	it.each([
		['chained', { kind: 'bank' as const, count: 4, series: 1, batteryVoltage: 12, batteryAh: 100, chemistry: 'lithium', parallelMode: 'daisy-chain' }],
		['on busbars', { kind: 'bank' as const, count: 4, series: 2, batteryVoltage: 12, batteryAh: 100, chemistry: 'lithium', parallelMode: 'busbar' }]
	])('%s has every cable sized and given a length', async (_, spec) => {
		for (const standard of STANDARDS) {
			const { doc } = await drawCalculatorSpec(spec, source, standard);
			expect(doc.wires.filter((wire) => !wire.wireSize)).toEqual([]);
			const reopened = autoSizeWires(doc);
			expect(reopened.wires.filter((wire) => !wire.wireSize)).toEqual([]);
			const rules = validateDiagram(reopened).map((issue) => issue.ruleId);
			expect(rules).not.toContain('R-21');
			expect(rules).not.toContain('R-36');
			expect(rules).not.toContain(UNDERSIZED);
		}
	});
});

describe('after any recalculation no cable is undersized', () => {
	const specs = reference.map((entry) => entry.spec as unknown as Omit<SystemSpec, 'standard'>);
	it('has systems to check', () => expect(specs.length).toBeGreaterThan(0));
	for (const standard of STANDARDS) {
		it.each(specs.map((spec, index) => [index, spec] as const))(`${standard} system %i`, async (_, spec) => {
			const { doc } = await generateSystem({ ...spec, standard } as SystemSpec, source);
			expect(undersized(doc)).toEqual([]);
			expect(undersized(recalculateWires(doc))).toEqual([]);
			expect(undersized(recalculateWires(doc, true))).toEqual([]);
			expect(undersized(autoSizeWires(doc))).toEqual([]);
			expect(undersized(sizeSystem(doc).doc)).toEqual([]);
			expect(undersized(recalculateWires(recalculateFuses(doc).doc))).toEqual([]);
			expect(undersized(recalculateWires(recalculateFuses(doc, true).doc))).toEqual([]);
			// A generated system is settled, so re-checking it is no change at all.
			expect(sizes(recalculateWires(doc))).toEqual(sizes(doc));
		});

		it(`${standard} pasting a circuit leaves the rest of a system alone`, async () => {
			const [first] = specs;
			const { doc } = await generateSystem({ ...first, standard } as SystemSpec, source);
			const { doc: other } = await drawCalculatorSpec({ kind: 'circuit', voltage: 12, amps: 8, lengthM: 2, fuse: { family: 'blade', ratingA: 15 } }, source, standard);
			const after = paste(doc, other);
			expect(sizes({ ...after, wires: after.wires.slice(0, doc.wires.length) })).toEqual(sizes(doc));
			expect(undersized(after)).toEqual([]);
		});
	}
});
