import { describe, expect, it } from 'vitest';
import type { TProposal } from '@/modules/building';
import { createProject, toGroupKey, toHitKey, toRangeKey, type TProject } from '@/modules/project';
import { createLinkedPiece, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import { acceptWords, askOf, barRows, causeWords, rowWords, barTargetOf, defaultChoice, frontierStop, moveReason, moveVerdict, oneLine, plainWords, selectionOfStop, senderOf, standingWords, stopAfterAccept, stopBeside, stopsOf, targetContextKeys, targetRevealIds, whereTitle, whereWords, withNoteNames, type TBarTarget } from './bar';
import { moveGhost, pickSelection } from './PatternsCx';

/** Notes at these times on one marble, the first `built` with a platform each */
function track(times: number[], built = 0): TProject {
	const base = createProject();
	const marble = { ...(base.marbles[0] ?? { id: 'm', name: 'Melody' }), id: 'm', hits: times.map((time, index) => ({ id: `h${index + 1}`, time })) } as TProject['marbles'][number];
	const pieces = times.slice(0, built).map((_, index) => createLinkedPiece('platform', 'm', `h${index + 1}`, 0.2, { id: `p${index + 1}` }));
	return { ...base, marbles: [marble], track: { pieces, groups: [] } };
}

const EVEN = [1, 1.5, 2, 2.5];
const WITH_REST = [1, 1.5, 5, 5.5];

const hit = (id: string): string => toHitKey('m', id);

function targetOf(project: TProject, selection: string[]): TBarTarget {
	const target = barTargetOf(project, selection);
	if (target == null) throw new Error('No target');
	return target;
}

describe('barTargetOf', () => {
	it('is about an open note at the frontier, and past it asks to build up to here', () => {
		const project = track(EVEN, 1);
		expect(targetOf(project, [hit('h2')])).toMatchObject({ kind: 'note', number: 2, total: 4, stage: 'open' });
		const past = targetOf(project, [hit('h3')]);
		expect(past).toMatchObject({ stage: 'pastBuilt' });
		expect(defaultChoice(past)).toBe('buildUpTo');
	});

	// A piece reached inside its Pattern, by a deep click or its Layers row, is now its own note rather than the whole Pattern
	it("reads a click on a live Pattern's piece as the whole Pattern, and the piece reached inside it as its note in the Pattern", () => {
		const base = track(EVEN, 4);
		const project: TProject = { ...base, track: { ...base.track, groups: [{ id: 'zz', name: 'Zigzag', marbleId: 'm', pieceIds: ['p2', 'p3', 'p4'], pattern: { kind: 'zigzag', hitIds: ['h2', 'h3', 'h4'], width: 0.14, bounce: 0.5 } }] } };
		const selection = pickSelection(project, 'p3', false);
		expect(selection[0]).toBe(toGroupKey('zz'));
		expect(targetOf(project, selection)).toMatchObject({ kind: 'notes', first: 2, last: 4, group: { id: 'zz' } });
		expect(targetOf(project, pickSelection(project, 'p3', true))).toMatchObject({ kind: 'note', number: 3, group: { id: 'zz' } });
	});

	it('takes a platform as the note it plays, and it is the end of what is built', () => {
		expect(targetOf(track(EVEN, 2), ['p2'])).toMatchObject({ kind: 'note', number: 2, stage: 'built', isLastBuilt: true });
		expect(targetOf(track(EVEN, 3), ['p2'])).toMatchObject({ isLastBuilt: false });
	});

	it('reads several notes as a range, whichever order they were selected in', () => {
		const target = targetOf(track(EVEN, 4), [hit('h3'), hit('h1'), hit('h2')]);
		expect(target).toMatchObject({ kind: 'notes', first: 1, last: 3, hitIds: ['h1', 'h2', 'h3'] });
		expect(whereWords(target)).toBe('3 notes');
		expect(whereTitle(target)).toBe('Notes 1 to 3');
		expect(standingWords(track(EVEN, 0), targetOf(track(EVEN, 0), [hit('h1'), hit('h2')]))).toBe('Notes');
		expect(standingWords(track(EVEN, 2), targetOf(track(EVEN, 2), [hit('h1'), hit('h2')]))).toBe('Platforms');
	});

	it('has nothing to say on notes of two marbles or anything else', () => {
		const project = track(EVEN, 1);
		expect(barTargetOf(project, [])).toBeNull();
		expect(barTargetOf(project, [hit('h1'), toHitKey('other', 'x')])).toBeNull();
		expect(barTargetOf(project, ['m'])).toBeNull();
	});
});

describe('stops', () => {
	it('stops on a long rest between two notes', () => {
		const stops = stopsOf(track(WITH_REST, 2), 'm');
		expect(stops.map((stop) => stop.kind)).toEqual(['note', 'note', 'rest', 'note', 'note']);
	});

	it('moves by one stop, and a rest counts', () => {
		const project = track(WITH_REST, 2);
		const stop = stopBeside(project, targetOf(project, ['p2']), 1);
		expect(stop?.kind).toBe('rest');
		if (stop == null) throw new Error('No stop');
		const selection = selectionOfStop(project, stop);
		const rest = targetOf(project, selection);
		expect(rest.kind).toBe('rest');
		expect(whereWords(rest)).toBe('Rest · 3.5 s');
		expect(stopBeside(project, rest, -1)).toMatchObject({ kind: 'note', number: 2 });
		expect(stopBeside(project, rest, 1)).toMatchObject({ kind: 'note', number: 3 });
	});

	it('selects a built note by its platform and an open one by its note', () => {
		const project = track(EVEN, 1);
		const [first, second] = stopsOf(project, 'm');
		if (first == null || second == null) throw new Error('No stops');
		expect(selectionOfStop(project, first)).toEqual(['p1']);
		expect(selectionOfStop(project, second)).toEqual([hit('h2')]);
	});

	it('finds where building goes on: the first open note, or the rest before it', () => {
		expect(frontierStop(track(EVEN, 2), 'm')).toMatchObject({ kind: 'note', number: 3 });
		expect(frontierStop(track(WITH_REST, 2), 'm')?.kind).toBe('rest');
		expect(frontierStop(track(EVEN, 4), 'm')).toBeNull();
	});

	it('names the piece that sends the marble to a note or a rest, the last of its own it touched before', () => {
		const run = (times: number[]): TSimulationResult =>
			({
				hits: times.map((time, index) => ({ marbleId: 'm', hitId: `h${index + 1}`, targetTime: time })),
				contacts: [
					{ marbleId: 'm', kind: 'piece', otherId: 'p1', time: times[0] },
					{ marbleId: 'm', kind: 'piece', otherId: 'p2', time: times[1] },
					{ marbleId: 'm', kind: 'piece', otherId: 'stray', time: (times[1] ?? 0) + 0.1 }
				]
			}) as unknown as TSimulationResult;
		const open = track(EVEN, 1);
		expect(senderOf(open, run(EVEN), targetOf(open, [hit('h2')]))).toMatchObject({ piece: { id: 'p1' }, stop: { kind: 'note', number: 1 } });
		// Its own platform isn't what sends the marble there, and a piece tied to nothing isn't counted
		const built = track(EVEN, 2);
		expect(senderOf(built, run(EVEN), targetOf(built, ['p2']))?.piece.id).toBe('p1');
		const rest = track(WITH_REST, 2);
		expect(senderOf(rest, run(WITH_REST), targetOf(rest, [toRangeKey('m', 1.5, 5)]))).toMatchObject({ piece: { id: 'p2' }, stop: { kind: 'note', number: 2 } });
		expect(senderOf(open, null, targetOf(open, [hit('h2')]))).toBeNull();
	});

	it('names a rest\'s rail by what it is: one curved stroke is a Curved Rail, turns a Switchback', () => {
		const base = track(WITH_REST, 2);
		const rail = (layout: 'curve' | 'c' | 'switchback' | 'path'): TProject => ({ ...base, track: { ...base.track, pieces: [...base.track.pieces, { ...createLinkedPiece('rail', 'm', 'h2', 0, { id: 'r1' }), layout }] } });
		const words = (layout: 'curve' | 'c' | 'switchback' | 'path'): string => standingWords(rail(layout), targetOf(rail(layout), [toRangeKey('m', 1.5, 5)]));
		expect(words('curve')).toBe('Curved Rail');
		expect(words('c')).toBe('Curved Rail');
		expect(words('switchback')).toBe('Switchback');
		expect(words('path')).toBe('Rail');
	});

	it('takes a dragged silence as a rest', () => {
		const project = track(WITH_REST, 2);
		expect(targetOf(project, [toRangeKey('m', 2, 3)])).toMatchObject({ kind: 'rest', gap: { fromHitId: 'h2', toHitId: 'h3' } });
	});
});

describe('stopAfterAccept', () => {
	const SIX = [1, 1.5, 2, 2.5, 3, 3.5];

	/** What an accept on `asked` landed: the pieces `after` has that `before` hadn't */
	function landed(before: TProject, after: TProject, asked: string[]): Pick<TProposal, 'ask' | 'base' | 'pieces'> {
		return { ask: { marbleId: 'm', hitIds: asked, kind: 'step' }, base: before, pieces: after.track.pieces.filter((piece) => !before.track.pieces.some((item) => item.id === piece.id)) };
	}

	it('goes past every note a step placed, such as a Zigzag over three notes, to the next open note', () => {
		const before = track(SIX, 1);
		expect(stopAfterAccept(track(SIX, 4), targetOf(before, [hit('h2')]), landed(before, track(SIX, 4), ['h2']))).toMatchObject({ kind: 'note', number: 5 });
	});

	it('goes on to the next note after a single note', () => {
		const before = track(SIX, 1);
		expect(stopAfterAccept(track(SIX, 2), targetOf(before, [hit('h2')]), landed(before, track(SIX, 2), ['h2']))).toMatchObject({ kind: 'note', number: 3 });
	});

	it('goes to the empty rest before the next open note', () => {
		const before = track(WITH_REST, 0);
		expect(stopAfterAccept(track(WITH_REST, 2), targetOf(before, [hit('h1')]), landed(before, track(WITH_REST, 2), ['h1']))?.kind).toBe('rest');
	});

	it("goes from a rest's rail to the note after it, which it leaves open", () => {
		const before = track(WITH_REST, 2);
		const after: TProject = { ...before, track: { ...before.track, pieces: [...before.track.pieces, { ...createLinkedPiece('rail', 'm', 'h2', 0, { id: 'r1' }), layout: 'curve' }] } };
		expect(stopAfterAccept(after, targetOf(before, [toRangeKey('m', 1.5, 5)]), landed(before, after, ['h3']))).toMatchObject({ kind: 'note', number: 3 });
	});

	it('goes to the stop after the notes asked when it changed what was built', () => {
		const built = track(SIX, 6);
		expect(stopAfterAccept(built, targetOf(built, ['p2']), landed(built, built, ['h2', 'h3', 'h4']))).toMatchObject({ kind: 'note', number: 5 });
	});
});

describe('barRows', () => {
	const ids = (project: TProject, selection: string[], open = 2): string[] => barRows(project, targetOf(project, selection), open).map((row) => row.id);

	it('offers an open note Platform and the stretches, then Build Entire Track last', () => {
		expect(ids(track(EVEN, 1), [hit('h2')])).toEqual(['platform', 'zigzag', 'staircase', 'buildEntire']);
	});

	it('offers a rest what fills a rest, then the plain piece, in the order Build fills one', () => {
		const project = track(WITH_REST, 2);
		expect(ids(project, [toRangeKey('m', 1.5, 5)])).toEqual(['longRail', 'switchback', 'platform', 'buildEntire']);
	});

	it("takes Build Entire Track's step by default on an open note and an open rest, named only by what it chose", () => {
		const project = track(WITH_REST, 2);
		const rest = targetOf(project, [toRangeKey('m', 1.5, 5)]);
		const note = targetOf(track(EVEN, 1), [hit('h2')]);
		expect(defaultChoice(rest)).toBe('step');
		expect(defaultChoice(note)).toBe('step');
		// Until it answers it guesses nothing, and where it places nothing it says so
		expect(acceptWords(project, rest, 'step', false)).toBe('Checking…');
		expect(acceptWords(project, note, 'step', false, null)).toBe('Checking…');
		expect(acceptWords(project, note, 'step', false, { status: 'refused' } as TProposal)).toBe('Nothing Fits');
		expect(acceptWords(project, note, 'step', false, { step: { kind: 'zigzag', notes: 3 } } as TProposal)).toBe('Add Zigzag · 3 notes');
		expect(acceptWords(project, rest, 'step', true, { step: { kind: 'switchback', notes: 1 } } as TProposal)).toBe('Add Switchback Anyway');
	});

	it('offers a built note Change to, Rebuild From Here and Remove', () => {
		const rows = barRows(track(EVEN, 4), targetOf(track(EVEN, 4), ['p2']), 0);
		expect(rows.map((row) => row.label)).toEqual(['Change to Zigzag · 3 notes', 'Change to Staircase · 3 notes', 'Rebuild From Here', 'Remove']);
		expect(rows[2]?.note).toBe('Keeps Notes 1 to 2');
	});

	it('offers a range of built notes the same, without counting them again', () => {
		const project = track(EVEN, 4);
		const rows = barRows(project, targetOf(project, [hit('h2'), hit('h3')]), 0);
		expect(rows.map((row) => row.label)).toEqual(['Change to Zigzag', 'Change to Staircase', 'Rebuild From Here', 'Remove']);
	});

	it('says a one-sentence reason without its period, and keeps longer ones as they are', () => {
		expect(oneLine('Note 12 of Melody lies outside the frame.')).toBe('Note 12 of Melody lies outside the frame');
		expect(oneLine('The rail lets go 0.70 s early for the note at 0:09.')).toBe('The rail lets go 0.70 s early for the note at 0:09');
		expect(oneLine('Zigzag doesn\'t fit. Try a higher Hop Height.')).toBe('Zigzag doesn\'t fit. Try a higher Hop Height.');
	});

	it('has no dropdown past the built notes, where the bar offers only Build Up to Here', () => {
		expect(ids(track(EVEN, 1), [hit('h3')])).toEqual([]);
	});
});

describe('acceptWords', () => {
	it('names what a press does', () => {
		const project = track(EVEN, 1);
		const open = targetOf(project, [hit('h2')]);
		expect(acceptWords(project, open, 'platform', false)).toBe('Add Platform');
		expect(acceptWords(project, open, 'zigzag', false)).toBe('Add Zigzag · 3 notes');
		expect(acceptWords(project, targetOf(project, ['p1']), 'staircase', false)).toBe('Change to Staircase · 4 notes');
		expect(acceptWords(project, targetOf(project, ['p1']), 'remove', true)).toBe('Remove Anyway');
	});
});

describe('causeWords', () => {
	it('says a marble sent past a platform from the piece that sends it, and keeps other words as they are', () => {
		const base = track(EVEN, 2);
		const project = { ...base, track: { ...base.track, pieces: base.track.pieces.map((piece, index) => ({ ...piece, name: `Platform ${index + 1}` })) } };
		const target = targetOf(project, ['p2']);
		const sender = { piece: project.track.pieces[0] as TProject['track']['pieces'][number] };
		expect(causeWords(project, target, sender, { label: 'Missed', detail: 'Marble 1 passes Platform 2 without touching it' })).toBe('Platform 1 sends Marble 1 past Platform 2');
		expect(causeWords(project, target, sender, { label: 'Missed', detail: 'Lands 12 ms before the note' })).toBe('Lands 12 ms before the note');
		expect(causeWords(project, target, null, { label: 'Missed', detail: 'Marble 1 passes Platform 2 without touching it' })).toBe('Marble 1 passes Platform 2 without touching it');
	});
});

describe('targetRevealIds', () => {
	it('keeps a note with its platform in view, and an empty rest by the note before it', () => {
		const project = track(WITH_REST, 2);
		expect(targetRevealIds(targetOf(project, ['p1']))).toEqual([hit('h1'), 'p1']);
		expect(targetRevealIds(targetOf(project, [toRangeKey('m', 1.5, 5)]))).toEqual([hit('h2')]);
	});
});

describe('moveVerdict', () => {
	let id = 0;
	const note = (state: 'onTime' | 'reached' | 'off'): TProposal['notes'][number] => ({ hitId: `h${++id}`, number: 1, time: 1, state, words: '' });
	const proposal = (status: TProposal['status'], notes: TProposal['notes'], reasons: TProposal['reasons'] = []): TProposal => ({ status, notes, reasons }) as TProposal;

	it('says what a drop would do in a few words, checking until propose answers', () => {
		expect(moveVerdict(null)).toEqual({ words: 'Checking…', tone: 'asking' });
		expect(moveVerdict(proposal('fits', [note('onTime')]))).toEqual({ words: 'Plays', tone: 'good' });
		expect(moveVerdict(proposal('problems', [note('onTime'), note('off'), note('reached'), note('off')]))).toEqual({ words: 'Breaks 3 notes', tone: 'bad' });
		expect(moveVerdict(proposal('refused', [note('off')])).words).toBe('Breaks 1 note');
		expect(moveVerdict(proposal('refused', [], [{ kind: 'rolls', pieceId: 'p', hitId: 'h9' }, { kind: 'late', marbleId: 'm', hitId: 'h9', why: '' }])).words).toBe('Breaks 1 note');
		expect(moveVerdict(proposal('refused', [])).words).toBe("Doesn't fit");
	});
});

describe('moveGhost', () => {
	const piece = (pieceId: string, x = 0): TResolvedPiece => ({ pieceId, position: { x, y: 0 } }) as TResolvedPiece;
	const dragged = [piece('a'), piece('b'), piece('c')];
	const proposal = (status: TProposal['status'], shown: TResolvedPiece[], misfits?: string[]): TProposal => ({ status, shown, ...(misfits != null ? { misfits } : {}) }) as TProposal;

	it('shows every piece of the Pattern, red where its note does not play or the answer could not place it', () => {
		const fits = moveGhost(proposal('fits', [piece('a', 1), piece('b', 1), piece('c', 1)], []), dragged);
		expect(fits.shape.map((item) => item.position.x)).toEqual([1, 1, 1]);
		expect(fits.misfits.size).toBe(0);
		const partly = moveGhost(proposal('refused', [piece('a', 1)], []), dragged);
		expect(partly.shape.map((item) => item.pieceId)).toEqual(['a', 'b', 'c']);
		expect([...partly.misfits]).toEqual(['b', 'c']);
		expect([...moveGhost(proposal('problems', [piece('a', 1), piece('b', 1), piece('c', 1)], ['b']), dragged).misfits]).toEqual(['b']);
		expect(moveGhost(proposal('refused', []), dragged).misfits.size).toBe(3);
		expect(moveGhost(proposal('problems', [piece('a', 1), piece('b', 1), piece('c', 1)], []), dragged).misfits.size).toBe(3);
	});
});

describe('moveReason', () => {
	const base = track(EVEN, 2);
	const proposal = (status: TProposal['status'], fields: Partial<TProposal> = {}): TProposal => ({ status, notes: [], reasons: [], words: null, base, ...fields }) as TProposal;

	it("says why in one short line, in the person's words, never the builder's numbers", () => {
		expect(moveReason(null)).toBeNull();
		expect(moveReason(proposal('fits'))).toBeNull();
		expect(moveReason(proposal('problems', { reasons: [{ kind: 'outsideBand', marbleId: 'm', hitId: 'h3' }] }))).toBe('Note 3 leaves the frame');
		expect(moveReason(proposal('problems', { reasons: [{ kind: 'rolls', pieceId: 'p2', hitId: 'h2' }] }))).toBe(`Rolls on ${base.track.pieces[1]?.name ?? 'a piece'}`);
		expect(moveReason(proposal('refused', { notes: [{ hitId: 'h3', number: 3, time: 2, state: 'off', words: '' }] }))).toBe("Note 3 doesn't play");
		expect(moveReason(proposal('refused', { words: 'Zigzag doesn\'t fit here. The 0.25 s hop needs more than 40° of tilt at Width 10 cm. Nothing moved.' }))).toBe('Steeper than its Tilt Limit');
		expect(moveReason(proposal('refused', { words: "Zigzag doesn't fit at Note 11 of Melody. The 0.25 s hop needs more than 40° of tilt at Width 10 cm. Nothing moved." }))).toBe('Steeper than its Tilt Limit at Note 11');
		expect(moveReason(proposal('refused', { words: "Zigzag doesn't fit at Note 6 of Melody. The 0.5 s hop lands 3.2 cm off its column at Width 10 cm. Nothing moved." }))).toBe('Lands beside its platform at Note 6: try another Width');
		expect(moveReason(proposal('refused', { words: 'Something new.' }))).toBeNull();
		expect(moveReason(proposal('refused', { words: "Zigzag doesn't fit at Note 11 of Melody. Melody strikes Platform 11 three times. Nothing moved." }))).toBe('Melody strikes Platform 11 three times');
		expect(moveReason(proposal('refused', { words: "Zigzag doesn't fit here. The marble lands 3.2 cm off. Nothing moved." }))).toBeNull();
	});

	it('names the platform and the marble where the builder says "this platform", as the other chip does', () => {
		const marble = base.marbles[0]?.name ?? '';
		const words = `Zigzag doesn't fit at Note 2 of ${marble}. The marble strikes this platform twice. Nothing moved.`;
		expect(moveReason(proposal('refused', { words }))).toBe(`${marble} strikes ${base.track.pieces[1]?.name ?? ''} twice`);
	});
});

describe('askOf', () => {
	it('removes every piece on several notes, a rail that follows one of them too', () => {
		const built = track(EVEN, 3);
		const rail = { ...createLinkedPiece('rail', 'm', 'h2', 0.5, { id: 'r1' }), place: { kind: 'follows', marbleId: 'm', hitId: 'h2', at: 0.5 } } as TProject['track']['pieces'][number];
		const project = { ...built, track: { ...built.track, pieces: [...built.track.pieces, rail] } };
		const ask = askOf(project, targetOf(project, [hit('h1'), hit('h2'), hit('h3')]), 'remove');
		expect(ask.settings?.pieceIds).toEqual(['p1', 'p2', 'p3', 'r1']);
	});
});

describe('rowWords', () => {
	const base = track(EVEN, 2);
	const target = targetOf(base, [hit('h3')]);
	const refused = (words: string): TProposal => ({ status: 'refused', notes: [], reasons: [], words, base, ask: { marbleId: 'm', hitIds: ['h3'], kind: 'zigzag' } }) as unknown as TProposal;

	it('says why at a row\'s end in its first sentence, and every sentence for its tooltip, so none is cut off', () => {
		const words = "Zigzag doesn't fit at Note 3 of Melody. Note 9 of Melody lies outside the frame. The rail lets go 0.70 s early. Nothing moved.";
		expect(rowWords(target, refused(words))).toBe('Note 9 of Melody lies outside the frame');
		expect(rowWords(target, refused(words), true)).toBe('Note 9 of Melody lies outside the frame. The rail ends too early. Nothing moved.');
	});
});

describe('plainWords', () => {
	it("says the builder's reasons without its seconds, degrees or centimeters, and keeps the rest", () => {
		expect(plainWords('The rail lets go 0.70 s early for Note 12.')).toBe('The rail ends too early for Note 12.');
		expect(plainWords('Zigzag doesn\'t fit here. The 0.21 s hop needs more than 40° of tilt at Width 14 cm.')).toBe("Zigzag doesn't fit here. Steeper than its Tilt Limit.");
		expect(plainWords('No rail holds the marble for 2.00 s here: it falls short.')).toBe('No rail fits this rest.');
		expect(plainWords('Note 12 of Melody lies outside the frame')).toBe('Note 12 of Melody lies outside the frame');
	});
});

describe('targetContextKeys', () => {
	it('keeps the last three built notes before the target, the release while it is among them, and the next two built after it', () => {
		const project = track([1, 1.5, 2, 2.5, 3, 3.5], 5);
		expect(targetContextKeys(project, targetOf(project, [hit('h6')]))).toEqual([hit('h3'), hit('h4'), hit('h5')]);
		expect(targetContextKeys(project, targetOf(project, [hit('h2')]))).toEqual([hit('h1'), project.marbles[0]?.id, hit('h3'), hit('h4')]);
		expect(targetContextKeys(project, targetOf(project, [hit('h4')]))).toEqual([hit('h1'), hit('h2'), hit('h3'), hit('h5')]);
		expect(targetContextKeys(track(EVEN, 0), targetOf(track(EVEN, 0), [hit('h1')]))).toEqual([track(EVEN, 0).marbles[0]?.id]);
	});
});

describe('withNoteNames', () => {
	it('names the note the builder gave as a time, the asked one first', () => {
		const project = track([1, 9.2, 9.4], 0);
		const ask = { marbleId: 'm', hitIds: ['h3'], kind: 'longRail' };
		expect(withNoteNames({ base: project, ask }, 'The rail lets go 0.70 s early for the note at 0:09.')).toBe('The rail lets go 0.70 s early for Note 3.');
		expect(withNoteNames({ base: project, ask: { ...ask, hitIds: [] } }, 'Falls after the note at 0:09.')).toBe('Falls after Note 2.');
		expect(withNoteNames({ base: project, ask }, 'Nothing at the note at 0:30.')).toBe('Nothing at the note at 0:30.');
	});
});
