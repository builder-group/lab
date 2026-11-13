import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { convertLegacyDocument, type CatalogSource, type LegacyDocument } from '@/modules/diagram/legacy-import';
import { buildSuppliesCsv, type SupplyOptions } from './supplies';
import exportCases from './export-cases.json';
import reference from './supplies-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const catalog: CatalogSource = {
	loadPalette: async () => palette,
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};
const stampless = (csv: string): string => csv.replace(/^Generated:.*$/m, 'Generated:');

describe.each(reference.systems.map((system) => [system.headline, system] as const))('supplies list: %s', (headline, system) => {
	it.each(reference.options.map((options, index) => [`${options.currency}, ${options.unitSystem}, prices ${options.showPrices}`, options, index] as const))('%s', async (_name, options, index) => {
		const entry = exportCases.schedules.find((candidate) => candidate.headline === headline);
		const doc = await convertLegacyDocument(entry?.system as unknown as LegacyDocument, catalog);
		const ours = stampless(buildSuppliesCsv(doc, palette, headline, options as SupplyOptions)).split('\n');
		const theirs = (system.csv[index] as string).split('\n');
		expect(ours.filter((line) => !theirs.includes(line))).toEqual([]);
		expect(theirs.filter((line) => !ours.includes(line))).toEqual([]);
		expect(ours).toEqual(theirs);
	});
});
