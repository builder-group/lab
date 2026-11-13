import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import exportsFixture from '@/modules/exports/export-cases.json';
import { bundleOffer } from './bundle-offer';
import offers from './bundle-offer-cases.json';
import { importDiagramFile, type CatalogSource } from './legacy-import';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

describe.each(offers.map((entry, index) => [entry.headline, entry, index] as const))('bundle offers: %s', (_, expected, index) => {
	it('offers the same wires under the same name, for every wire', async () => {
		const { doc } = await importDiagramFile(JSON.stringify(exportsFixture.schedules[index]?.system), source);
		const found = Object.fromEntries(
			doc.wires.flatMap((wire) => {
				const offer = bundleOffer(doc, wire.id);
				return offer ? [[wire.id, offer]] : [];
			})
		);
		expect(found).toEqual(expected.offers);
	});
});
