import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram/types';
import { validateDiagram } from '@/modules/engine';
import type { DesignData, GeneratorSource } from '@/modules/generator/index';
import { drawCalculatorSpec, type DrawSpec } from './draw';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const safetyOf = (doc: DiagramDoc): string[] =>
	validateDiagram(doc)
		.filter((issue) => issue.severity === 'safety')
		.map((issue) => `${issue.ruleId}: ${issue.message}`);
const count = (doc: DiagramDoc, pattern: RegExp): number => doc.nodes.filter((node) => pattern.test(node.componentId)).length;
const rated = (doc: DiagramDoc, pattern: RegExp): (string | number | undefined)[] =>
	doc.nodes.filter((node) => pattern.test(node.componentId)).map((node) => node.modelProperties?.find((property) => property.id === 'rated-current')?.value as string | undefined);

const CASES: [string, DrawSpec][] = [
	['wire size', { kind: 'circuit', voltage: 12, amps: 30, lengthM: 3, continuous: true, fuse: { family: 'midi', ratingA: 40 }, cableMm2: 16, cableUnit: 'mm2' }],
	['fuse size', { kind: 'circuit', voltage: 24, amps: 8, lengthM: 2, fuse: { family: 'blade', ratingA: 15 } }],
	['bank, chained', { kind: 'bank', count: 4, series: 2, batteryVoltage: 12, batteryAh: 100, chemistry: 'lithium', parallelMode: 'daisy-chain' }],
	['bank, on busbars', { kind: 'bank', count: 4, series: 1, batteryVoltage: 12, batteryAh: 100, chemistry: 'agm', parallelMode: 'busbar' }],
	['solar', { kind: 'solar', batteryVoltage: 12, panelW: 200, vmp: 20, imp: 10, voc: 24, isc: 10.5, count: 4, series: 2, pvLengthM: 5, pvCableMm2: 6, pvCableUnit: 'mm2', pvBreakerA: 32, combineMode: 'mc4', fuseStrings: false }],
	['inverter', { kind: 'inverter', voltage: 12, batteryAh: 200, inverterW: 1500, fuse: { family: 'mega', ratingA: 200 }, appliances: [{ label: 'Kettle', watts: 1000 }, { label: 'Laptop', watts: 60 }], lengthM: 2, cableMm2: 50, cableUnit: 'mm2' }],
	['dc-dc', { kind: 'dcdc', chargerAmps: 30, alternatorAmps: 90, batteryAh: 100, chemistry: 'lifepo4', bankVoltage: 12, vehicleLengthM: 4, bankLengthM: 1, vehicleSide: { mm2: 16, unit: 'mm2', fuseA: 50 }, bankSide: { mm2: 16, unit: 'mm2', fuseA: 50 } }],
	['shore', { kind: 'shore', chargerAmps: 30, batteryAh: 200, chemistry: 'agm', voltage: 12, mainsVoltage: 230 }],
	['energy budget', { kind: 'energy', voltage: 12, chemistry: 'lifepo4', ah: 200, loads: [{ label: 'Fridge', watts: 45 }, { label: 'Lights', watts: 20 }, { label: 'Kettle', watts: 800, ac: true }], solarW: 200, dcdcA: 30 }]
];

describe('every calculator draws a circuit', () => {
	it.each(CASES)('%s has no safety issues', async (_, spec) => {
		const { doc, name } = await drawCalculatorSpec(spec, source);
		expect(doc.nodes.length).toBeGreaterThan(1);
		expect(doc.wires.length).toBeGreaterThan(0);
		expect(name).toBeTruthy();
		expect(safetyOf(doc)).toEqual([]);
	});
});

describe('under the standard picked on the page', () => {
	it.each(CASES)('%s works with US mains and cable', async (_, spec) => {
		const { doc } = await drawCalculatorSpec(spec.kind === 'shore' ? { ...spec, mainsVoltage: 120 } : spec, source, 'nec');
		expect(doc.settings?.installationStandard).toBe('nec');
		expect(safetyOf(doc)).toEqual([]);
	});

	it('picks parts for the bank voltage asked for', async () => {
		const { doc } = await drawCalculatorSpec({ kind: 'shore', chargerAmps: 50, batteryAh: 200, chemistry: 'lithium', voltage: 24, mainsVoltage: 230 }, source);
		expect(doc.nodes.some((node) => node.componentId === 'smart-charger-acdc')).toBe(true);
	});
});

describe('uses the calculator spec', () => {
	it('draws battery, fuse and load with the calculated fuse and cable', async () => {
		const { doc } = await drawCalculatorSpec(CASES[0]?.[1] as DrawSpec, source);
		expect(count(doc, /midi-fuse/)).toBe(1);
		expect(count(doc, /custom-dc/)).toBe(1);
		expect(rated(doc, /midi-fuse/)).toEqual(['40 A']);
		expect(doc.wires.filter((wire) => wire.wireLength === 3 && wire.wireSize === 16)).toHaveLength(2);
		expect(doc.wires.filter((wire) => wire.wireLength === 3)).toHaveLength(2);
	});

	it('wires a bank as the chosen strings', async () => {
		const { doc, name } = await drawCalculatorSpec(CASES[2]?.[1] as DrawSpec, source);
		expect(name).toBe('24 V 200 Ah battery bank');
		expect(count(doc, /lithium-battery/)).toBe(4);
		expect(count(doc, /class-t-fuse/)).toBe(1);
	});

	it('puts a fuse on every string when parallel strings go to busbars', async () => {
		const { doc } = await drawCalculatorSpec(CASES[3]?.[1] as DrawSpec, source);
		expect(count(doc, /midi-fuse/)).toBe(4);
		expect(count(doc, /^busbar$/)).toBe(2);
	});

	it('draws the panels in the chosen strings', async () => {
		const { doc } = await drawCalculatorSpec(CASES[4]?.[1] as DrawSpec, source);
		expect(count(doc, /monocrystalline-panel/)).toBe(4);
		expect(rated(doc, /pv-mcb/)).toEqual(['32 A']);
	});

	it('puts each appliance on the AC side', async () => {
		const { doc } = await drawCalculatorSpec(CASES[5]?.[1] as DrawSpec, source);
		expect(doc.nodes.filter((node) => node.componentId === 'custom-ac').map((node) => node.label).sort()).toEqual(['Kettle', 'Laptop']);
		expect(rated(doc, /mega-fuse/)).toContain('200 A');
	});

	it('says when a mains load needed an inverter the budget did not ask for', async () => {
		const { doc } = await drawCalculatorSpec(CASES[8]?.[1] as DrawSpec, source);
		expect(count(doc, /^inverter$/)).toBe(1);
		expect(doc.notes?.some((note) => note.includes('mains loads'))).toBe(true);
		expect(doc.nodes.filter((node) => node.componentId === 'custom-dc').map((node) => node.label).sort()).toEqual(['Fridge', 'Lights']);
	});

	it('shares the last way when the loads outrun a fuse box', async () => {
		const loads = Array.from({ length: 14 }, (_, index) => ({ label: `Load ${index + 1}`, watts: 10 }));
		const { doc } = await drawCalculatorSpec({ kind: 'energy', voltage: 12, chemistry: 'agm', ah: 100, loads }, source);
		expect(doc.nodes.some((node) => node.label === 'Other loads')).toBe(true);
		expect(count(doc, /custom-dc/)).toBe(10);
		expect(doc.notes?.some((note) => note.includes('ten ways'))).toBe(true);
	});
});
