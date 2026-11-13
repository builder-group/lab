import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { simulateEnergyFlow } from '@/modules/engine';
import { createNode } from './operations';
import { switchTypeOptions, withSwitchType } from './switch-topology';
import reference from './switch-type-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const entryOf = (id: string): PaletteEntry => palette.find((entry) => entry.id === id) as PaletteEntry;
const libraryOf = (id: string): ComponentLibrary | null => {
	const file = path.join(publicDir, `data/models/${id}.json`);
	return fs.existsSync(file) ? readJson<ComponentLibrary>(`data/models/${id}.json`) : null;
};

describe('switch types', () => {
	it.each(Object.entries(reference.options))('%s offers the same types', (componentId, options) => {
		expect(switchTypeOptions(createNode(entryOf(componentId), { x: 0, y: 0 }))).toEqual(options);
	});

	it.each(reference.changes.map((change) => [`${change.componentId} to ${change.value}`, change] as const))('%s', (_, change) => {
		const node = createNode(entryOf(change.componentId), { x: 0, y: 0 });
		const changed = withSwitchType(node, change.value, libraryOf(change.componentId));
		expect(changed?.data['switchTopology']).toBe(change.topology);
		const byRole = (ports: { type: string; role?: string }[]) => ports.map((port) => `${port.type}:${port.role ?? ''}`).sort();
		expect(byRole(changed?.ports ?? [])).toEqual(byRole(change.ports));
		if (change.model) expect(changed?.modelId).toBe(change.model);
	});

	it('leaves anything that is not a switch alone', () => {
		const node = createNode(entryOf('anl-fuse'), { x: 0, y: 0 });
		expect(switchTypeOptions(node)).toEqual([]);
		expect(withSwitchType(node, 'Selector 3 Position', null)).toBeNull();
	});
});

describe('through the engine', () => {
	it('gives a switch the positions of its new type', () => {
		const node = createNode(entryOf('dc-battery-selector-switch'), { x: 0, y: 0 });
		const positions = (part: typeof node): number => simulateEnergyFlow({ version: 1, nodes: [part], wires: [] }).nodes[0]?.control?.positions.length ?? 0;
		expect(positions(node)).toBe(4);
		const three = withSwitchType(node, 'Selector 3 Position', libraryOf('dc-battery-selector-switch'));
		expect(three && positions(three)).toBe(3);
	});
});
