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

	it('should take its drawing\'s proportions, with its ports on the drawing', () => {
		const shape = partShape({ ...dashedPart(), artSvg: '<svg viewBox="0 0 200 50"></svg>', ports: [{ id: 'a', name: 'A', kind: 'k', x: 100, y: 25 }] });
		expect(shape.width).toBe(120);
		expect(shape.height).toBe(64);
		expect(shape.ports[0]?.x).toBeCloseTo(60);
		expect(shape.ports[0]?.y).toBeCloseTo(32);
	});

	it('should turn like any part, its ports with it', () => {
		const shape = partShape({ ...dashedPart(), artSvg: '<svg viewBox="0 0 200 50"></svg>', ports: [{ id: 'a', name: 'A', kind: 'k', x: 0, y: 25 }] });
		const turned = { ...placement, rotation: 1 };
		expect(placementBox(turned, shape, 1)).toEqual({ x: 100, y: 200, width: 64, height: 120 });
		expect(placementPoint(turned, shape, 1, { x: 0, y: 32 })).toEqual({ x: 132, y: 200 });
		expect(placementTransform(turned, shape, 1)).toBe('translate(164 200) rotate(90) scale(1)');
	});
});
