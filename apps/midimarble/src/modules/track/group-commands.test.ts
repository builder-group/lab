import { describe, expect, it } from 'vitest';
import { applyProjectCommands, createHistory, createMarble, createProject, isPatternGroup, parseProject, serializeProject, type TMarble, type TPatternGroup, type TProject, toGroupKey } from '@/modules/project';
import { createLinkedPiece } from '@/modules/simulation';
import { buildOutline, FREE_PIECES_KEY } from '@/modules/studio/outline';
import { StudioCx } from '@/modules/studio';
import { canUngroup, groupSelected, plainGroupSpan, ungroupSelected } from './group-commands';

function studio(zigzag = false): { cx: StudioCx; project: TProject } {
	const created = createProject({ title: 'Song' });
	const marble = { ...createMarble(0, { x: 0, y: 0 }), hits: [{ id: 'hit1', time: 1, pitch: 60 }, { id: 'hit2', time: 2, pitch: 62 }, { id: 'hit3', time: 3, pitch: 64 }] };
	const pieces = marble.hits.map((hit, index) => createLinkedPiece('platform', marble.id, hit.id, 0.3, { id: `piece-${index}` }));
	const live: TPatternGroup = { id: 'live', name: 'Zigzag', marbleId: marble.id, pieceIds: ['piece-0'], pattern: { kind: 'zigzag', hitIds: ['hit1'], width: 0.14, bounce: 0.5 } };
	const project: TProject = { ...created, marbles: [marble], track: { ...created.track, pieces, groups: zigzag ? [live] : [] } };
	const cx = new StudioCx();
	cx.$history.set(createHistory(project));
	return { cx, project };
}

describe('Group by hand', () => {
	it('should make a plain Group of the selected pieces, selected, in one Undo step that Ungroup takes apart', () => {
		const { cx, project } = studio();
		const steps = cx.$history.get()?.past.length ?? 0;
		cx.$selection.set(['piece-1', 'piece-2']);

		groupSelected(cx);

		const [group] = cx.project?.track.groups ?? [];
		expect(group).toMatchObject({ name: 'Group', marbleId: project.marbles[0]?.id, pieceIds: ['piece-1', 'piece-2'] });
		expect(group != null && isPatternGroup(group)).toBe(false);
		expect(cx.$selection.get()).toEqual([toGroupKey(group?.id ?? ''), 'piece-1', 'piece-2']);
		expect(cx.$history.get()?.past.length).toBe(steps + 1);

		ungroupSelected(cx);
		expect(cx.project?.track.groups).toEqual([]);
		expect(cx.$selection.get()).toEqual(['piece-1', 'piece-2']);
	});

	it('should leave a live Pattern alone and say why', () => {
		const { cx } = studio(true);
		cx.$selection.set(['piece-0', 'piece-1']);

		groupSelected(cx);
		expect(cx.project?.track.groups.map((group) => group.id)).toEqual(['live']);
		expect(cx.$notice.get()?.message).toBe('Part of Zigzag.');
		expect(cx.$notice.get()?.actions?.map((action) => action.label)).toEqual(['Flatten']);

		ungroupSelected(cx);
		expect(cx.project?.track.groups.map((group) => group.id)).toEqual(['live']);
	});

	it('should take pieces out of the plain Group they were in, and drop one left empty', () => {
		const { cx } = studio();
		cx.$selection.set(['piece-1']);
		groupSelected(cx);
		cx.$selection.set(['piece-1', 'piece-2']);

		groupSelected(cx);

		expect(cx.project?.track.groups.map((group) => group.pieceIds)).toEqual([['piece-1', 'piece-2']]);
	});

	it('should save and open a plain Group, its block spanning the notes its pieces play', () => {
		const { cx, project } = studio();
		cx.$selection.set(['piece-0', 'piece-2']);
		groupSelected(cx);
		const [isOk, err, opened] = parseProject(serializeProject(cx.project as TProject));
		if (!isOk) throw err;

		const [group] = opened.track.groups;
		expect(group != null && !isPatternGroup(group) && plainGroupSpan(opened, project.marbles[0] as TMarble, group)).toEqual({ from: 1, to: 3 });
		expect(canUngroup(cx)).toBe(true);
	});

	it('should list a Group across marbles under Track Pieces, its pieces out of their marble', () => {
		const { project } = studio();
		const [isOk, err, next] = applyProjectCommands(project, [{ type: 'addGroup', group: { id: 'across', name: 'Group', pieceIds: ['piece-1'] } }]);
		if (!isOk) throw err;

		const rows = buildOutline(next, { workspace: 'track' });

		expect(rows.find((row) => row.id === toGroupKey('across'))?.parentId).toBe(FREE_PIECES_KEY);
		expect(rows.find((row) => row.id === 'piece-1')?.parentId).toBe(toGroupKey('across'));
	});
});
