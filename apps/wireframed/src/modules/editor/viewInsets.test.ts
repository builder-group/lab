import { describe, expect, it } from 'vitest';
import reference from './panel-view-cases.json';
import { panelInsets, visibleCentre, visibleRect } from './viewInsets';

describe('the area a panel leaves clear', () => {
	it.each(reference.views.map((view) => [view.width, view.height, view] as const))('%i by %i', (width, height, view) => {
		expect(visibleRect(width, height, view.insets)).toEqual(view.rect);
		expect(visibleCentre(width, height, view.insets)).toEqual(view.centre);
	});

	it('leaves the same room for a panel on the left', () => {
		const onLeft = reference.views.filter((view) => view.options.rightHidden);
		expect(onLeft.length).toBeGreaterThan(0);
		for (const view of onLeft) {
			expect(panelInsets({ panelWidth: view.options.leftWidth, bottomChrome: view.options.bottomChrome })).toEqual(view.insets);
		}
	});
});
