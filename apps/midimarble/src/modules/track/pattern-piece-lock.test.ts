import { describe, expect, it } from 'vitest';
import { createHistory, createMarble, createProject, type TPatternGroup, type TProject } from '@/modules/project';
import { createLinkedPiece } from '@/modules/simulation';
import { StudioCx } from '@/modules/studio';
import { groupSelection, lonePatternPiece } from './PatternsCx';
import { TrackCx } from './TrackCx';

function studio(): { cx: StudioCx; trackCx: TrackCx; group: TPatternGroup } {
	const created = createProject({ title: 'Song' });
	const marble = { ...createMarble(0, { x: 0, y: 0 }), hits: [{ id: 'hit1', time: 1, pitch: 60 }, { id: 'hit2', time: 2, pitch: 62 }] };
	const pieces = marble.hits.map((hit, index) => createLinkedPiece('platform', marble.id, hit.id, 0.3, { id: `piece-${index}` }));
	const group: TPatternGroup = { id: 'group-1', name: 'Zigzag', marbleId: marble.id, pieceIds: pieces.map((piece) => piece.id), pattern: { kind: 'zigzag', hitIds: ['hit1', 'hit2'], width: 0.14, bounce: 0.5 } };
	const project: TProject = { ...created, marbles: [marble], track: { ...created.track, pieces, groups: [group] } };
	const cx = new StudioCx();
	cx.$history.set(createHistory(project));
	return { cx, trackCx: new TrackCx(cx), group };
}

describe("A live Pattern's piece reached inside it", () => {
	it('should stay selected alone rather than turning into its whole Pattern', () => {
		const { cx } = studio();

		cx.$selection.set(['piece-1']);

		expect(cx.$selection.get()).toEqual(['piece-1']);
		expect(lonePatternPiece(cx.project as TProject, ['piece-1'])?.group.id).toBe('group-1');
	});

	it('should not count as alone while its Pattern is selected whole', () => {
		const { cx, group } = studio();

		expect(lonePatternPiece(cx.project as TProject, groupSelection(group))).toBeNull();
	});

	it('should stay on Delete, saying it is part of its Pattern with Flatten, as a Figma instance keeps its children', () => {
		const { cx, trackCx } = studio();
		cx.$selection.set(['piece-1']);

		const isHandled = trackCx.deleteSelection();

		expect(isHandled).toBe(true);
		expect(cx.project?.track.pieces.map((piece) => piece.id)).toEqual(['piece-0', 'piece-1']);
		expect(cx.$notice.get()?.message).toBe('Part of Zigzag.');
		expect(cx.$notice.get()?.actions?.map((action) => action.label)).toEqual(['Flatten']);
	});

	it('should keep its tilt, as only its Pattern places it', () => {
		const { cx, trackCx } = studio();
		cx.$selection.set(['piece-1']);
		const before = cx.project?.track.pieces.find((piece) => piece.id === 'piece-1')?.angle;

		trackCx.nudge(5);

		expect(cx.project?.track.pieces.find((piece) => piece.id === 'piece-1')?.angle).toBe(before);
	});

	it('should delete with its Pattern when the Pattern is selected whole', () => {
		const { cx, trackCx, group } = studio();
		cx.$selection.set(groupSelection(group));

		trackCx.deleteSelection();

		expect(cx.project?.track.pieces).toEqual([]);
	});
});
