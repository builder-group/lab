import { describe, expect, it } from 'vitest';
import { partShape, placementBox, placementPoint, placementTransform, shapeScale } from './geometry';
import type { TCore } from '@/environment/core';

function dashedPart(): TCore.PartDefinition {
	return {
		id: 'pack/part',
		name: 'Part',
		brand: null,
		model: null,
		category: null,
		unit: 'piece',
		body: null,
		art: null,
		artSvg: null,
		image: null,
		referenceImage: null,
		ports: [{ id: 'a', name: 'A', kind: 'k', x: 0, y: 10 }],
		material: null,
		price: null
	};
}

const placement: TCore.Placement = { canvasId: 'c', partId: 'p', x: 100, y: 200, rotation: 0, frameId: null, groupId: null, label: null };

describe('a dashed box', () => {
	it('should take 120 millimetres when zoomed out, so it shrinks with everything else', () => {
		const shape = partShape(dashedPart());
		expect(placementBox(placement, shape, 0.1)).toEqual({ x: 100, y: 200, width: 120, height: 120 });
		expect(shapeScale(shape, 0.1)).toBe(1);
		expect(placementTransform(placement, shape, 0.1)).toBe('translate(100 200) scale(1)');
	});

	it('should keep 120 pixels when zoomed in past true size', () => {
		const shape = partShape(dashedPart());
		expect(placementBox(placement, shape, 4)).toEqual({ x: 100, y: 200, width: 30, height: 30 });
		expect(placementPoint(placement, shape, 4, { x: 120, y: 60 })).toEqual({ x: 130, y: 215 });
	});
});
