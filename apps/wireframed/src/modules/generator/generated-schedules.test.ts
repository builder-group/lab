import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram';
import { buildMaterials } from '@/modules/exports/materials';
import { buildScheduleCsv } from '@/modules/exports/schedule-csv';
import { buildSchedules, scheduleUnits } from '@/modules/exports/schedules';
import reference from '@/modules/exports/export-cases.json';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from './index';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;

const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) =>
		readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

function sectionsOf(csv: string): Record<string, string[]> {
	const sections: Record<string, string[]> = {};
	for (const block of csv.split('\r\n\r\n')) {
		const lines = block.split('\r\n');
		const title = lines[0] as string;
		sections[title.startsWith('Project') ? 'HEAD' : title] = lines.slice(title.startsWith('Project') ? 0 : 1);
	}
	return sections;
}

// The recorded rows are compared against the system the generator builds, not a recorded system through the importer.
describe.each(reference.schedules.map((entry) => [entry.headline, entry] as const))('generated schedules: %s', (headline, entry) => {
	let ours: Record<string, string[]>;
	let doc: DiagramDoc;
	const theirs = sectionsOf(entry.csv);

	beforeAll(async () => {
		({ doc } = await generateSystem({ ...entry.spec, standard: 'iec' } as SystemSpec, source));
		const units = scheduleUnits('metric', 'mm2');
		const { rows, totals } = buildMaterials(doc, { palette: await source.loadPalette() });
		const csv = buildScheduleCsv(buildSchedules(doc, { units }), {
			projectName: headline,
			generatedAt: new Date(2026, 0, 2),
			units,
			sections: { cables: true, protection: true, materials: true },
			materials: { rows, totals, iso: 'GBP' }
		});
		ours = sectionsOf(csv);
	});

	it('has the same cable schedule, row for row', () => {
		expect(ours['CABLE SCHEDULE']).toEqual(theirs['CABLE SCHEDULE']);
	});

	it('has the same protection schedule, row for row', () => {
		expect(ours['PROTECTION & ISOLATION SCHEDULE']).toEqual(theirs['PROTECTION & ISOLATION SCHEDULE']);
	});

	it('has the same bill of materials, row for row', () => {
		expect(ours['BILL OF MATERIALS']).toEqual(theirs['BILL OF MATERIALS']);
	});

	it('lays the parts out as expected', () => {
		const shape = (nodes: { componentId: string; x: number; y: number; width: number; height: number; sides: string[] }[]) => {
			const left = Math.min(...nodes.map((node) => node.x));
			const top = Math.min(...nodes.map((node) => node.y));
			return nodes
				.map((node) => ({ key: `${node.componentId} ${node.width}x${node.height} ${node.sides.join(' ')}`, x: node.x - left, y: node.y - top }))
				.sort((a, b) => a.key.localeCompare(b.key) || a.y - b.y || a.x - b.x);
		};
		const theirNodes = entry.system.nodes.map((node) => ({
			componentId: node.data.componentId as string,
			x: node.x,
			y: node.y,
			width: node.data.width as number,
			height: node.data.height as number,
			sides: node.ports.map((port) => `${port.type}:${port.placement.side}`)
		}));
		const ourNodes = doc.nodes.map((node) => ({ componentId: node.componentId, x: node.x, y: node.y, width: node.width, height: node.height, sides: node.ports.map((port) => `${port.type}:${port.side}`) }));
		const expected = shape(theirNodes);
		const placed = shape(ourNodes);
		expect(placed.map((node) => node.key)).toEqual(expected.map((node) => node.key));
		placed.forEach((node, index) => {
			const other = expected[index] as (typeof expected)[number];
			expect(node.x, node.key).toBe(other.x);
			expect(node.y, node.key).toBe(other.y);
		});
	});
});
