import { describe, expect, it } from 'vitest';
import { FLOATING_INSET, PAGE_MIN_BESIDE_PANEL, panelFit } from './panel-placement';

function panelPlacement(paneWidth: number, panelWidth: number): string {
	return panelFit(paneWidth, panelWidth).placement;
}

describe('panelFit', () => {
	it('should dock the panel while the page keeps its smallest width beside it', () => {
		expect(panelPlacement(PAGE_MIN_BESIDE_PANEL + 320, 320)).toBe('docked');
		expect(panelPlacement(1200, 320)).toBe('docked');
	});

	it('should float the panel where docking it would narrow the page below its smallest width', () => {
		expect(panelPlacement(PAGE_MIN_BESIDE_PANEL + 319, 320)).toBe('floating');
		expect(panelPlacement(600, 280)).toBe('floating');
	});

	it('should float a wider panel sooner, since the page keeps the same width', () => {
		const pane = PAGE_MIN_BESIDE_PANEL + 300;
		expect(panelPlacement(pane, 280)).toBe('docked');
		expect(panelPlacement(pane, 440)).toBe('floating');
	});

	it('should keep its width, unless it floats in a pane narrower than it with its margins', () => {
		expect(panelFit(1200, 320).width).toBe(320);
		expect(panelFit(700, 320).width).toBe(320);
		expect(panelFit(300, 320).width).toBe(300 - 2 * FLOATING_INSET);
	});

	it('should dock the panel in a side peek at its first width, which widens by the panel', () => {
		const firstPeekWidth = 560;
		expect(panelPlacement(firstPeekWidth + 320, 320)).toBe('docked');
	});
});
