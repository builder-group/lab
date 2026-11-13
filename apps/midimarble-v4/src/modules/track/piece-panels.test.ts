import { describe, expect, it } from 'vitest';
import type { TPiece } from '@/modules/project';
import { pieceParamPanels, showsLinkPanel } from './piece-panels';

function piece(tie?: { marbleId: string; hitId: string }): TPiece {
	return { id: 'piece', type: 'platform', params: {}, angle: 0, place: tie != null ? { kind: 'plays', ...tie, contactAt: 0.5 } : { kind: 'free', position: { x: 0, y: 0 } } };
}

describe('pieceParamPanels function', () => {
	it("should put a windmill's Brake and Spin in Physics, its arms in Shape and its fine sizes under Proportions", () => {
		const panels = pieceParamPanels('windmill');

		expect(panels.shape).toEqual(['bladeCount', 'bladeLength']);
		expect(panels.subPanels).toEqual([{ id: 'piece.windmill.proportions', title: 'Proportions', names: ['bladeThickness', 'hubRadius', 'depth'] }]);
		expect(panels.physics).toEqual(['bounce', 'damping', 'motorSpeed']);
	});

	it("should put a platform's Length and Depth in Shape, its Thickness under Edges and the bounce in Physics", () => {
		const panels = pieceParamPanels('platform');

		expect(panels.shape).toEqual(['length', 'depth']);
		expect(panels.subPanels).toEqual([{ id: 'piece.platform.edges', title: 'Edges', names: ['thickness'] }]);
		expect(panels.physics).toEqual(['bounce']);
	});

	it("should show what a Rail's layout uses in Shape, its turns' and wires' fine values in sub-panels, and no empty Physics", () => {
		const panels = pieceParamPanels('rail', 'switchback');

		expect(panels.shape).toEqual(['turns', 'width', 'drop']);
		expect(panels.subPanels.map((panel) => [panel.title, panel.names])).toEqual([
			['Turn Shape', ['opening', 'lip', 'bend']],
			['Gauge', ['radius', 'gap']]
		]);
		expect(panels.physics).toEqual([]);
		expect(pieceParamPanels('rail').shape).toEqual([]);
		expect(pieceParamPanels('rail', 'chain').subPanels[0]?.names).toEqual(['arc', 'sweep']);
	});

	it('should show a Bowl\'s size in Shape, leaving Style and Mirror to its own panel', () => {
		expect(pieceParamPanels('bowl').shape).toEqual(['size']);
		expect(pieceParamPanels('bowl').subPanels[0]?.names).toEqual(['radius']);
	});
});

describe('showsLinkPanel function', () => {
	it('should show the panel only for one linked piece', () => {
		const linked = piece({ marbleId: 'marble', hitId: 'hit' });

		expect(showsLinkPanel([linked])).toBe(true);
		expect(showsLinkPanel([piece()])).toBe(false);
		expect(showsLinkPanel([linked, linked])).toBe(false);
		expect(showsLinkPanel([])).toBe(false);
	});
});
