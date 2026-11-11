import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { rememberComponentLibrary, type ComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import { importDiagramFile, type CatalogSource } from '@/modules/diagram/legacy-import';
import cases from './breaker-settle-cases.json';
import { recalculateFuses, settleFuseOn } from '.';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

describe('fuses settle with their breaker ranges', () => {
	beforeAll(() => {
		for (const { fuseId } of cases) rememberComponentLibrary(fuseId, readJson<ComponentLibrary>(`data/models/${fuseId}.json`));
	});
	const summary = (node: { modelId?: string; data: Record<string, unknown> } | undefined) => ({
		model: node?.modelId ?? null,
		rating: node?.data['rating'] ?? null,
		modelWarning: node?.data['modelWarning'] ?? null
	});

	it.each(cases.map((entry) => [`${entry.fuseId} on ${entry.amps} A`, entry] as const))('%s, across the diagram', async (_, entry) => {
		const { doc } = await importDiagramFile(JSON.stringify({ ...entry.system, version: 1 }), source);
		const next = recalculateFuses(doc, true).doc;
		expect(summary(next.nodes.find((node) => node.id === `part-${entry.fuseId}`))).toEqual(entry.fitted);
	});

	it.each(cases.map((entry) => [`${entry.fuseId} on ${entry.amps} A`, entry] as const))('%s, on the part alone', async (_, entry) => {
		const { doc } = await importDiagramFile(JSON.stringify({ ...entry.system, version: 1 }), source);
		const next = settleFuseOn(doc, `part-${entry.fuseId}`);
		expect(summary(next.nodes.find((node) => node.id === `part-${entry.fuseId}`))).toEqual(entry.fitted);
	});

	it('fits the model once its library is to hand, and keeps the part where it is', async () => {
		const entry = cases[0] as (typeof cases)[number];
		const { doc } = await importDiagramFile(JSON.stringify({ ...entry.system, version: 1 }), source);
		const before = doc.nodes.find((node) => node.id === `part-${entry.fuseId}`);
		const after = recalculateFuses(doc, true).doc.nodes.find((node) => node.id === `part-${entry.fuseId}`);
		expect([after?.x, after?.y]).toEqual([before?.x, before?.y]);
		expect(after?.subtitle).toBeTruthy();
		expect(after?.modelProperties?.find((property) => property.id === 'rated-current')?.value).toBe(entry.answer?.value);
	});
});
