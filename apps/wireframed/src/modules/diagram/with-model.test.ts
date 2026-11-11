import { describe, expect, it } from 'vitest';
import type { CatalogModel } from '@/modules/catalog';
import { sameUnitAs } from './components';
import { applyModel, withModel } from './operations';
import type { DiagramDoc, DiagramNode } from './types';

const modelOf = (id: string, width: number, height: number, data: Record<string, unknown> = {}): CatalogModel => ({
	id,
	name: id,
	properties: [],
	resolved: {
		shape: `${id}-art`,
		width,
		height,
		ports: [{ id: 'p0', type: 'DC+', side: 'right', offset: 0.5 }],
		properties: [{ id: 'capacity', name: 'Capacity', value: '50 Ah', visible: true, isDefault: true }],
		data
	}
});

const part: DiagramNode = {
	id: 'a',
	type: 'component',
	componentId: 'battery',
	label: 'Battery',
	x: 10,
	y: 20,
	width: 200,
	height: 100,
	modelId: 'old',
	ports: [{ id: 'p0', type: 'DC+', side: 'right', offset: 0.5 }],
	modelProperties: [
		{ id: 'capacity', name: 'Capacity', value: '10 Ah', visible: true, isDefault: true },
		{ id: 'mine', name: 'Asset tag', value: 'A-7', visible: true, isDefault: false }
	],
	data: { locked: true, groupId: 'g1', zIndex: 4, labelOffset: { x: 3, y: 4 }, rotation: 90, rating: '10A', modelWarning: 'No model' }
} as unknown as DiagramNode;

describe('changing a model', () => {
	it('keeps the lock, group, z-order, label offset and turn', () => {
		const changed = withModel(part, modelOf('new', 120, 80, { capacity: 50 }));
		expect(changed.data).toMatchObject({ locked: true, groupId: 'g1', zIndex: 4, labelOffset: { x: 3, y: 4 }, rotation: 90, capacity: 50 });
	});

	it("doesn't carry the old model's rating or warning over", () => {
		const changed = withModel(part, modelOf('new', 120, 80));
		expect(changed.data['rating']).toBeUndefined();
		expect(changed.data['modelWarning']).toBeUndefined();
	});

	it('keeps properties someone added, and takes the rest from the model', () => {
		const changed = withModel(part, modelOf('new', 120, 80));
		expect(changed.modelProperties?.map((property) => [property.id, property.value])).toEqual([
			['capacity', '50 Ah'],
			['mine', 'A-7']
		]);
	});

	it("keeps someone's resizing as a scale on the new model's size", () => {
		const doc: DiagramDoc = { version: 1, nodes: [part], wires: [] };
		const changed = applyModel(doc, 'a', modelOf('new', 120, 80), modelOf('old', 100, 100)).nodes[0];
		expect([changed?.width, changed?.height]).toEqual([240, 80]);
	});

	it("uses the model's own size when the part wasn't on a model", () => {
		const doc: DiagramDoc = { version: 1, nodes: [part], wires: [] };
		const changed = applyModel(doc, 'a', modelOf('new', 120, 80)).nodes[0];
		expect([changed?.width, changed?.height]).toEqual([120, 80]);
	});
});

describe('typing a bare number into a property', () => {
	it.each([
		['45 W', '120', '120 W'],
		['45W', '120', '120W'],
		['3.75 A', '10.5', '10.5 A'],
		['45 W', '120 W', '120 W'],
		['45 W', '1 kW', '1 kW'],
		['45 W', '', ''],
		['', '120', '120'],
		['Yes', '120', '120'],
		['12', '24', '24']
	])('%s then %s gives %s', (before, typed, after) => {
		expect(sameUnitAs(before, typed)).toBe(after);
	});
});
