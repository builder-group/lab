import { describe, expect, it } from 'vitest';
import { EMPTY_DOC } from '@/modules/diagram';
import { scaledImageSize } from './images';
import { EMPTY_SELECTION, toggled, withinDoc } from './selection';
import { DEFAULT_VIEW_SETTINGS, isLabelVisible, sheetRect, sheetSizeAtPoint, sheetSizeForDiagram } from './viewSettings';
import { createWheelClassifier, wheelAction } from './wheel';

const wheel = (overrides: Partial<Parameters<typeof wheelAction>[0]> = {}) => ({
	deltaX: 0,
	deltaY: 0,
	deltaMode: 0,
	ctrlKey: false,
	metaKey: false,
	...overrides
});

describe('selection', () => {
	it('toggles ids and forgets what has gone', () => {
		expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
		expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
		const selection = { nodeIds: ['a', 'b'], wireIds: ['w'] };
		expect(withinDoc(selection, new Set(['a', 'b']), new Set(['w']))).toBe(selection);
		expect(withinDoc(selection, new Set(['a']), new Set())).toEqual({ nodeIds: ['a'], wireIds: [] });
		expect(withinDoc(EMPTY_SELECTION, new Set(), new Set())).toBe(EMPTY_SELECTION);
	});
});

describe('view settings', () => {
	it('starts with the defaults', () => {
		expect(DEFAULT_VIEW_SETTINGS).toMatchObject({
			componentNameMode: 'always',
			componentSpecsMode: 'hover',
			snapToComponents: true,
			showWireLabels: true,
			showWireNumbers: false,
			showComponentTooltips: false,
			portLabelStyle: 'markings',
			wireLabelFontSize: 10,
			wireLengthLabel: 'both',
			portRadius: 7
		});
	});

	it('shows labels by mode', () => {
		expect(isLabelVisible('always', false, false)).toBe(true);
		expect(isLabelVisible('never', true, true)).toBe(false);
		expect(isLabelVisible('hover', false, false)).toBe(false);
		expect(isLabelVisible('hover', true, false)).toBe(true);
		expect(isLabelVisible('hover', false, true)).toBe(true);
		expect(isLabelVisible('selected', true, false)).toBe(false);
		expect(isLabelVisible('selected', false, true)).toBe(true);
	});

	it('sizes sheets around the origin, by paper ratio and orientation', () => {
		const guide = { visible: true, shapeId: 'square', orientation: 'landscape' as const, sizeWorld: 1000 };
		expect(sheetRect(guide)).toEqual({ x: -500, y: -500, width: 1000, height: 1000, margin: 25 });
		const iso = sheetRect({ ...guide, shapeId: 'iso-a', orientation: 'portrait' });
		expect(iso.height).toBe(1000);
		expect(iso.width).toBeCloseTo(707.1, 0);
		expect(sheetSizeAtPoint(guide, 600, 100)).toBe(1200);
		expect(sheetSizeForDiagram(guide, EMPTY_DOC)).toBeNull();
	});
});

describe('wheel', () => {
	it('tells a notched wheel from a trackpad', () => {
		const classify = createWheelClassifier();
		expect(classify(wheel({ deltaY: 120 }), 0)).toBe(true);
		expect(classify(wheel({ deltaY: 3.5 }), 1000)).toBe(false);
		expect(classify(wheel({ deltaMode: 1, deltaY: 3 }), 2000)).toBe(true);
	});

	it('pans with two fingers, zooms with a wheel or a pinch', () => {
		expect(wheelAction(wheel({ deltaX: 4, deltaY: 9 }), false, null)).toEqual({ kind: 'pan', dx: 4, dy: 9 });
		expect(wheelAction(wheel({ deltaY: -100 }), true, null).kind).toBe('zoom');
		const pinch = wheelAction(wheel({ deltaY: -10, ctrlKey: true }), false, null);
		expect(pinch.kind === 'zoom' && pinch.factor).toBeCloseTo(Math.exp(0.1));
		expect(wheelAction(wheel({ deltaY: 100 }), false, 'mouse').kind).toBe('zoom');
		expect(wheelAction(wheel({ deltaY: 100 }), true, 'trackpad').kind).toBe('pan');
	});
});

describe('dropped pictures', () => {
	it('keep their size up to 400 across, in proportion', () => {
		expect(scaledImageSize(300, 200)).toEqual({ width: 300, height: 200 });
		expect(scaledImageSize(800, 400)).toEqual({ width: 400, height: 200 });
		expect(scaledImageSize(100, 1000)).toEqual({ width: 40, height: 400 });
	});
});
