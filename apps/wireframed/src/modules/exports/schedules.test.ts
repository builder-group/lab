import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { createNode, type DiagramDoc, type DiagramNode } from '@/modules/diagram';
import { convertLegacyDocument, type CatalogSource, type LegacyDocument } from '@/modules/diagram/legacy-import';
import { buildMaterials } from './materials';
import { buildScheduleCsv } from './schedule-csv';
import { buildSchedules, scheduleUnits } from './schedules';
import { buildSpecification } from './spec';
import reference from './export-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const catalog: CatalogSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`)
};

/** Splits a CSV into its titled sections, each a list of lines. */
function sectionsOf(csv: string): Record<string, string[]> {
	const sections: Record<string, string[]> = {};
	for (const block of csv.split('\r\n\r\n')) {
		const lines = block.split('\r\n');
		const title = lines[0] as string;
		sections[title.startsWith('Project') ? 'HEAD' : title] = lines.slice(title.startsWith('Project') ? 0 : 1);
	}
	return sections;
}

describe.each(reference.schedules.map((entry) => [entry.headline, entry] as const))('builds the expected schedules: %s', (headline, entry) => {
	let ours: Record<string, string[]>;
	let doc: Awaited<ReturnType<typeof convertLegacyDocument>>;
	const theirs = sectionsOf(entry.csv);

	beforeAll(async () => {
		doc = await convertLegacyDocument(entry.system as unknown as LegacyDocument, catalog);
		const units = scheduleUnits('metric', 'mm2');
		const { rows, totals } = buildMaterials(doc, { palette: await (catalog.loadPalette as () => Promise<PaletteEntry[]>)() });
		const csv = buildScheduleCsv(buildSchedules(doc, { units }), {
			projectName: headline,
			generatedAt: new Date(2026, 0, 2),
			units,
			sections: { cables: true, protection: true, materials: true },
			materials: { rows, totals, iso: 'GBP' }
		});
		ours = sectionsOf(csv);
	});

	it('has the same system specification', () => {
		const expected = structuredClone(entry.specification);
		// The recording misses a Lynx Class-T and names the alternator's 80 A MEGA as the main fuse, which is wrong.
		const main = expected.protection.lines.find((line) => line.label === 'Main Battery Protection');
		if (main && doc.nodes.some((node) => node.componentId === 'victron-lynx-class-t-power-in')) main.value = '1 x Class-T fuse';
		expect(JSON.parse(JSON.stringify(buildSpecification(doc, entry.spec.systemVoltage)))).toEqual(expected);
	});

	it('has the same heading', () => {
		expect(ours['HEAD']).toEqual(theirs['HEAD']);
	});

	it('has the same cable schedule, row for row', () => {
		expect(ours['CABLE SCHEDULE']).toEqual(theirs['CABLE SCHEDULE']);
	});

	it('has the same bill of materials, row for row', () => {
		expect(ours['BILL OF MATERIALS']).toEqual(theirs['BILL OF MATERIALS']);
	});

	it('has the same summary', () => {
		// The recording was given no validation results to count here.
		const counted = (lines: string[] | undefined): string[] | undefined => lines?.filter((line) => !line.startsWith('Cables With Validation Issues'));
		expect(counted(ours['SUMMARY'])).toEqual(counted(theirs['SUMMARY']));
	});

	it('has the same protection schedule, row for row', () => {
		expect(ours['PROTECTION & ISOLATION SCHEDULE']).toEqual(theirs['PROTECTION & ISOLATION SCHEDULE']);
	});
});

describe('main battery protection on the specification', () => {
	const place = async (ids: string[]): Promise<DiagramDoc> => {
		const palette = await catalog.loadPalette();
		return { version: 1, nodes: ids.map((id, index) => createNode(palette.find((entry) => entry.id === id) as PaletteEntry, { x: index * 200, y: 0 })), wires: [] };
	};
	const mainLine = (doc: DiagramDoc): string | undefined =>
		buildSpecification(doc, 12).protection?.lines.find((line) => line.label === 'Main Battery Protection')?.value;

	it('names a Lynx Class-T, not the next fuse it finds', async () => {
		const doc = await place(['lithium-battery', 'victron-lynx-class-t-power-in', 'mega-fuse']);
		expect(mainLine(doc)).toMatch(/Class-T/);
	});

	it('takes the biggest fuse as the main one when there is no Class-T', async () => {
		const doc = await place(['lithium-battery', 'mega-fuse', 'mega-fuse']);
		const [, small, big] = doc.nodes as [DiagramNode, DiagramNode, DiagramNode];
		small.data['rating'] = '80A';
		small.modelProperties = [{ id: 'rated-current', name: 'Rated Current', value: '80 A' } as never];
		big.data['rating'] = '200A';
		big.modelProperties = [{ id: 'rated-current', name: 'Rated Current', value: '200 A' } as never];
		expect(mainLine(doc)).toBe('MEGA fuse (200A)');
	});
});
