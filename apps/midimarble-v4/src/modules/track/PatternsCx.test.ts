import { describe, expect, it, vi } from 'vitest';
import { PatternCanceledError, type TProposal } from '@/modules/building';
import { type TPatternAnswer } from '@/modules/building/patterns/pattern.worker';
import { createHistory, createMarble, createProject, pushHistory, type TPatternGroup, type TProject } from '@/modules/project';
import { StudioCx } from '@/modules/studio';
import { PatternsCx } from './PatternsCx';

function project(id: string, marbleId: string): TProject {
	const created = createProject({ id, title: id });
	return { ...created, marbles: [{ ...createMarble(0, { x: 0, y: 0.6 }, marbleId), hits: [{ id: 'hit1', time: 1 }, { id: 'hit2', time: 2 }] }] };
}

function answerFor(marbleId: string): TPatternAnswer {
	const group = { id: 'group-a', name: 'Zigzag', marbleId, pieceIds: [] };
	return { commands: [{ type: 'addGroup', group }], groupId: group.id, name: group.name, problems: [], later: [], laterLateHits: 0, otherMarbleTouches: [], notes: [], refusal: null, offers: [], verdicts: [], movedAfter: 0, pieces: [] } as unknown as TPatternAnswer;
}

interface TFitStudio {
	cx: StudioCx;
	patterns: PatternsCx;
	cancel: ReturnType<typeof vi.fn>;
	/** The answer arrives though no cancel stopped it, as one already on its way does */
	land: () => void;
}

function fitStudio(start: TProject): TFitStudio {
	const cx = new StudioCx();
	cx.$history.set(createHistory(start));
	const patterns = new PatternsCx(cx);
	let land: () => void = () => undefined;
	let refuse: (error: Error) => void = () => undefined;
	const run = (): Promise<TPatternAnswer> =>
		new Promise((resolve, reject) => {
			land = () => resolve(answerFor('marble-a'));
			refuse = reject;
		});
	const cancel = vi.fn(() => refuse(new PatternCanceledError()));
	(patterns as unknown as { client: unknown }).client = { run, cancel, cancelPreview: () => undefined, dispose: () => undefined };
	patterns.mount();
	return { cx, patterns, cancel, land: () => land() };
}

const target = { marbleId: 'marble-a', from: 1, to: 2 };

describe('PatternsCx class', () => {
	describe('apply method', () => {
		it('should cancel a fit when another project opens at the same step count', async () => {
			// Prepare
			const { cx, patterns, cancel } = fitStudio(project('a', 'marble-a'));
			const fitting = patterns.apply(target, 'zigzag');

			// Act
			cx.$history.set(createHistory(project('b', 'marble-b')));
			const answer = await fitting;

			// Assert
			expect(cancel).toHaveBeenCalledTimes(1);
			expect(answer).toBeNull();
			expect(cx.project?.track.groups).toEqual([]);
		});

		it('should cancel a fit on an edit once the history is full', async () => {
			// Prepare
			let history = createHistory(project('a', 'marble-a'));
			for (let revision = 1; revision <= 200; revision++) history = pushHistory(history, { ...history.present, revision });
			const { cx, patterns, cancel } = fitStudio(history.present);
			cx.$history.set(history);
			const fitting = patterns.apply(target, 'zigzag');

			// Act
			cx.execute([{ type: 'updateProject', patch: { title: 'Edited' } }]);
			const answer = await fitting;

			// Assert
			expect(cx.$history.get()?.past).toHaveLength(200);
			expect(cancel).toHaveBeenCalledTimes(1);
			expect(answer).toBeNull();
			expect(cx.project?.track.groups).toEqual([]);
		});

		it('should not land an answer already on its way when the project changes', async () => {
			// Prepare
			const { cx, patterns, land } = fitStudio(project('a', 'marble-a'));
			const fitting = patterns.apply(target, 'zigzag');

			// Act
			land();
			cx.$history.set(createHistory(project('b', 'marble-b')));
			await fitting;

			// Assert
			expect(cx.project?.id).toBe('b');
			expect(cx.project?.track.groups).toEqual([]);
		});

		it('should not start a fit stopped while it waited for a settle', async () => {
			// Prepare
			const { cx, patterns } = fitStudio(project('a', 'marble-a'));
			let endSettle: () => void = () => undefined;
			vi.spyOn(cx.simulation, 'isSettling', 'get').mockReturnValue(true);
			vi.spyOn(cx.simulation, 'whenSettled').mockImplementation(() => new Promise((resolve) => (endSettle = resolve)));
			const fitting = patterns.apply(target, 'zigzag');

			// Act
			patterns.stop();
			endSettle();
			const answer = await fitting;

			// Assert
			expect(answer).toBeNull();
			expect(cx.project?.track.groups).toEqual([]);
		});

		it('should go on through what amends the step, such as a longer song', async () => {
			// Prepare
			const { cx, patterns, cancel, land } = fitStudio(project('a', 'marble-a'));
			cx.execute([{ type: 'updateProject', patch: { title: 'Edited' } }]);
			const fitting = patterns.apply(target, 'zigzag');

			// Act
			cx.execute([{ type: 'updateProject', patch: { length: 60 } }], { amend: true });
			land();
			const answer = await fitting;

			// Assert
			expect(cancel).not.toHaveBeenCalled();
			expect(answer).not.toBeNull();
			expect(cx.project?.track.groups.map((group) => group.id)).toEqual(['group-a']);
		});
	});

	describe('endMove method', () => {
		const group = { id: 'group-a', name: 'Zigzag', marbleId: 'marble-a', pieceIds: [], pattern: { kind: 'zigzag', hitIds: ['hit1', 'hit2'] } } as unknown as TPatternGroup;
		const refused = { status: 'refused', shown: [], notes: [], reasons: [] } as unknown as TProposal;

		/** `proposeMove` answers only when the test says, as the move's worker does */
		function withAsks(patterns: PatternsCx): { answer: (proposal: TProposal) => void } {
			const waiting: ((proposal: TProposal) => void)[] = [];
			vi.spyOn(patterns as unknown as { proposeMove: () => Promise<TProposal | null> }, 'proposeMove').mockImplementation(
				(...args: unknown[]) =>
					new Promise((resolve) => {
						const isCurrent = args[2] as () => boolean;
						waiting.push((proposal) => resolve(isCurrent() ? proposal : null));
					})
			);
			return { answer: (proposal) => waiting.shift()?.(proposal) };
		}

		it('should clear the chip and the ghosts at the drop, before any answer', async () => {
			// Prepare
			const { cx, patterns } = fitStudio(project('a', 'marble-a'));
			const { answer } = withAsks(patterns);
			patterns.$move.set({ groupId: group.id, shape: [], misfits: new Set<string>(), proposal: refused });

			// Act
			const ending = patterns.endMove(group, { dot: { x: 0, y: 0 } });
			const atDrop = patterns.$move.get();
			answer(refused);
			await ending;

			// Assert
			expect(atDrop).toBeNull();
			expect(patterns.$move.get()).toBeNull();
			expect(cx.$notice.get()).toBeNull();
		});

		it('should not clear a newer drag when a drop made while checking answers late', async () => {
			// Prepare
			const { patterns } = fitStudio(project('a', 'marble-a'));
			const { answer } = withAsks(patterns);
			patterns.$move.set({ groupId: group.id, shape: [], misfits: new Set<string>(), proposal: null });
			const ending = patterns.endMove(group, { dot: { x: 0, y: 0 } });

			// Act
			const asking = patterns.askMove(group, { shift: 1 });
			answer(refused);
			await ending;

			// Assert
			expect(patterns.$move.get()).toMatchObject({ groupId: group.id, proposal: null });
			answer(refused);
			await asking;
			expect(patterns.$move.get()?.proposal).toBe(refused);
		});
	});
});
