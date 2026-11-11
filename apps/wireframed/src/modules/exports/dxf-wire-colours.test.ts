import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';
import { buildDiagramScene } from './drawing';
import { nearestAci, sceneToDxf } from './dxf';
import { parseColor } from './scene';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};
const SPEC = { systemVoltage: 12, chemistry: 'lithium', capacityAh: 200, inverterW: 2000, solarW: 400, alternator: true, shore: true, loads: 'typical', brand: 'generic' } as SystemSpec;

/** What each kind of cable draws as: scene colour against the colour number written to the file. */
async function coloursByWire(standard: 'iec' | 'nec') {
	const { doc } = await generateSystem({ ...SPEC, standard, ...(standard === 'nec' ? { acVoltage: 120 } : { acVoltage: 230 }) }, source);
	const scene = await buildDiagramScene(doc, { loadArtwork: async () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>' });
	const items = scene.items.flatMap((item) => (item.kind === 'path' && item.layer.startsWith('WF-WIRE') && item.stroke ? [item.stroke.color] : []));
	const { dxf } = sceneToDxf(scene);
	const lines = dxf.split('\r\n');
	const written = new Set<number>();
	for (let index = 0; index + 1 < lines.length; index += 2) {
		if (Number(lines[index]) !== 8 || !lines[index + 1]?.trim().startsWith('WF-WIRE')) continue;
		for (let next = index + 2; next + 1 < lines.length && Number(lines[next]) !== 0; next += 2) {
			if (Number(lines[next]) === 62) written.add(Number(lines[next + 1]));
		}
	}
	return { items, written };
}

describe('wire colours in a DXF', () => {
	it.each(['iec', 'nec'] as const)('every %s wire keeps a colour close to the one on the canvas', async (standard) => {
		const { items, written } = await coloursByWire(standard);
		expect(items.length).toBeGreaterThan(20);
		for (const colour of items) expect(written.has(nearestAci(colour)), colour).toBe(true);
		for (const colour of items) expect(parseColor(colour), colour).not.toBeNull();
	});

	// A green earth used to come out grey, and a live or a yellow negative a different family.
	const inRange = (colour: string, low: number, high: number) => {
		const number = nearestAci(colour);
		expect(number, `${colour} is ${number}`).toBeGreaterThanOrEqual(low);
		expect(number, `${colour} is ${number}`).toBeLessThanOrEqual(high);
	};

	it('keeps each conductor in its colour family', () => {
		inRange('hsl(0 75% 50%)', 1, 19);
		inRange('#ef4444', 1, 19);
		inRange('hsl(142 50% 40%)', 90, 129);
		inRange('#70b88a', 90, 129);
		inRange('hsl(207 90% 40%)', 130, 170);
		inRange('hsl(210 80% 50%)', 130, 170);
		inRange('hsl(52 95% 52%)', 40, 69);
		inRange('#fbe558', 40, 69);
		inRange('hsl(25 60% 35%)', 20, 39);
		inRange('hsl(0 0% 20%)', 250, 251);
	});

	it("has AutoCAD's fixed colours on the wheel", () => {
		expect(nearestAci('rgb(0, 153, 0)')).toBe(94);
		expect(nearestAci('rgb(0, 0, 255)')).toBe(5);
		expect(nearestAci('rgb(204, 102, 0)')).toBe(32);
		expect(nearestAci('#000000')).toBe(7);
	});
});
