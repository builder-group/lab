import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { cableLength, costEstimateToCsv, estimateCost } from '@/modules/costs/estimate';
import { fileBaseName } from '@/modules/diagram/export';
import { parseDiagramFile } from '@/modules/diagram/storage';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';
import reference from '@/modules/generator/reference-systems.json';
import { getDiagramDefaults, updateDiagramDefaults } from '@/modules/settings/store';
import { buildSchedules, scheduleUnits } from './schedules';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};
const system = async (standard: 'iec' | 'nec') => (await generateSystem({ ...reference[0]?.spec, standard } as SystemSpec, source)).doc;

describe('settings reach every output', () => {
	const before = getDiagramDefaults();
	afterEach(() => updateDiagramDefaults(before));

	it('schedules follow the unit setting, not the standard', async () => {
		const doc = await system('iec');
		const measured = { ...doc, wires: doc.wires.map((wire) => ({ ...wire, wireLength: 3, wireLengthUnit: 'm' as const })) };
		updateDiagramDefaults({ unitSystem: 'metric', preferredUnit: 'mm2' });
		const metric = buildSchedules(measured).cables.map((row) => row.terminations);
		updateDiagramDefaults({ unitSystem: 'imperial', preferredUnit: 'AWG' });
		const imperial = buildSchedules(measured).cables.map((row) => row.terminations);
		expect(metric.length).toBeGreaterThan(0);
		expect(imperial.length).toBe(metric.length);
		expect(scheduleUnits('imperial').imperial).toBe(true);
		expect(imperial.join()).not.toBe(metric.join());
	});

	it('schedule colours follow the colour setting the drawing uses', async () => {
		const doc = await system('iec');
		const colours = () => new Set(buildSchedules(doc).cables.map((row) => row.colour));
		updateDiagramDefaults({ wireColorStandard: 'iec' });
		const iec = colours();
		updateDiagramDefaults({ wireColorStandard: 'abyc', dcNegativeColor: 'black' });
		const abyc = colours();
		expect(iec.size).toBeGreaterThan(0);
		expect(abyc.has('Black')).toBe(true);
		expect([...iec].sort()).not.toEqual([...abyc].sort());
		updateDiagramDefaults({ portColorOverrides: { 'DC-': '#123456' } });
		expect(colours().has('#123456')).toBe(true);
	});

	it('costs read in feet for someone on imperial', async () => {
		expect(cableLength(1, false)).toBe('1 m');
		expect(cableLength(1, true)).toBe('3.3 ft');
		const csv = costEstimateToCsv(estimateCost(await system('iec')), 'usd', true);
		expect(csv).toMatch(/ ft/);
		expect(csv).not.toMatch(/\d m,/);
	});
});

describe('file names', () => {
	it.each([
		['My van', 'My-van'],
		['Überführung 2', 'Überführung-2'],
		['a/b:c', 'a-b-c'],
		['   ', 'diagram']
	])('%s becomes %s', (name, stem) => expect(fileBaseName(name)).toBe(stem));
});

describe('a diagram file', () => {
	it('carries its description, folder and client', () => {
		const text = JSON.stringify({ name: 'A', description: 'Van', folderId: 'f', clientId: 'c', doc: { version: 1, nodes: [], wires: [] } });
		expect(parseDiagramFile(text).details).toEqual({ description: 'Van', folderId: 'f', clientId: 'c' });
		expect(parseDiagramFile(JSON.stringify({ doc: { version: 1, nodes: [], wires: [] } })).details).toBeUndefined();
	});
});
