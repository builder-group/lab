import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import { createNode } from '@/modules/diagram/operations';
import { calculatorShortcut } from './shortcuts';

const palette = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8')) as PaletteEntry[];
const node = (id: string) => createNode(palette.find((entry) => entry.id === id) as PaletteEntry, { x: 0, y: 0 });

describe('calculator shortcuts', () => {
	it.each([
		['lithium-battery', 'energy-budget'],
		['inverter', 'inverter-sizer'],
		['inverter-charger', 'inverter-sizer'],
		['mega-fuse', 'fuse-size'],
		['mppt-controller', 'solar-array-sizer'],
		['smart-charger-dcdc', 'dc-dc-charger-sizer'],
		['smart-charger-acdc', 'shore-power-calculator']
	])('%s opens %s', (id, slug) => {
		expect(calculatorShortcut(node(id))?.slug).toBe(slug);
	});

	it('offers nothing for a socket', () => {
		expect(calculatorShortcut(node('custom-ac'))).toBeNull();
	});
});
