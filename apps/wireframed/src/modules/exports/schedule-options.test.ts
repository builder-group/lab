import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { convertLegacyDocument, type CatalogSource, type LegacyDocument } from '@/modules/diagram/legacy-import';
import { buildMaterials } from './materials';
import { chooseSaveTarget, csvBlob, FILE_KINDS, saveDiagramJson, saveFile } from './save';
import { applyPreset, buildScheduleCsv, csvCell, matchingPreset, MATERIAL_PRESETS } from './schedule-csv';
import { buildSchedules } from './schedules';
import reference from './export-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const catalog: CatalogSource = {
	loadPalette: () => Promise.resolve(palette),
	loadLibrary: (componentId) => Promise.resolve(readJson<ComponentLibrary>(`data/models/${componentId}.json`))
};

const loadDoc = () => convertLegacyDocument((reference.schedules[1] as (typeof reference.schedules)[number]).system as unknown as LegacyDocument, catalog);

function sectionLines(csv: string, title: string): string[] | undefined {
	return csv
		.split('\r\n\r\n')
		.map((block) => block.split('\r\n'))
		.find((lines) => lines[0] === title)
		?.slice(1);
}

const headerOf = (csv: string, title: string): string[] => (sectionLines(csv, title)?.[0] ?? '').split(',');

describe('column choices', () => {
	it('applies the presets, and recognises them again', () => {
		expect(MATERIAL_PRESETS.map((preset) => preset.id)).toEqual(['internal', 'client', 'purchase-order']);
		for (const preset of MATERIAL_PRESETS) expect(matchingPreset(applyPreset({ id: false }, preset.id))).toBe(preset.id);
		expect(applyPreset({ id: false, 'materials.brand': false }, 'internal')).toEqual({ id: false });
		expect(matchingPreset({ 'materials.brand': false })).toBeNull();
	});

	it('leaves out what a preset hides, and only that', async () => {
		const doc = await loadDoc();
		const material = buildMaterials(doc, { palette });
		const csv = (preset: string): string =>
			buildScheduleCsv(buildSchedules(doc), {
				projectName: 'Van',
				generatedAt: new Date(2026, 0, 2),
				sections: { cables: false, protection: false, materials: true },
				columns: applyPreset({}, preset),
				materials: { ...material, iso: 'GBP' }
			});
		expect(headerOf(csv('client'), 'BILL OF MATERIALS')).toEqual(['Category', 'Item', 'Brand', 'Specification', 'Quantity', 'Unit', 'Unit Price (GBP)', 'Line Price (GBP)']);
		expect(headerOf(csv('purchase-order'), 'BILL OF MATERIALS')).toEqual(['Category', 'Item', 'Brand', 'Specification', 'Quantity', 'Unit', 'Supplier', 'SKU / Part No', 'Unit Cost (GBP)', 'Line Cost (GBP)', 'Notes']);
		expect(headerOf(csv('internal'), 'BILL OF MATERIALS')).toHaveLength(15);
		expect(sectionLines(csv('client'), 'CABLE SCHEDULE')).toBeUndefined();
	});

	it('honours ticked columns and the section choice', async () => {
		const doc = await loadDoc();
		const csv = buildScheduleCsv(buildSchedules(doc), {
			projectName: 'Van',
			generatedAt: new Date(2026, 0, 2),
			sections: { cables: true, protection: false, materials: false },
			columns: { from: false, notes: false }
		});
		const header = headerOf(csv, 'CABLE SCHEDULE');
		expect(header).not.toContain('From');
		expect(header).not.toContain('Notes');
		expect(header).toContain('To');
		expect(sectionLines(csv, 'PROTECTION & ISOLATION SCHEDULE')).toBeUndefined();
	});

	it('takes prices, suppliers and part numbers from the price book', async () => {
		const doc = await loadDoc();
		const { rows, totals } = buildMaterials(doc, {
			palette,
			priceFor: (keys) => (keys.some((key) => key.startsWith('cable:')) ? { cost: 1, price: 2, supplier: 'Cables Ltd', sku: 'CB-1' } : null)
		});
		const cable = rows.find((row) => row.category === 'cable');
		expect(cable).toMatchObject({ unitCostMinor: 100, unitSellMinor: 200, supplier: 'Cables Ltd', sku: 'CB-1', source: 'Price book', marginPct: 50 });
		expect(totals.costed).toBeGreaterThan(0);
		expect(totals.marginMinor).toBeGreaterThan(0);
	});

	it('quotes cells that need it', () => {
		expect(csvCell('plain')).toBe('plain');
		expect(csvCell('a, b')).toBe('"a, b"');
		expect(csvCell('say "hi"')).toBe('"say ""hi"""');
	});
});

describe('saving', () => {
	const scope = globalThis as { window?: unknown };
	const original = scope.window;
	const usePicker = (picker: unknown): void => {
		scope.window = { showSaveFilePicker: picker };
	};
	const blob = new Blob(['x']);

	afterEach(() => {
		scope.window = original;
	});

	it('writes to where the person chose', async () => {
		const written: Blob[] = [];
		usePicker(() =>
			Promise.resolve({
				createWritable: () =>
					Promise.resolve({
						write: (data: Blob) => {
							written.push(data);
							return Promise.resolve();
						},
						close: () => Promise.resolve()
					})
			})
		);
		expect(await chooseSaveTarget('a.pdf', FILE_KINDS.pdf)(blob)).toBe('saved');
		expect(written).toEqual([blob]);
	});

	const abort = () => Object.assign(new Error('no'), { name: 'AbortError' });

	it('does nothing when the person cancels the picker', async () => {
		usePicker(() => new Promise((_, reject) => setTimeout(() => reject(abort()), 150)));
		expect(await chooseSaveTarget('a.pdf', FILE_KINDS.pdf)(blob)).toBe('cancelled');
	});

	it('downloads when the browser refuses the picker before anyone could answer it', async () => {
		const downloads: string[] = [];
		vi.stubGlobal('document', {
			body: { appendChild: () => undefined },
			createElement: () => ({ click: () => downloads.push('clicked'), remove: () => undefined })
		});
		vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
		usePicker(() => Promise.reject(abort()));
		expect(await chooseSaveTarget('a.pdf', FILE_KINDS.pdf)(blob)).toBe('downloaded');
		expect(downloads).toEqual(['clicked']);
		vi.unstubAllGlobals();
	});

	it('downloads when writing to the chosen place fails', async () => {
		const downloads: string[] = [];
		vi.stubGlobal('document', {
			body: { appendChild: () => undefined },
			createElement: () => ({ click: () => downloads.push('clicked'), remove: () => undefined })
		});
		vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		usePicker(() => Promise.resolve({ createWritable: () => Promise.reject(new Error('Disk full')) }));
		expect(await chooseSaveTarget('a.pdf', FILE_KINDS.pdf)(blob)).toBe('downloaded');
		expect(downloads).toEqual(['clicked']);
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('uses the share sheet on iOS when there is no picker', async () => {
		const shared: unknown[] = [];
		scope.window = {};
		vi.stubGlobal('navigator', {
			userAgent: 'iPhone',
			canShare: () => true,
			share: (data: unknown) => {
				shared.push(data);
				return Promise.resolve();
			}
		});
		expect(await saveFile(blob, 'a.csv', FILE_KINDS.csv)).toBe('downloaded');
		expect(shared).toHaveLength(1);
		vi.unstubAllGlobals();
	});

	it('saves a diagram as JSON through the same route', async () => {
		const written: Blob[] = [];
		usePicker(() =>
			Promise.resolve({
				createWritable: () =>
					Promise.resolve({
						write: (data: Blob) => {
							written.push(data);
							return Promise.resolve();
						},
						close: () => Promise.resolve()
					})
			})
		);
		expect(await saveDiagramJson({ name: 'My van', doc: { version: 1, nodes: [], wires: [] } })).toBe('saved');
		expect(JSON.parse(await (written[0] as Blob).text()).name).toBe('My van');
	});

	it('marks a CSV as UTF-8 for Excel', async () => {
		const bytes = new Uint8Array(await csvBlob('é').arrayBuffer());
		expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});
});
