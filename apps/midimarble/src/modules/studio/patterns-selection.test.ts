import { describe, expect, it } from 'vitest';
import { groupSelection, pickSelection, rangeSelection } from '@/modules/track';
import { filmEscapeSelection, filmPickSelection, loneDecorPatternItem } from '@/modules/film';
import { escapeSelection, hoverPieceIds } from '@/modules/building';
import { createProject, type TGroup, type TProject, parseRangeKey, toDecorKey, toGroupKey, toHitKey, toRangeKey } from '@/modules/project';
import { inspectorTarget } from './inspector-target';
import { buildOutline, defaultCollapsed, rowSelection } from './outline';

const group: TGroup = { id: 'g1', name: 'Zigzag', marbleId: 'marble', pieceIds: ['p1', 'p2'], pattern: { kind: 'zigzag', hitIds: ['h1', 'h2'], width: 0.14, bounce: 0.5 } };

function project(): TProject {
	const base = createProject({ id: 'p', title: 'P' });
	const marble = { ...base.marbles[0], id: 'marble', hits: [1, 2, 3, 5].map((time, index) => ({ id: `h${index + 1}`, time })) } as TProject['marbles'][number];
	const piece = (id: string, hitId: string): TProject['track']['pieces'][number] => ({ id, name: id, type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId: 'marble', hitId, contactAt: 0.5 } });
	return { ...base, marbles: [marble], track: { ...base.track, pieces: [piece('p1', 'h1'), piece('p2', 'h2'), piece('p3', 'h3')], groups: [group] } };
}

describe('Pattern selection', () => {
	it('should turn a strip range over notes into the same selection as dragging over the hits', () => {
		expect(rangeSelection(project(), 'marble', 0.9, 2.1)).toEqual([toHitKey('marble', 'h1'), toHitKey('marble', 'h2')]);
	});

	it('should keep a strip range over silence as a range the inspector can show', () => {
		const [key = ''] = rangeSelection(project(), 'marble', 3.2, 4.8);
		expect(parseRangeKey(key)).toEqual({ marbleId: 'marble', from: 3.2, to: 4.8 });
		expect(inspectorTarget(project(), [key], 'track')).toEqual({ kind: 'patternRange', marbleId: 'marble', from: 3.2, to: 4.8 });
	});

	it('should show the piece a rest holds rather than the empty rest', () => {
		const base = project();
		const rail: TProject['track']['pieces'][number] = { id: 'r1', name: 'Curved Rail', type: 'rail', params: {}, angle: 0, place: { kind: 'plays', marbleId: 'marble', hitId: 'h3', contactAt: 0.5 } };
		const holding = { ...base, track: { ...base.track, pieces: [...base.track.pieces, rail] } };
		expect(inspectorTarget(holding, [toRangeKey('marble', 3, 5)], 'track')).toEqual({ kind: 'pieces', ids: ['r1'] });
	});

	it('should show a Group in both workspaces, and its pieces picked one by one as pieces in Film', () => {
		const selection = groupSelection(group);
		expect(selection).toEqual([toGroupKey('g1'), 'p1', 'p2']);
		expect(inspectorTarget(project(), selection, 'track')).toEqual({ kind: 'group', id: 'g1' });
		// In Film the Group selected whole shows its own skin (GroupSkin), which its pieces wear
		expect(inspectorTarget(project(), selection, 'film')).toEqual({ kind: 'group', id: 'g1' });
		expect(inspectorTarget(project(), ['p1', 'p2'], 'film').kind).toBe('pieces');
		expect(inspectorTarget(project(), [toRangeKey('marble', 1, 2)], 'film').kind).toBe('scene');
	});
});

describe('buildOutline with Groups', () => {
	it('should gather a Group\'s pieces under a collapsible row beneath the marble', () => {
		const open = buildOutline(project(), { workspace: 'track', collapsed: [] }).map((row) => `${row.depth}:${row.kind}:${row.id}`);
		expect(open.slice(-4)).toEqual([`1:patternGroup:${toGroupKey('g1')}`, '2:piece:p1', '2:piece:p2', '1:piece:p3']);
	});

	it('should start a Group closed', () => {
		const marbleId = project().marbles[0]?.id;
		const rows = buildOutline(project(), { workspace: 'track', collapsed: defaultCollapsed(project(), 'track').filter((key) => key !== marbleId) });
		expect(rows.some((row) => row.id === 'p1')).toBe(false);
		expect(rows.some((row) => row.id === 'p3')).toBe(true);
	});
});

/** The project with a plain Group of p3 and an Array of two Decor items beside a loose one */
function dressed(): TProject {
	const base = project();
	const plain: TGroup = { id: 'g2', name: 'Group', marbleId: 'marble', pieceIds: ['p3'] };
	const decor = ['d1', 'd2', 'd3'].map((id) => ({ id, name: id, source: 'sphere', position: { x: 0, y: 0 }, scale: 1, rotation: 0 })) as TProject['film']['decor'];
	const array = { id: 'a1', name: 'Array', decorIds: ['d1', 'd2'], pattern: { kind: 'line', sources: ['sphere'], position: { x: 0, y: 0 }, rotation: 0, count: 2, width: 0.1, scale: 1 } } as TProject['film']['decorGroups'][number];
	return { ...base, track: { ...base.track, groups: [group, plain] }, film: { ...base.film, decor, decorGroups: [array] } };
}

describe("Figma's selection rule, the same in Track and Film", () => {
	it('should select the Pattern or Group whole on a canvas click', () => {
		expect(pickSelection(dressed(), 'p1', false)).toEqual(groupSelection(group));
		expect(pickSelection(dressed(), 'p3', false)).toEqual([toGroupKey('g2'), 'p3']);
		expect(filmPickSelection(dressed(), 'p2', false)).toEqual(groupSelection(group));
		expect(filmPickSelection(dressed(), toDecorKey('d2'), false)).toEqual([toGroupKey('a1')]);
	});

	it('should reach the single piece or item on a deep click, a live Pattern\'s included', () => {
		expect(pickSelection(dressed(), 'p1', true)).toEqual(['p1']);
		expect(pickSelection(dressed(), 'p3', true)).toEqual(['p3']);
		expect(filmPickSelection(dressed(), 'p1', true)).toEqual(['p1']);
		expect(filmPickSelection(dressed(), toDecorKey('d2'), true)).toEqual([toDecorKey('d2')]);
	});

	it('should outline on hover what a click would select: the whole Group from outside, the piece inside it or with ⌘', () => {
		expect(hoverPieceIds(dressed(), 'p1', false)).toEqual(['p1', 'p2']);
		expect(hoverPieceIds(dressed(), 'p3', false)).toEqual(['p3']);
		expect(hoverPieceIds(dressed(), 'p2', true)).toEqual(['p2']);
		// Inside the Zigzag after a double click on p1 its sibling is one piece; with the Zigzag selected whole it stays whole
		expect(hoverPieceIds(dressed(), 'p2', false, ['p1'])).toEqual(['p2']);
		expect(hoverPieceIds(dressed(), 'p1', false, groupSelection(group))).toEqual(['p1', 'p2']);
	});

	it('should leave what has no Group as it was picked', () => {
		expect(filmPickSelection(dressed(), toDecorKey('d3'), false)).toEqual([toDecorKey('d3')]);
		expect(filmPickSelection(dressed(), 'marble', false)).toEqual(['marble']);
	});

	it('should select exactly the child a Layers row shows, and a Pattern row with its pieces', () => {
		const track = buildOutline(dressed(), { workspace: 'track', collapsed: [] });
		const film = buildOutline(dressed(), { workspace: 'film', collapsed: [] });
		const row = (rows: typeof track, id: string): (typeof track)[number] => {
			const found = rows.find((item) => item.id === id);
			if (found == null) throw new Error(`No row ${id}`);
			return found;
		};
		expect(rowSelection(row(track, 'p1'))).toEqual(['p1']);
		expect(rowSelection(row(film, 'p1'))).toEqual(['p1']);
		expect(rowSelection(row(film, toDecorKey('d1')))).toEqual([toDecorKey('d1')]);
		expect(rowSelection(row(track, toGroupKey('g1')))).toEqual(groupSelection(group));
	});

	// A live Pattern's piece selected alone used to show its Pattern in Track; now it shows as a piece, its fields locked
	it('should show a piece reached inside its Pattern as a piece in both workspaces', () => {
		expect(inspectorTarget(dressed(), ['p1'], 'track')).toEqual({ kind: 'pieces', ids: ['p1'] });
		expect(inspectorTarget(dressed(), ['p1'], 'film')).toEqual({ kind: 'pieces', ids: ['p1'] });
	});

	it("should know an Array's item selected without its Array, which doesn't edit one by one", () => {
		expect(loneDecorPatternItem(dressed(), [toDecorKey('d1')])?.id).toBe('a1');
		expect(loneDecorPatternItem(dressed(), [toGroupKey('a1'), toDecorKey('d1')])).toBeNull();
		expect(loneDecorPatternItem(dressed(), [toDecorKey('d3')])).toBeNull();
	});
	it('should stay inside a Pattern once a piece is reached, so a click on a sibling selects that sibling', () => {
		expect(pickSelection(project(), 'p2', false, ['p1'])).toEqual(['p2']);
		// From the Pattern whole, or from outside it, a click takes the Pattern again
		expect(pickSelection(project(), 'p2', false, groupSelection(group))).toEqual(groupSelection(group));
		expect(pickSelection(project(), 'p2', false, ['p3'])).toEqual(groupSelection(group));
		expect(filmPickSelection(dressed(), toDecorKey('d2'), false, [toDecorKey('d1')])).toEqual([toDecorKey('d2')]);
		expect(filmPickSelection(dressed(), 'p2', false, ['p1'])).toEqual(['p2']);
	});

	it('should step out one level on Escape: from a piece to its Pattern, then to nothing', () => {
		expect(escapeSelection(project(), ['p1', 'p2'])).toEqual(groupSelection(group));
		expect(escapeSelection(project(), groupSelection(group))).toEqual([]);
		expect(escapeSelection(project(), ['p1', 'p3'])).toEqual([]);
		expect(filmEscapeSelection(dressed(), [toDecorKey('d1')])).toEqual([toGroupKey('a1')]);
		expect(filmEscapeSelection(dressed(), ['p1'])).toEqual(groupSelection(group));
	});
});
