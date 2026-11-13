import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyProjectCommands, createMarble, createProject, tieOf, type TProject } from '@/modules/project';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { withEditAnswer } from './edit-rule';
import { buildTrack, localBuildDeps } from './build-track';
import { acceptProposal, BUILD_STEP, localProposeDeps, MOVE_PATTERN, propose, type TProposal, type TProposeDeps } from './propose';

let simulator: TSimulator;
let deps: TProposeDeps;
beforeAll(async () => {
	simulator = await createSimulator();
	deps = localProposeDeps(simulator);
});
afterAll(() => simulator.dispose());

/** A marble with four notes close together, nothing placed */
function fourNotes(): TProject {
	const marble = createMarble(0, { x: 0, y: 0.6 }, 'marble');
	const hits = [0.5, 1, 1.5, 2].map((time, index) => ({ id: `hit-${index}`, time }));
	return { ...createProject({ title: 'Propose' }), marbles: [{ ...marble, hits }], length: 2.5 };
}

function asked(project: TProject, hitId: string, kind = 'platform'): Promise<TProposal> {
	return propose(project, { marbleId: 'marble', hitIds: [hitId], kind }, deps);
}

function landed(project: TProject, proposal: TProposal): TProject {
	const [isAccepted, refusal, commands] = acceptProposal(project, proposal);
	if (!isAccepted) throw refusal;
	const [isOk, error, next] = applyProjectCommands(project, commands);
	if (!isOk) throw error;
	return next;
}

describe('propose', () => {
	it('changes nothing, and says the note plays and what it finds', async () => {
		const project = fourNotes();
		const before = JSON.stringify(project);
		const proposal = await asked(project, 'hit-0');
		expect(JSON.stringify(project)).toBe(before);
		expect(proposal.status).toBe('fits');
		expect(proposal.pieces).toHaveLength(1);
		expect(proposal.notes).toEqual([{ hitId: 'hit-0', number: 1, time: 0.5, state: 'onTime', words: 'Note 1 plays on time.' }]);
		expect(proposal.changes).toEqual([]);
		expect(proposal.facts).toMatchObject({ onTime: 1, total: 4, lost: 0, hasRoomAtNext: true });
	});

	it('says what a piece would show and where the marble goes next, for a hint', async () => {
		const proposal = await asked(fourNotes(), 'hit-0');
		expect(proposal.shown.map((piece) => piece.pieceId)).toEqual(proposal.pieces.map((piece) => piece.id));
		expect(proposal.nextDot).not.toBeNull();
		expect(proposal.flight.length).toBeGreaterThan(1);
	});

	it('proposes a flip of a note\'s platform and lands it as one edit', async () => {
		const project = fourNotes();
		const built = landed(project, await asked(project, 'hit-0'));
		const before = built.track.pieces[0]?.angle ?? 0;
		const proposal = await asked(built, 'hit-0', 'flip');
		expect(proposal.status).not.toBe('refused');
		expect(landed(built, proposal).track.pieces[0]?.angle).toBeCloseTo(-before);
	});

	it('proposes Fix as a hint, changing nothing until it lands, and says when there is nothing to fix', async () => {
		const project = fourNotes();
		const built = landed(project, await asked(project, 'hit-0'));
		const piece = built.track.pieces[0];
		if (piece == null) throw new Error('No piece');
		expect((await asked(built, 'hit-0', 'fix')).words).toMatch(/nothing to fix/);
		// The second platform turned steeply by hand has a Problem, and Fix tilts it again
		const two = landed(built, await asked(built, 'hit-1'));
		const second = two.track.pieces[1];
		if (second == null) throw new Error('No second piece');
		const [isTurned, , broken] = applyProjectCommands(two, [{ type: 'updatePiece', pieceId: second.id, patch: { angle: 1.2 } }]);
		if (!isTurned) throw new Error('Not turned');
		const before = JSON.stringify(broken);
		const proposal = await asked(broken, 'hit-1', 'fix');
		expect(JSON.stringify(broken)).toBe(before);
		expect(proposal.status).toBe('fits');
		expect(proposal.pieces.map((item) => item.id)).toEqual([second.id]);
		expect(landed(broken, proposal).track.pieces[1]?.angle).not.toBeCloseTo(1.2);
		expect(await asked(fourNotes(), 'hit-0', 'fix')).toMatchObject({ status: 'refused', words: 'There is no piece here to fix.' });
	});

	it('proposes a removal, says which notes stop playing and shows the piece where it stands', async () => {
		const project = fourNotes();
		const one = landed(project, await asked(project, 'hit-0'));
		const two = landed(one, await asked(one, 'hit-1'));
		const proposal = await asked(two, 'hit-0', 'remove');
		expect(proposal.commands[0]).toEqual({ type: 'removePieces', pieceIds: [two.track.pieces[0]?.id] });
		expect(proposal.shown.map((piece) => piece.pieceId)).toEqual([two.track.pieces[0]?.id]);
		expect(proposal.facts?.lostNumbers).toContain(1);
		expect(proposal.changes.map((change) => change.pieceId)).not.toContain(two.track.pieces[0]?.id);
	});

	it('carries only the commands its verdict judged, when the later pieces\' settle does not apply', async () => {
		const project = fourNotes();
		const one = landed(project, await asked(project, 'hit-0'));
		const two = landed(one, await asked(one, 'hit-1'));
		const settle: TProposeDeps['settle'] = async (request) => ({ ...(await deps.settle(request)), pieces: [], marbles: [{ marbleId: 'gone', handOvers: [], waitsFrom: null }] });
		const proposal = await propose(two, { marbleId: 'marble', hitIds: ['hit-0'], kind: 'flip' }, { ...deps, settle });
		expect(proposal.commands).toEqual([{ type: 'updatePiece', pieceId: two.track.pieces[0]?.id, patch: { angle: -(two.track.pieces[0]?.angle ?? 0) } }]);
		expect(landed(two, proposal).track.pieces[0]?.angle).toBeCloseTo(-(two.track.pieces[0]?.angle ?? 0));
	});

	it('refuses to flip or remove what isn\'t there', async () => {
		const project = fourNotes();
		expect((await asked(project, 'hit-0', 'flip')).status).toBe('refused');
		expect((await asked(project, 'hit-0', 'remove')).status).toBe('refused');
	});

	it('lands exactly what it proposed', async () => {
		const project = fourNotes();
		const proposal = await asked(project, 'hit-0');
		const next = landed(project, proposal);
		expect(next.track.pieces).toEqual(proposal.pieces);
		expect(simulator.simulate(next).hits.find((hit) => hit.hitId === 'hit-0')?.status).toBe('onTime');
	});

	it('refuses a proposal for a track that has changed since', async () => {
		const project = fourNotes();
		const proposal = await asked(project, 'hit-0');
		const [isAccepted, refusal] = acceptProposal(landed(project, proposal), proposal);
		expect(isAccepted).toBe(false);
		expect(refusal?.message).toBe('The track changed since this was proposed. Propose again.');
	});

	it('answers Build up to here past the built notes, with nothing to place', async () => {
		const project = fourNotes();
		const proposal = await asked(project, 'hit-2');
		expect(proposal.status).toBe('buildUpTo');
		expect(proposal.words).toMatch(/^Build up to here/);
		expect(proposal.commands).toEqual([]);
		expect(acceptProposal(project, proposal)[0]).toBe(false);
		expect((await propose(project, { marbleId: 'marble', hitIds: ['hit-2'], kind: 'platform' }, deps, { isAnyDot: true })).status).not.toBe('buildUpTo');
	});

	it('says why when nothing can be placed, and accepts nothing', async () => {
		const project = fourNotes();
		const proposal = await propose(project, { marbleId: 'marble', hitIds: ['hit-0'], kind: 'platform' }, { ...deps, autoPlace: () => Promise.reject(new Error('No tilt works for this note.')) });
		expect(proposal.status).toBe('refused');
		expect(proposal.words).toBe('No tilt works for this note.');
		expect(acceptProposal(project, proposal)[0]).toBe(false);
	});

	it('states the facts on a piece already there, and lists what it would change', async () => {
		let project = fourNotes();
		for (const hitId of ['hit-0', 'hit-1', 'hit-2']) project = landed(project, await asked(project, hitId));
		const proposal = await asked(project, 'hit-1');
		expect(proposal.pieces[0]?.id).toBe(project.track.pieces[1]?.id);
		expect(proposal.facts?.total).toBe(4);
		for (const change of proposal.changes) expect(['changed', 'removed', 'moved']).toContain(change.how);
	});
});

describe('propose across a rest', () => {
	/** A note, then `seconds` of silence before the next */
	async function rest(seconds = 2.5): Promise<TProject> {
		const project = fourNotes();
		const marble = project.marbles[0];
		if (marble == null) throw new Error('No marble');
		const gapped: TProject = { ...project, length: 3.5 + seconds, marbles: [{ ...marble, hits: [{ id: 'hit-0', time: 0.5 }, { id: 'hit-1', time: 0.5 + seconds }] }] };
		return landed(gapped, await asked(gapped, 'hit-0'));
	}

	it('proposes a Switchback as a Pattern, so it stands as one in the strip and Layers as a Curved Rail does', async () => {
		// The Switchback search simulates every candidate, about 370, up to the next note, so its time grows with the rest:
		// 3.3 s for 2.5 s of silence, which passed 5 s under the full suite's load. 1.1 s still takes a Switchback, in under 1 s
		const project = await rest(1.1);
		const proposal = await asked(project, 'hit-1', 'switchback');
		expect(['fits', 'problems']).toContain(proposal.status);
		expect(proposal.pieces[0]?.layout).toBe('switchback');
		const groups = landed(project, proposal).track.groups;
		expect(groups.map((group) => group.pattern?.kind)).toEqual(['switchback']);
		expect(groups[0]?.pieceIds).toEqual([proposal.pieces[0]?.id]);
	});

	it('proposes a rail, whose note the marble then reaches and a piece can play', async () => {
		const project = await rest();
		const proposal = await asked(project, 'hit-1', 'rail');
		expect(['fits', 'problems']).toContain(proposal.status);
		expect(proposal.pieces[0]?.type).toBe('rail');
		expect(proposal.gap?.check).not.toBeNull();
		expect(proposal.facts?.hasRoomAtNext).toBeNull();
		expect(proposal.notes[0]?.state).toBe('reached');
		expect(landed(project, proposal).track.pieces.at(-1)?.id).toBe(proposal.pieces[0]?.id);
	});

	it('fills a rest a single rail can hold with one stroke, and says why not past that', async () => {
		const project = await rest();
		const marble = project.marbles[0];
		if (marble == null) throw new Error('No marble');
		// 2.5 s of silence is more than a single rail holds
		await expect((async () => deps.gapPiece({ type: 'curve', project, marbleId: 'marble', fromHitId: 'hit-0', toHitId: 'hit-1' }))()).rejects.toThrow(/1.55 s at most/);
		const shorter: TProject = { ...project, marbles: [{ ...marble, hits: [{ id: 'hit-0', time: 0.5 }, { id: 'hit-1', time: 1.7 }] }] };
		const answer = await deps.gapPiece({ type: 'curve', project: shorter, marbleId: 'marble', fromHitId: 'hit-0', toHitId: 'hit-1' });
		expect(answer.piece.layout).toBeUndefined();
		// One wire that curls up behind where the marble meets it, so it reads as a curve
		expect(answer.piece.path?.points[0]?.y).toBeGreaterThan(0.015);
		// It lets go before the note, within what a Curved Rail may be off
		expect(answer.check?.leaveTime).toBeGreaterThan(1.5);
		expect(answer.check?.leaveTime).toBeLessThan(1.7);
	});

	it('says why when no rail fits, and a rest needs a note before it', async () => {
		const project = await rest();
		const none = await propose(project, { marbleId: 'marble', hitIds: ['hit-1'], kind: 'rail' }, { ...deps, gapPiece: () => Promise.reject(new Error('The frame has no room')) });
		expect(none.status).toBe('refused');
		expect(none.words).toBe('The frame has no room');
		const first = await asked(project, 'hit-0', 'rail');
		expect(first.status).toBe('refused');
		expect(first.words).toMatch(/first/);
	});
});

describe('propose a Pattern', () => {
	/** Eight notes 0.4 s apart, the first with its piece */
	async function regular(): Promise<TProject> {
		const project = fourNotes();
		const marble = project.marbles[0];
		if (marble == null) throw new Error('No marble');
		const hits = Array.from({ length: 8 }, (_, index) => ({ id: `hit-${index}`, time: 0.5 + index * 0.4 }));
		const notes: TProject = { ...project, gravity: 0.5, length: 4.5, marbles: [{ ...marble, hits }] };
		return landed(notes, await asked(notes, 'hit-0'));
	}

	it('fits a Zigzag over the notes asked, each with its verdict, and lands it', async () => {
		const project = await regular();
		const ids = ['hit-1', 'hit-2', 'hit-3', 'hit-4'];
		const before = JSON.stringify(project);
		const proposal = await propose(project, { marbleId: 'marble', hitIds: ids, kind: 'zigzag' }, deps);
		expect(JSON.stringify(project)).toBe(before);
		expect(proposal.status).toBe('fits');
		expect(proposal.notes.map((note) => note.state)).toEqual(['onTime', 'onTime', 'onTime', 'onTime']);
		expect(proposal.pieces.length).toBeGreaterThanOrEqual(4);
		// How the stretch comes out, to compare with the reference without a dry run: columns about a Width apart
		expect(proposal.measures?.onTime).toBe(4);
		expect(proposal.measures?.columnSpacing).toBeCloseTo(0.1, 1);
		expect(proposal.measures?.dropPerHit).toBeGreaterThan(0);
		expect(proposal.measures?.medianTilt).toBeGreaterThan(0);
		const next = landed(project, proposal);
		expect(next.track.groups.at(-1)?.pattern?.kind).toBe('zigzag');
		const played = simulator.simulate(next).hits.filter((hit) => ids.includes(hit.hitId));
		expect(played.every((hit) => hit.status === 'onTime' || hit.status === 'drifting')).toBe(true);
	});

	it('moves a live Pattern on the wall: the piece before sends the marble to its new first dot and it fits again from there', async () => {
		const project = await regular();
		const zigzag = landed(project, await propose(project, { marbleId: 'marble', hitIds: ['hit-1', 'hit-2', 'hit-3', 'hit-4'], kind: 'zigzag' }, deps));
		const group = zigzag.track.groups.at(-1);
		const dot = simulator.simulate(zigzag).hits.find((hit) => hit.hitId === 'hit-1')?.dot;
		if (group == null || dot == null) throw new Error('No Zigzag');
		const before = JSON.stringify(zigzag);
		// Out from its columns, and in toward the other column, where the bar after can't take the change up
		const inward = Math.sign((simulator.simulate(zigzag).hits.find((hit) => hit.hitId === 'hit-2')?.dot?.x ?? 0) - dot.x);
		for (const shift of [-0.03 * inward, 0.03 * inward]) {
			const proposal = await propose(zigzag, { marbleId: 'marble', hitIds: ['hit-1'], kind: MOVE_PATTERN, settings: { groupId: group.id, dot: { x: dot.x + shift, y: dot.y } } }, deps);
			expect(JSON.stringify(zigzag)).toBe(before);
			expect(proposal.status).toBe('fits');
			// Its hint is the whole Pattern, the pieces that keep their tilt too, none of them red
			expect(proposal.shown.map((piece) => piece.pieceId).sort()).toEqual([...group.pieceIds].sort());
			expect(proposal.misfits).toEqual([]);
			const moved = landed(zigzag, proposal);
			const run = simulator.simulate(moved);
			expect(run.hits.find((hit) => hit.hitId === 'hit-1')?.dot?.x).toBeCloseTo(dot.x + shift, 2);
			expect(run.hits.filter((hit) => ['hit-1', 'hit-2', 'hit-3', 'hit-4'].includes(hit.hitId)).every((hit) => hit.status === 'onTime' || hit.status === 'drifting')).toBe(true);
			expect(moved.track.groups.find((item) => item.id === group.id)?.pattern?.kind).toBe('zigzag');
		}
	});

	it('keeps a dragged dot where the bar before sends it, when the bar after can not take the change up', async () => {
		const project = await regular();
		const zigzag = landed(project, await propose(project, { marbleId: 'marble', hitIds: ['hit-1', 'hit-2', 'hit-3', 'hit-4'], kind: 'zigzag' }, deps));
		const run = simulator.simulate(zigzag);
		const [dot, second] = ['hit-1', 'hit-2'].map((hitId) => run.hits.find((hit) => hit.hitId === hitId)?.dot);
		if (dot == null || second == null) throw new Error('No Zigzag');
		const asked = { x: dot.x + 0.03 * Math.sign(second.x - dot.x), y: dot.y };
		const answer = await deps.settle({ before: zigzag, after: zigzag, movedDot: { marbleId: 'marble', hitId: 'hit-1', dot: asked } });
		// The marble then flies on for real from a later note, rather than the drag going back on itself
		expect(answer.heldFrom.length).toBeGreaterThan(0);
		const dragged = simulator.simulate(withEditAnswer(zigzag, answer)).hits.find((hit) => hit.hitId === 'hit-1')?.dot;
		expect(dragged?.x).toBeCloseTo(asked.x, 2);
	});

	it('moves a live Pattern along its row; the notes it leaves keep their pieces as plain ones', async () => {
		const project = await regular();
		const zigzag = landed(project, await propose(project, { marbleId: 'marble', hitIds: ['hit-1', 'hit-2', 'hit-3'], kind: 'zigzag' }, deps));
		const group = zigzag.track.groups.at(-1);
		if (group == null) throw new Error('No Zigzag');
		const ask = (shift: number) => propose(zigzag, { marbleId: 'marble', hitIds: ['hit-1'], kind: MOVE_PATTERN, settings: { groupId: group.id, shift } }, deps);
		expect((await ask(9)).words).toMatch(/no notes that far/);
		for (const [shift, hitIds] of [[1, ['hit-2', 'hit-3', 'hit-4']], [-1, ['hit-0', 'hit-1', 'hit-2']]] as const) {
			const proposal = await ask(shift);
			expect(proposal.status).toBe('fits');
			const moved = landed(zigzag, proposal);
			const now = moved.track.groups.find((item) => item.id === group.id);
			expect(now?.pattern?.hitIds).toEqual(hitIds);
			const left = shift > 0 ? 'hit-1' : 'hit-3';
			expect(moved.track.pieces.some((piece) => tieOf(piece)?.hitId === left && !(now?.pieceIds ?? []).includes(piece.id))).toBe(true);
		}
	});

	it('names the note when a Pattern is refused, and places nothing', async () => {
		const project = await regular();
		const words = "Zigzag doesn't fit at Note 2 of Marble 1. Nothing changed.";
		const refusing: TProposeDeps = { ...deps, pattern: () => ({ commands: [], refusal: { marbleId: 'marble', hitId: 'hit-1', words }, verdicts: [{ hitId: 'hit-1', fits: false, words: 'The marble misses this note.' }], ending: null }) };
		const proposal = await propose(project, { marbleId: 'marble', hitIds: ['hit-1', 'hit-2'], kind: 'zigzag' }, refusing);
		expect(proposal.commands).toEqual([]);
		expect(proposal.status).toBe('refused');
		expect(proposal.words).toBe(words);
		expect(proposal.notes[0]?.words).toBe('The marble misses this note.');
	});

	it('places a plain platform asked for after a rest, the marble falling through the silence', async () => {
		const project = fourNotes();
		const marble = project.marbles[0];
		if (marble == null) throw new Error('No marble');
		const gapped: TProject = { ...project, length: 6, marbles: [{ ...marble, hits: [{ id: 'hit-0', time: 0.5 }, { id: 'hit-1', time: 3 }] }] };
		const placed = landed(gapped, await asked(gapped, 'hit-0', 'platform'));
		const proposal = await propose(placed, { marbleId: 'marble', hitIds: ['hit-1'], kind: 'platform' }, deps);
		expect(proposal.ask.kind).toBe('platform');
		expect(proposal.base).toBe(placed);
		expect(proposal.status).not.toBe('buildUpTo');
	});
});

describe("propose: Next, Build Entire Track's step", () => {
	/** Every open note in time order, each taking what Next shows first */
	async function stepThrough(project: TProject, onStep?: (before: TProject, after: TProject) => void): Promise<TProject> {
		let current = project;
		for (let step = 0; step < 20; step++) {
			const open = simulator.simulate(current).hits.filter((hit) => hit.status === 'open').sort((a, b) => a.targetTime - b.targetTime)[0];
			if (open == null) break;
			const proposal = await propose(current, { marbleId: open.marbleId, hitIds: [open.hitId], kind: BUILD_STEP }, deps, { isAnyDot: true });
			expect(proposal.status, `Note ${open.hitId}: ${proposal.words ?? ''}`).not.toBe('refused');
			const next = landed(current, proposal);
			onStep?.(current, next);
			current = next;
		}
		return current;
	}

	/** Pieces as they stand, without the IDs and names a build numbers by its own counts */
	function shapes(project: TProject): string[] {
		return project.track.pieces.filter((piece) => piece.type !== 'bowl').map(({ id: _id, name: _name, ...rest }) => JSON.stringify(rest)).sort();
	}

	/** Two short phrases with a rest between, the second a stretch a Pattern takes */
	function phrases(): TProject {
		const marble = createMarble(0, { x: 0, y: 0.6 }, 'marble');
		const hits = [0.6, 1.0, 1.4, 3.0, 3.35, 3.7, 4.05].map((time, index) => ({ id: `hit-${index}`, time }));
		return { ...createProject({ title: 'Next' }), marbles: [{ ...marble, hits }], length: 5 };
	}

	it('names what it chose, and never changes a piece before the note', async () => {
		const kinds: string[] = [];
		await stepThrough(phrases(), (before, after) => {
			for (const piece of before.track.pieces) expect(after.track.pieces.find((item) => item.id === piece.id)).toEqual(piece);
			kinds.push(after.track.pieces.length > before.track.pieces.length ? 'placed' : 'none');
		});
		expect(kinds.length).toBeGreaterThan(0);
		expect(kinds.every((kind) => kind === 'placed')).toBe(true);
	});

	it('goes on after a Curved Rail with what the build places there, where plain platforms break a note', async () => {
		// A phrase, a 1.3 s rest and a quicker phrase
		const marble = createMarble(0, { x: 0, y: 0.6 }, 'marble');
		const hits = [0.6, 0.9, 1.2, 2.5, 2.7, 2.9, 3.1].map((time, index) => ({ id: `hit-${index}`, time }));
		let railed: TProject = { ...createProject({ title: 'Rest' }), gravity: 0.25, marbles: [{ ...marble, hits }], length: 4.5 };
		const take = async (from: TProject, hitId: string, kind: string): Promise<[TProposal, TProject]> => {
			const proposal = await propose(from, { marbleId: 'marble', hitIds: [hitId], kind }, deps, { isAnyDot: true });
			return [proposal, landed(from, proposal)];
		};
		[, railed] = await take(railed, 'hit-0', BUILD_STEP);
		const [rest, afterRest] = await take(railed, 'hit-3', BUILD_STEP);
		expect(rest.step?.kind).toBe('longRail');
		// What the bar offered after the rest before, a plain Platform on each note, sends the marble through the second
		const [first, onePlatform] = await take(afterRest, 'hit-3', 'platform');
		const [second] = await take(onePlatform, 'hit-4', 'platform');
		expect([first.status, second.status]).toEqual(['fits', 'problems']);
		// Next is the build's Staircase there, and every note it plays is on time
		const [next] = await take(afterRest, 'hit-3', BUILD_STEP);
		expect(next.step?.kind).toBe('staircase');
		expect(next.status).toBe('fits');
		expect(next.facts?.lost).toBe(0);
	});

	it('places what Build Entire Track places, where the build never backs up', async () => {
		const project = phrases();
		const built = await buildTrack(project, localBuildDeps(simulator));
		// The build took every first choice: no back-up, no turn of an earlier piece, no second release
		expect(built.attempts).toBe(1);
		expect([built.counts.backtrack, built.counts.unblock, built.counts.rewind, built.counts.frame, built.counts.lean, built.counts.failed]).toEqual([0, 0, 0, 0, 0, 0]);
		const stepped = await stepThrough(project);
		expect(shapes(stepped)).toEqual(shapes(built.project));
	});
});
