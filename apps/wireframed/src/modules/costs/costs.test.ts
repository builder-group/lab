import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { importDiagramFile } from '@/modules/diagram/legacy-import';
import exportsFixture from '@/modules/exports/export-cases.json';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';
import reference from '@/modules/generator/reference-systems.json';
import { costEstimateToCsv, estimateCost, formatMoney } from './estimate';
import terminalLines from './terminal-line-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) =>
		readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};
const round = (value: number): number => Math.round(value * 100) / 100;

describe.each(reference.map((entry) => [entry.headline, entry] as const))('costs: %s', (_, expected) => {
	const generate = async () => estimateCost((await generateSystem({ ...expected.spec, standard: 'iec' } as SystemSpec, source)).doc);

	it('prices every part the same', async () => {
		const estimate = await generate();
		expect(estimate.parts.map((line) => [line.label, line.count, round(line.cost.gbp)]).sort()).toEqual([...expected.costs.parts].sort());
		expect(estimate.unpriced.sort()).toEqual([...expected.costs.unpriced].sort());
	});

	it('estimates wiring the same', async () => {
		expect(round((await generate()).wiringTotal.gbp)).toBe(expected.costs.wiringGbp);
	});

	it('estimates consumables the same', async () => {
		expect(round((await generate()).consumablesTotal.gbp)).toBe(expected.costs.consumablesGbp);
	});

	it('reaches the same total', async () => {
		expect(round((await generate()).total.gbp)).toBeCloseTo(expected.costs.totalGbp, 1);
	});
});

describe.each(terminalLines.map((entry, index) => [entry.headline, entry, index] as const))('terminal lines: %s', (_, expected, index) => {
	const summary = (estimate: ReturnType<typeof estimateCost>) =>
		estimate.consumables.map((line) => ({
			kind: line.kind,
			connectorType: line.connectorType ?? null,
			description: line.description,
			quantity: line.quantity,
			wireSize: line.wireSize,
			studSize: line.studSize ?? null
		}));

	it('from a generated system', async () => {
		const spec = reference[index]?.spec as SystemSpec;
		expect(summary(estimateCost((await generateSystem({ ...spec, standard: 'iec' }, source)).doc))).toEqual(expected.lines);
	});

	it('from a recorded system', async () => {
		const system = exportsFixture.schedules[index]?.system;
		const { doc } = await importDiagramFile(JSON.stringify(system), source);
		expect(summary(estimateCost(doc))).toEqual(expected.lines);
	});
});

describe('estimate output', () => {
	it('formats money for each currency', () => {
		const value = { gbp: 1234.5, usd: 12.5, eur: 3 };
		expect(formatMoney(value, 'gbp')).toBe('£1,235');
		expect(formatMoney(value, 'usd')).toBe('$12.50');
		expect(formatMoney(value, 'eur')).toBe('€3.00');
	});

	it('writes a parts list a spreadsheet can open', async () => {
		const [first] = reference;
		const { doc } = await generateSystem({ ...first?.spec, standard: 'iec' } as SystemSpec, source);
		const csv = costEstimateToCsv(estimateCost(doc), 'gbp');
		const [header, ...rows] = csv.trim().split('\n');
		expect(header).toBe('Section,Item,Detail,Quantity,Estimate (GBP)');
		expect(rows.some((row) => row.startsWith('Part,'))).toBe(true);
		expect(rows.at(-1)).toMatch(/^Total,,,,\d/);
	});

	it('quotes cells that contain commas', async () => {
		const estimate = estimateCost({ version: 1, nodes: [], wires: [] });
		const csv = costEstimateToCsv({ ...estimate, unpriced: ['Fuse, large'] }, 'gbp');
		expect(csv).toContain('"Fuse, large"');
	});
});
