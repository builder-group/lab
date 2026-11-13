import { describe, expect, it } from 'vitest';
import {
	alignmentRefs,
	alignPositions,
	dragLabelPlacement,
	labelAnchors,
	nodeAspect,
	nodeLabelPoint,
	pointerAngle,
	portPlacementAt,
	resizeBox,
	resizeHandlePoints,
	rotateHandlePoint,
	rotationAtPointer,
	segmentTouchesRect,
	shapeEdgeAt,
	snapRotation
} from './geometry';
import type { DiagramNode } from './types';

function node(overrides: Partial<DiagramNode> = {}): DiagramNode {
	return {
		id: 'n',
		componentId: 'c',
		type: 'load',
		label: 'n',
		brand: 'b',
		hasModels: false,
		shape: null,
		x: 100,
		y: 100,
		width: 100,
		height: 50,
		ports: [],
		data: {},
		...overrides
	};
}

describe('rotation', () => {
	it('puts the handle beyond the top-right corner and turns it with the node', () => {
		expect(rotateHandlePoint(node())).toEqual({ x: 218, y: 82 });
		const turned = rotateHandlePoint(node({ data: { rotation: 90 } }));
		expect(turned.x).toBeCloseTo(150 + 43);
		expect(turned.y).toBeCloseTo(125 + 68);
	});

	it('is free except for notches at each 45, and steps by 15 with shift', () => {
		expect(snapRotation(33, false)).toBe(33);
		expect(snapRotation(41, false)).toBe(45);
		expect(snapRotation(49.9, false)).toBe(45);
		expect(snapRotation(50.1, false)).toBeCloseTo(50.1);
		expect(snapRotation(359, false)).toBe(0);
		expect(snapRotation(-10, false)).toBe(350);
		expect(snapRotation(38, true)).toBe(45);
		expect(snapRotation(37, true)).toBe(30);
	});

	it('measures from where the drag started', () => {
		const target = node();
		const start = { x: 218, y: 82 };
		const angle = pointerAngle(target, start);
		expect(rotationAtPointer(target, start, angle, 30, false)).toBeCloseTo(30);
		expect(rotationAtPointer(target, { x: 150, y: 300 }, pointerAngle(target, { x: 150, y: 0 }), 0, false)).toBeCloseTo(180);
	});
});

describe('resizing', () => {
	const start = { x: 100, y: 100, width: 100, height: 50 };

	it('grows from the far corner and never below 20', () => {
		expect(resizeBox(start, 'se', 0, { x: 30, y: 10 }, null)).toEqual({ x: 100, y: 100, width: 130, height: 60 });
		expect(resizeBox(start, 'nw', 0, { x: 30, y: 10 }, null)).toEqual({ x: 130, y: 110, width: 70, height: 40 });
		expect(resizeBox(start, 'se', 0, { x: -500, y: -500 }, null)).toEqual({ x: 100, y: 100, width: 20, height: 20 });
	});

	it('keeps artwork in proportion, led by whichever side changed most', () => {
		expect(resizeBox(start, 'se', 0, { x: 100, y: 0 }, 2)).toEqual({ x: 100, y: 100, width: 200, height: 100 });
		expect(resizeBox(start, 'nw', 0, { x: -100, y: 0 }, 2)).toEqual({ x: 0, y: 50, width: 200, height: 100 });
		expect(resizeBox(start, 'se', 0, { x: 0, y: 50 }, 2)).toEqual({ x: 100, y: 100, width: 200, height: 100 });
	});

	it('reads the drag in the node\'s own axes when it is turned', () => {
		const box = resizeBox(start, 'e', 90, { x: 0, y: 40 }, null);
		expect(box.width).toBeCloseTo(140);
		expect(box.height).toBe(50);
	});

	it('puts handles on the turned corners', () => {
		const handles = resizeHandlePoints(node());
		expect(handles.map((handle) => handle.handle)).toEqual(['nw', 'ne', 'se', 'sw']);
		expect(handles[2]).toMatchObject({ x: 200, y: 150 });
	});

	it('knows which nodes keep their proportions', () => {
		expect(nodeAspect(node())).toBeNull();
		expect(nodeAspect(node({ shape: 'art' }))).toBe(2);
		expect(nodeAspect(node({ shape: 'art', data: { freeAspect: true } }))).toBeNull();
		expect(nodeAspect(node({ data: { shapeAspect: 3 } }))).toBe(3);
	});

	it('finds the edge of a plain shape, and not of anything locked or inside', () => {
		const shape = node({ type: 'rect' });
		expect(shapeEdgeAt(shape, { x: 100, y: 120 })).toBe('w');
		expect(shapeEdgeAt(shape, { x: 202, y: 148 })).toBe('se');
		expect(shapeEdgeAt(shape, { x: 150, y: 125 })).toBeNull();
		expect(shapeEdgeAt(node({ type: 'load' }), { x: 100, y: 120 })).toBeNull();
		expect(shapeEdgeAt(node({ type: 'rect', data: { locked: true } }), { x: 100, y: 120 })).toBeNull();
	});
});

describe('snapping to components', () => {
	const other = node({ id: 'other', x: 300, y: 300 });
	const lead = node({ id: 'lead' });
	const refs = alignmentRefs([other, lead], ['lead']);

	it('takes references only from what is not moving', () => {
		expect(refs.xRefs).toHaveLength(3);
		expect(alignmentRefs([lead], ['lead']).xRefs).toEqual([]);
	});

	it('snaps within 8 and moves the whole selection together', () => {
		const positions = new Map([
			['lead', { x: 306, y: 0 }],
			['mate', { x: 406, y: 0 }]
		]);
		const result = alignPositions(positions, lead, refs, true);
		expect(result.positions.get('lead')).toEqual({ x: 300, y: 0 });
		expect(result.positions.get('mate')).toEqual({ x: 400, y: 0 });
		expect(result.guides).toEqual([{ axis: 'x', position: 298 }]);
	});

	it('does nothing beyond 8', () => {
		const positions = new Map([['lead', { x: 309, y: 0 }]]);
		const result = alignPositions(positions, lead, refs, true);
		expect(result.positions.get('lead')).toEqual({ x: 309, y: 0 });
		expect(result.guides).toEqual([]);
	});

	it('still shows guides with snapping off, without shifting', () => {
		const positions = new Map([['lead', { x: 306, y: 0 }]]);
		const result = alignPositions(positions, lead, refs, false);
		expect(result.positions.get('lead')).toEqual({ x: 306, y: 0 });
		expect(result.guides).toHaveLength(1);
	});
});

describe('labels and ports', () => {
	it('draws the name under the node until moved', () => {
		const target = node();
		expect(nodeLabelPoint(target)).toEqual({ x: 150, y: 125 + 25 + 16 });
		expect(nodeLabelPoint(node({ data: { labelPositionOverride: 'top' } })).y).toBeLessThan(100);
		expect(nodeLabelPoint(node({ data: { labelOffset: { x: 5, y: 6 } } }))).toEqual({ x: 155, y: 131 });
	});

	it('clings to named positions and otherwise stays where dropped, within reach of the node', () => {
		const target = node();
		const anchors = labelAnchors(target);
		expect(dragLabelPlacement(target, { x: 150 + anchors.right.x + 3, y: 125 }, 1)).toEqual({ labelPositionOverride: 'right' });
		const free = dragLabelPlacement(target, { x: 150 + 90, y: 125 + 200 }, 0.5 * 10);
		expect(free).toEqual({ labelOffset: { x: 90, y: 105 } });
	});

	it('finds the closest side for a dragged port', () => {
		expect(portPlacementAt(node(), { x: 99, y: 125 })).toEqual({ side: 'left', offset: 0.5 });
		expect(portPlacementAt(node(), { x: 175, y: 152 })).toEqual({ side: 'bottom', offset: 0.75 });
		const turned = portPlacementAt(node({ data: { rotation: 180 } }), { x: 99, y: 125 });
		expect(turned).toEqual({ side: 'right', offset: 0.5 });
		expect(portPlacementAt(node({ data: { flipHorizontal: true } }), { x: 99, y: 125 }).side).toBe('right');
	});
});

describe('segmentTouchesRect', () => {
	const rect = { x: 0, y: 0, width: 10, height: 10 };
	it('sees a crossing even with both ends outside', () => {
		expect(segmentTouchesRect({ x: -5, y: 5 }, { x: 15, y: 5 }, rect)).toBe(true);
		expect(segmentTouchesRect({ x: -5, y: 15 }, { x: 15, y: 15 }, rect)).toBe(false);
		expect(segmentTouchesRect({ x: 5, y: 5 }, { x: 6, y: 6 }, rect)).toBe(true);
	});
});
