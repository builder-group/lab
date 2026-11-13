import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHistory, createMarble, createProject, type TProject, type TProjectCommand } from '@/modules/project';
import { createLinkedPiece, type THitResult, type TSimulationResult } from '@/modules/simulation';
import { type TAutoPlaceAnswer } from '@/modules/building';
import { StudioCx } from '@/modules/studio';
import { AssistCx } from './AssistCx';

const stubs = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, builtHits: [] as unknown[], steps: null as TProjectCommand[][] | null, between: (): void => undefined }));

const BUILT: TProjectCommand[] = [{ type: 'updateProject', patch: { title: 'Built' } }];

// The builds and fixes here only wait, then land one edit: what's checked is whether it may land
vi.mock('@/modules/building', async (original) => ({
	...(await original<typeof import('@/modules/building/index')>()),
	buildTrack: async (project: TProject, deps: { commit: (commands: TProjectCommand[], hit: unknown) => boolean }) => {
		await stubs.gate;
		let isCommitted = true;
		for (const [index, commands] of (stubs.steps ?? [BUILT]).entries()) {
			if (index > 0) stubs.between();
			isCommitted &&= deps.commit(commands, { marbleId: 'marble', hitId: 'hit1', targetTime: 1 });
		}
		return { project, result: { hits: stubs.builtHits, pieces: [], contacts: [], marbles: [] }, added: 1, turned: [], releaseShift: 0, bowls: [], attention: [], isStopped: !isCommitted, stall: null, refusal: null, risks: [] };
	},
	hasFixes: () => true,
	fixHelps: () => true,
	fixMessage: () => 'Fixed',
	addedProblems: () => [],
	fixTrack: async (project: TProject, result: TSimulationResult, deps: { commit: (next: TProject, step: TProjectCommand[]) => TProject | null }) => {
		await stubs.gate;
		return { project: deps.commit(project, BUILT) ?? project, result, isStopped: false };
	}
}));

function project(id: string): TProject {
	const created = createProject({ id, title: id });
	return { ...created, marbles: [{ ...createMarble(0, { x: 0, y: 0.6 }, 'marble'), hits: [{ id: 'hit1', time: 1, pitch: 60 }] }] };
}

const HIT = { marbleId: 'marble', hitId: 'hit1', targetTime: 1, pieceId: null, dot: { x: 0, y: -1 }, velocity: { x: 0, y: -3 }, actualTime: null, error: null, status: 'open' } as unknown as THitResult;

function studio(assists: Record<string, unknown> = {}): { cx: StudioCx; assist: AssistCx; open: () => void; project: TProject } {
	const first = project('first');
	const cx = new StudioCx();
	cx.audition = () => undefined;
	cx.$history.set(createHistory(first));
	Object.defineProperty(cx.simulation, 'assists', { get: () => ({ simulateAssist: () => Promise.resolve(cx.simulation.$result.get()), ...assists }) });
	cx.simulation.$result.set({ revision: first.revision, duration: first.length, marbles: [], pieces: [], contacts: [], hits: [HIT], stats: { computeMs: 0, reusedUntil: 0, steps: 0 } } as unknown as TSimulationResult);
	// Another project at the same revision
	return { cx, assist: new AssistCx(cx), project: first, open: () => cx.$history.set(createHistory(project('second'))) };
}

function holdGate(): () => void {
	let release: () => void = () => undefined;
	stubs.gate = new Promise((resolve) => (release = resolve));
	return release;
}

describe('AssistCx class', () => {
	afterEach(() => {
		stubs.gate = Promise.resolve();
		stubs.builtHits = [];
		stubs.steps = null;
		stubs.between = () => undefined;
	});

	describe('buildTrack method', () => {
		it('should stop when another project opens at the same revision, and leave that project alone', async () => {
			// Prepare
			const release = holdGate();
			const { cx, assist, open } = studio();
			const lengthen = vi.spyOn(cx, 'lengthenForCatch');
			const building = assist.buildTrack();

			// Act
			open();
			release();
			await building;

			// Assert
			expect(cx.project?.title).toBe('second');
			expect(cx.$playhead.get()).toBe(0);
			expect(lengthen).not.toHaveBeenCalled();
			expect(assist.$lastBuild.get()).toBeNull();
			expect(cx.$notice.get()?.message).not.toContain('Stopped building');
		});

		it('should report the run as it stands after a person\'s edit stopped it', async () => {
			// Prepare
			const onTime = { ...HIT, pieceId: 'platform', status: 'onTime' };
			stubs.builtHits = [onTime];
			const release = holdGate();
			const simulateAssist = vi.fn(async (edited: TProject) => ({ revision: edited.revision, duration: edited.length, marbles: [], pieces: [], contacts: [], hits: [{ ...onTime, status: 'missed' }], stats: { computeMs: 0, reusedUntil: 0, steps: 0 } }));
			const { cx, assist } = studio({ simulateAssist });
			const building = assist.buildTrack();

			// Act
			cx.execute([{ type: 'updateProject', patch: { title: 'A person typed this' } }]);
			const edited = cx.project;
			release();
			await building;

			// Assert
			expect(cx.project).toBe(edited);
			expect(simulateAssist).toHaveBeenCalledWith(edited);
			expect(assist.$lastBuild.get()?.isStopped).toBe(true);
			expect(assist.$lastBuild.get()?.message).toContain('0 of 1 note on time');
			expect(assist.$lastBuild.get()?.attention).toMatchObject([{ hitId: 'hit1', status: 'missed' }]);
			// The notice is the report's first sentence; the rest is behind Details
			expect(cx.$notice.get()?.message).toBe('Stopped building: 0 of 1 note on time. The pieces so far stay.');
			expect(cx.$notice.get()?.details).toContain('note 1');
		});

		it('should land what it builds as worked out, so no settle decides again', async () => {
			// Prepare
			const { cx, assist } = studio();
			const landed = vi.spyOn(cx.simulation, 'landWorkedOut');

			// Act
			await assist.buildTrack();

			// Assert
			expect(landed).toHaveBeenCalledWith(BUILT, expect.objectContaining({ label: 'Build Entire Track' }));
		});

		it('should land its steps as one Undo step of its own', async () => {
			// Prepare
			const { cx, assist } = studio();
			stubs.steps = [BUILT, [{ type: 'updateProject', patch: { title: 'Built more' } }]];
			const before = cx.$history.get()?.past.length ?? 0;

			// Act
			await assist.buildTrack();

			// Assert
			expect(cx.project?.title).toBe('Built more');
			expect(cx.$history.get()?.past).toHaveLength(before + 1);
			expect(cx.undoLabel).toBe('Build Entire Track');
		});

		it('should never take in an edit made between its steps', async () => {
			// Prepare
			const { cx, assist } = studio();
			stubs.steps = [BUILT, [{ type: 'updateProject', patch: { title: 'Built more' } }]];
			stubs.between = () => void cx.execute([{ type: 'updateProject', patch: { length: 42 } }]);

			// Act
			await assist.buildTrack();
			cx.undo();

			// Assert
			expect(cx.project?.title).toBe('Built');
			expect(cx.project?.length).not.toBe(42);
		});

		it('should land in its own project', async () => {
			// Prepare
			const { cx, assist } = studio();
			const lengthen = vi.spyOn(cx, 'lengthenForCatch');

			// Act
			await assist.buildTrack();

			// Assert
			expect(cx.project?.title).toBe('Built');
			expect(lengthen).toHaveBeenCalled();
		});
	});

	describe('fix method', () => {
		it('should land what it fixes as worked out, so no settle decides again', async () => {
			// Prepare
			const { cx, assist } = studio();
			const landed = vi.spyOn(cx.simulation, 'landWorkedOut');

			// Act
			await assist.fix();

			// Assert
			expect(landed).toHaveBeenCalledWith(BUILT, expect.anything());
			expect(cx.project?.title).toBe('Built');
		});

		it('should not land in another project at the same revision', async () => {
			// Prepare
			const release = holdGate();
			const { cx, assist, open } = studio();
			const fixing = assist.fix();

			// Act
			open();
			release();
			await fixing;

			// Assert
			expect(cx.project?.title).toBe('second');
		});

		it('should say nothing of a placed platform in another project', async () => {
			// Prepare
			let answer: (value: TAutoPlaceAnswer) => void = () => undefined;
			const { cx, assist, open, project: first } = studio({ autoPlace: () => new Promise((resolve) => (answer = resolve)) });
			const piece = createLinkedPiece('platform', 'marble', 'hit2', 0.2, { id: 'waiting' });
			const marble = { ...createMarble(0, { x: 0, y: 0.6 }, 'marble'), hits: [{ id: 'hit1', time: 1, pitch: 60 }, { id: 'hit2', time: 2, pitch: 62 }], waitsFrom: 'hit2' };
			const held = { ...first, marbles: [marble], track: { ...first.track, pieces: [piece] } } as TProject;
			cx.$history.set(createHistory(held));
			cx.simulation.$result.set({ revision: held.revision, duration: held.length, marbles: [], pieces: [], contacts: [], hits: [HIT], stats: { computeMs: 0, reusedUntil: 0, steps: 0 } } as unknown as TSimulationResult);
			const fixing = assist.fix();
			await vi.waitFor(() => expect(assist.isAnswering).toBe(true));

			// Act
			open();
			answer({ piece: createLinkedPiece('platform', 'marble', 'hit1', 0.3, { id: 'placed' }), angle: 0.3, nextDot: null, computeMs: 1 });
			await fixing;

			// Assert
			expect(cx.project?.track.pieces).toEqual([]);
			expect(cx.$notice.get()?.message ?? '').not.toContain('Placed a platform');
		});

		it('should leave the pieces waiting when Stop comes before the marble is brought back', async () => {
			// Prepare: the note before the break plays, so Fix brings the marble back to the waiting piece
			let answer: (value: unknown) => void = () => undefined;
			const { cx, assist, project: first } = studio({ reconnect: () => new Promise((resolve) => (answer = resolve)) });
			const piece = createLinkedPiece('platform', 'marble', 'hit2', 0.2, { id: 'waiting' });
			const marble = { ...createMarble(0, { x: 0, y: 0.6 }, 'marble'), hits: [{ id: 'hit1', time: 1, pitch: 60 }, { id: 'hit2', time: 2, pitch: 62 }], waitsFrom: 'hit2' };
			const held = { ...first, marbles: [marble], track: { ...first.track, pieces: [piece] } } as TProject;
			cx.$history.set(createHistory(held));
			cx.simulation.$result.set({ revision: held.revision, duration: held.length, marbles: [], pieces: [], contacts: [], hits: [{ ...HIT, pieceId: 'played', status: 'onTime' }], stats: { computeMs: 0, reusedUntil: 0, steps: 0 } } as unknown as TSimulationResult);
			const fixing = assist.fix();
			await vi.waitFor(() => expect(cx.$notice.get()?.actions?.some((action) => action.label === 'Stop')).toBe(true));

			// Act
			cx.$notice.get()?.actions?.find((action) => action.label === 'Stop')?.run();
			answer({ pieces: [], marbles: [{ marbleId: 'marble', handOvers: [], waitsFrom: null }] });
			await fixing;

			// Assert
			expect(cx.project).toBe(held);
			expect(cx.$notice.get()?.message).toBe('The pieces go on waiting where they were.');
		});
	});

	describe('place method', () => {
		it('should not place a piece in another project at the same revision', async () => {
			// Prepare
			let answer: (value: TAutoPlaceAnswer) => void = () => undefined;
			const { cx, assist, open } = studio({ autoPlace: () => new Promise((resolve) => (answer = resolve)) });
			const placing = assist.place(HIT, 'platform');

			// Act
			open();
			answer({ piece: createLinkedPiece('platform', 'marble', 'hit1', 0.3, { id: 'placed' }), angle: 0.3, nextDot: null, computeMs: 1 });
			await placing;

			// Assert
			expect(cx.project?.id).toBe('second');
			expect(cx.project?.track.pieces).toEqual([]);
		});
	});
});
