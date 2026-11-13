import { isPatternGroup, parseGroupKey, parseHitKey, parseRangeKey, tieOf, toHitKey, toRangeKey, type TGroup, type TPatternGroup, type TPiece, type TProject } from '@/modules/project';
import { BUILD_STEP, findLongGaps, hitOwners, patternOfPiece, restOffers, type TLongGap, type TProposal, type TProposeAsk } from '@/modules/building';
import { getPieceDefinition, type TSimulationResult } from '@/modules/simulation';
import { groupSelection, patternPhrase } from './PatternsCx';

// What the floating bar is about and what it offers, as pure functions of the track and the selection.

interface TNoteStop {
	kind: 'note';
	marbleId: string;
	hitId: string;
	/** Its number on the marble */
	number: number;
	time: number;
}

interface TRestStop {
	kind: 'rest';
	marbleId: string;
	gap: Pick<TLongGap, 'fromHitId' | 'toHitId' | 'from' | 'to' | 'duration' | 'bridgedBy'>;
}

/** Where ◀ ▶ stop: a marble's notes, and its long rests between them */
export type TBarStop = TNoteStop | TRestStop;

/** Past the built notes only building up to them can come next, as a marble has to get there first */
export type TBarStage = 'open' | 'built' | 'pastBuilt';

export type TBarTarget =
	| (TNoteStop & { total: number; stage: TBarStage; piece: TPiece | null; group: TPatternGroup | null; isLastBuilt: boolean })
	| (TRestStop & { total: number; stage: TBarStage; piece: TPiece | null })
	| { kind: 'notes'; marbleId: string; hitIds: string[]; first: number; last: number; total: number; time: number; pieces: TPiece[]; group: TPatternGroup | null };

export function stopsOf(project: TProject, marbleId: string): TBarStop[] {
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null) return [];
	const gaps = new Map(findLongGaps(project, marbleId).map((gap) => [gap.toHitId, gap]));
	return marble.hits.flatMap((hit, index): TBarStop[] => {
		const gap = gaps.get(hit.id);
		const note: TBarStop = { kind: 'note', marbleId, hitId: hit.id, number: index + 1, time: hit.time };
		return gap != null ? [{ kind: 'rest', marbleId, gap }, note] : [note];
	});
}

/** The first note of the marble with no piece, or the rest before it when nothing fills that */
export function frontierStop(project: TProject, marbleId: string): TBarStop | null {
	return openStopAfter(project, marbleId, null);
}

/** The first note with no piece after this one, or the empty rest just before it; from the marble's start for null */
function openStopAfter(project: TProject, marbleId: string, hitId: string | null): TBarStop | null {
	const owners = hitOwners(project, marbleId);
	const stops = stopsOf(project, marbleId);
	const from = hitId != null ? stops.findIndex((stop) => stop.kind === 'note' && stop.hitId === hitId) : -1;
	const index = stops.findIndex((stop, at) => at > from && stop.kind === 'note' && !owners.has(stop.hitId));
	if (index < 0) return null;
	const before = stops[index - 1];
	return (index - 1 > from && before?.kind === 'rest' && before.gap.bridgedBy == null ? before : stops[index]) ?? null;
}

/**
 * Where the bar goes once a proposal landed. Building on, it's the next open note after the last note it placed,
 * past every note of a Zigzag or of whatever else Build Entire Track's step covered, or the empty rest before that
 * note. A change of what's built goes to the stop after the notes asked. A rest's rail leaves the note after it open,
 * and the bar goes to that note. Null when there's nothing after it
 */
export function stopAfterAccept(project: TProject, target: TBarTarget, proposal: Pick<TProposal, 'ask' | 'base' | 'pieces'>): TBarStop | null {
	const { marbleId } = target;
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null) return null;
	if (isOverBuilt(target)) {
		const last = proposal.ask.hitIds.at(-1);
		return last != null ? stopAfterNote(project, marbleId, last) : null;
	}
	// What it placed: the notes its pieces play that had none before
	const before = hitOwners(proposal.base, marbleId);
	const placed = new Set(proposal.pieces.flatMap((piece) => {
		const tie = tieOf(piece);
		return tie?.kind === 'plays' && tie.marbleId === marbleId && !before.has(tie.hitId) ? [tie.hitId] : [];
	}));
	const last = marble.hits.filter((hit) => placed.has(hit.id)).at(-1)?.id;
	if (last == null && target.kind === 'rest') return stopBeside(project, target, 1);
	const after = last ?? proposal.ask.hitIds.at(-1);
	return after != null ? (openStopAfter(project, marbleId, after) ?? stopAfterNote(project, marbleId, after)) : null;
}

export function barTargetOf(project: TProject, selection: readonly string[]): TBarTarget | null {
	const [first] = selection;
	if (first == null) return null;
	const range = selection.length === 1 ? parseRangeKey(first) : null;
	if (range != null) return restTarget(project, range.marbleId, range.from, range.to);
	const groupId = parseGroupKey(first);
	if (groupId != null) return groupTarget(project, groupId);
	const hits = selection.map(parseHitKey);
	if (hits.every((hit) => hit != null)) return hitsTarget(project, hits.flatMap((hit) => hit ?? []));
	const pieces = selection.map((id) => project.track.pieces.find((piece) => piece.id === id));
	if (pieces.some((piece) => tieOf(piece) == null)) return null;
	return piecesTarget(project, pieces.flatMap((piece) => piece ?? []));
}

function hitsTarget(project: TProject, hits: { marbleId: string; hitId: string }[]): TBarTarget | null {
	const marbleId = hits[0]?.marbleId;
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null || marbleId == null || hits.some((hit) => hit.marbleId !== marbleId)) return null;
	const indexes = hits.map((hit) => marble.hits.findIndex((item) => item.id === hit.hitId)).sort((a, b) => a - b);
	const [first] = indexes;
	const last = indexes.at(-1);
	if (first == null || last == null || first < 0) return null;
	if (hits.length === 1) return noteTarget(project, marbleId, first);
	const owners = hitOwners(project, marbleId);
	const hitIds = indexes.flatMap((index) => marble.hits[index]?.id ?? []);
	return { kind: 'notes', marbleId, hitIds, first: first + 1, last: last + 1, total: marble.hits.length, time: marble.hits[first]?.time ?? 0, pieces: hitIds.flatMap((id) => owners.get(id) ?? []), group: null };
}

function piecesTarget(project: TProject, pieces: TPiece[]): TBarTarget | null {
	const [only] = pieces;
	const tie = tieOf(only);
	if (only == null || tie == null) return null;
	if (pieces.length === 1 && tie.kind !== 'plays') {
		const gap = findLongGaps(project, tie.marbleId).find((item) => item.bridgedBy === only.id);
		return gap != null ? restTarget(project, tie.marbleId, gap.from, gap.to) : null;
	}
	return hitsTarget(project, pieces.flatMap((piece) => tieOf(piece) ?? []));
}

/** A Group over notes reads as those notes, one over a rest as that rest */
function groupTarget(project: TProject, groupId: string): TBarTarget | null {
	const group = project.track.groups.find((item) => item.id === groupId);
	const pieces = project.track.pieces.filter((piece) => group?.pieceIds.includes(piece.id) === true);
	const target = piecesTarget(project, pieces.filter((piece) => tieOf(piece)?.kind === 'plays').length > 0 ? pieces.filter((piece) => tieOf(piece)?.kind === 'plays') : pieces.slice(0, 1));
	if (target == null || group == null || !isPatternGroup(group)) return target;
	return target.kind === 'rest' ? target : { ...target, group };
}

function noteTarget(project: TProject, marbleId: string, index: number): TBarTarget | null {
	const marble = project.marbles.find((item) => item.id === marbleId);
	const hit = marble?.hits[index];
	if (marble == null || hit == null) return null;
	const owners = hitOwners(project, marbleId);
	const piece = owners.get(hit.id) ?? null;
	const firstOpen = marble.hits.findIndex((item) => !owners.has(item.id));
	const stage: TBarStage = piece != null ? 'built' : index === firstOpen ? 'open' : 'pastBuilt';
	const next = marble.hits[index + 1];
	return {
		kind: 'note',
		marbleId,
		hitId: hit.id,
		number: index + 1,
		time: hit.time,
		total: marble.hits.length,
		stage,
		piece,
		group: piece != null ? patternOfPiece(project, piece.id) : null,
		isLastBuilt: piece != null && (next == null || !owners.has(next.id))
	};
}

/** A rest is the long gap it lies in, or else the silence a drag chose */
function restTarget(project: TProject, marbleId: string, from: number, to: number): TBarTarget | null {
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null) return null;
	const gap = findLongGaps(project, marbleId).find((item) => item.from <= from + 1e-3 && item.to >= to - 1e-3);
	const next = marble.hits.find((hit) => hit.time >= to - 1e-3);
	const before = [...marble.hits].reverse().find((hit) => hit.time <= from + 1e-3);
	const found = gap ?? (next != null && before != null ? { fromHitId: before.id, toHitId: next.id, from: before.time, to: next.time, duration: next.time - before.time, bridgedBy: null } : null);
	if (found == null) return null;
	const owners = hitOwners(project, marbleId);
	const piece = project.track.pieces.find((item) => item.id === found.bridgedBy) ?? null;
	const stage: TBarStage = piece != null ? 'built' : owners.has(found.fromHitId) ? 'open' : 'pastBuilt';
	return { kind: 'rest', marbleId, gap: found, total: marble.hits.length, stage, piece };
}

/**
 * The selection that puts the bar on a stop: a built note's platform, so it's there to adjust, a filled rest's piece or
 * its Pattern, so it's selected on the wall, in Layers and in the inspector alike, or the note or empty rest itself
 */
export function selectionOfStop(project: TProject, stop: TBarStop): string[] {
	if (stop.kind === 'rest') {
		const held = stop.gap.bridgedBy;
		if (held == null || !project.track.pieces.some((piece) => piece.id === held)) return [toRangeKey(stop.marbleId, stop.gap.from, stop.gap.to)];
		const pattern = patternOfPiece(project, held);
		return pattern != null ? groupSelection(pattern) : [held];
	}
	const piece = hitOwners(project, stop.marbleId).get(stop.hitId);
	return [piece != null && patternOfPiece(project, piece.id) == null ? piece.id : toHitKey(stop.marbleId, stop.hitId)];
}

/**
 * The piece that sends the marble to a note or a rest: the last of the marble's own pieces it touched before getting
 * there, in this run. A Problem that shows here is changed there. Null on several notes, or when no stop holds that piece
 */
export function senderOf(project: TProject, result: TSimulationResult | null, target: TBarTarget): { piece: TPiece; stop: TBarStop } | null {
	if (result == null || target.kind === 'notes') return null;
	const { marbleId } = target;
	const own = target.piece?.id;
	const time = target.kind === 'rest' ? target.gap.from + 1e-3 : (result.hits.find((hit) => hit.marbleId === marbleId && hit.hitId === target.hitId)?.targetTime ?? target.time) - 1e-3;
	const pieces = new Map(project.track.pieces.filter((piece) => piece.id !== own && tieOf(piece)?.marbleId === marbleId).map((piece) => [piece.id, piece]));
	const contact = result.contacts.filter((item) => item.marbleId === marbleId && item.kind === 'piece' && item.time <= time && pieces.has(item.otherId)).at(-1);
	const piece = contact != null ? pieces.get(contact.otherId) : undefined;
	const tie = tieOf(piece);
	if (piece == null || tie == null) return null;
	const stop = stopsOf(project, marbleId).find((item) => (tie.kind === 'plays' ? item.kind === 'note' && item.hitId === tie.hitId : item.kind === 'rest' && item.gap.bridgedBy === piece.id));
	return stop != null ? { piece, stop } : null;
}

/**
 * What's wrong here said from its cause, when the piece before sends the marble past this one: "Platform 1 sends Marble 1
 * past Platform 2". Otherwise the status's own words
 */
export function causeWords(project: TProject, target: TBarTarget, sender: { piece: TPiece } | null, status: { label: string; detail?: string }): string | null {
	const piece = target.kind === 'notes' ? null : target.piece;
	// Only a marble that doesn't touch the piece at all was sent past it; one that lands off time has its own words
	const isPast = status.label === 'Missed' && /without touching|never reaches/.test(status.detail ?? '');
	if (sender == null || piece == null || !isPast) return status.detail ?? null;
	const marble = project.marbles.find((item) => item.id === target.marbleId)?.name ?? 'the marble';
	return `${sender.piece.name ?? 'The piece before'} sends ${marble} past ${piece.name ?? 'it'}`;
}

/** The stop next to where the bar is, the arrows' whole job */
export function stopBeside(project: TProject, target: TBarTarget, direction: 1 | -1): TBarStop | null {
	const stops = stopsOf(project, target.marbleId);
	const noteNumber = target.kind === 'notes' ? (direction > 0 ? target.last : target.first) : target.kind === 'note' ? target.number : null;
	const index = noteNumber != null ? stops.findIndex((stop) => stop.kind === 'note' && stop.number === noteNumber) : stops.findIndex((stop) => stop.kind === 'rest' && target.kind === 'rest' && stop.gap.toHitId === target.gap.toHitId);
	return stops[index + direction] ?? null;
}

/** Whether the arrow that way goes anywhere */
export function hasStopBeside(project: TProject, target: TBarTarget, direction: 1 | -1): boolean {
	return stopBeside(project, target, direction) != null;
}

/** The stop after this note, where Enter goes once it and the notes before it have landed */
export function stopAfterNote(project: TProject, marbleId: string, hitId: string): TBarStop | null {
	const stops = stopsOf(project, marbleId);
	return stops[stops.findIndex((stop) => stop.kind === 'note' && stop.hitId === hitId) + 1] ?? null;
}

/** The notes a target is about, to bring them into view */
export function targetHitKeys(target: TBarTarget): string[] {
	if (target.kind === 'rest') return [toHitKey(target.marbleId, target.gap.fromHitId)];
	return target.kind === 'note' ? [toHitKey(target.marbleId, target.hitId)] : target.hitIds.map((hitId) => toHitKey(target.marbleId, hitId));
}

/**
 * What a target is about on the wall, to keep whole above the bar: its notes' dots, a rest's notes, and the pieces on
 * them, a selected Pattern's all. The Pattern a single note belongs to comes along when it fits (`targetPatternIds`)
 */
export function targetRevealIds(target: TBarTarget): string[] {
	// A rest's next note only once something fills it: before that its dot is the marble's free fall, far down the wall
	const dots = target.kind === 'rest' ? [target.gap.fromHitId, ...(target.stage === 'built' ? [target.gap.toHitId] : [])].map((hitId) => toHitKey(target.marbleId, hitId)) : targetHitKeys(target);
	const pieces = target.kind === 'notes' ? target.pieces.map((piece) => piece.id) : target.piece != null ? [target.piece.id] : [];
	const pattern = target.kind === 'notes' ? (target.group?.pieceIds ?? []) : [];
	return [...new Set([...dots, ...pieces, ...pattern])];
}

/** The rest of the Pattern a single note belongs to, which comes into view with it when both fit at the zoom */
export function targetPatternIds(target: TBarTarget): string[] {
	return target.kind === 'note' ? (target.group?.pieceIds ?? []) : [];
}

/** How many built notes before a target stay in view with it while building, as far as a readable zoom allows */
const CONTEXT_NOTES = 3;

/** How many built notes after a target come into view with it, so the next pieces are never under the bar */
const AHEAD_NOTES = 2;

/**
 * The built notes just before a target and just after it, by their hit keys: where the track comes from and where it
 * goes next, and the marble's release while it is among the last few, so the first notes show where the marble starts.
 * The view keeps the nearest of them, each with the marble's path to it
 */
export function targetContextKeys(project: TProject, target: TBarTarget): string[] {
	const marble = project.marbles.find((item) => item.id === target.marbleId);
	if (marble == null) return [];
	const firstId = target.kind === 'rest' ? target.gap.fromHitId : target.kind === 'note' ? target.hitId : target.hitIds[0];
	const lastId = target.kind === 'rest' ? target.gap.toHitId : target.kind === 'note' ? target.hitId : (target.hitIds.at(-1) ?? firstId);
	const at = marble.hits.findIndex((hit) => hit.id === firstId);
	const end = marble.hits.findIndex((hit) => hit.id === lastId);
	const built = new Set(project.track.pieces.map((piece) => (piece.place?.kind === 'plays' ? piece.place.hitId : null)));
	const before = marble.hits.slice(Math.max(0, at - CONTEXT_NOTES), Math.max(0, at));
	const after = end < 0 ? [] : marble.hits.slice(end + 1, end + 1 + AHEAD_NOTES);
	const release = at >= 0 && at < CONTEXT_NOTES ? [marble.id] : [];
	return [...before.filter((hit) => built.has(hit.id)).map((hit) => toHitKey(marble.id, hit.id)), ...release, ...after.filter((hit) => built.has(hit.id)).map((hit) => toHitKey(marble.id, hit.id))];
}

/** A Pattern being dragged, in a few words by the pointer: "Plays", "Breaks 3 notes", or "Checking…" until `propose` answers */
export function moveVerdict(proposal: TProposal | null): { words: string; tone: 'asking' | 'good' | 'bad' } {
	if (proposal == null) return { words: 'Checking…', tone: 'asking' };
	if (proposal.status === 'fits') return { words: 'Plays', tone: 'good' };
	// The notes it leaves off time, and those a refusal's reasons name
	const broken = new Set([...proposal.notes.filter((note) => note.state !== 'onTime').map((note) => note.hitId), ...proposal.reasons.flatMap((reason) => ('hitId' in reason ? [reason.hitId] : []))]).size;
	return { words: broken > 0 ? `Breaks ${broken} ${broken === 1 ? 'note' : 'notes'}` : "Doesn't fit", tone: 'bad' };
}

/**
 * Why a dragged Pattern doesn't play, as one short line under its verdict by the pointer, like Logic's help tags: what
 * goes wrong first, in the person's words, never the builder's numbers. Null when it plays or no short reason is known
 */
export function moveReason(proposal: TProposal | null): string | null {
	if (proposal == null || proposal.status === 'fits' || proposal.status === 'buildUpTo') return null;
	const [reason] = proposal.reasons;
	if (reason != null) return reasonLine(proposal.base, reason);
	const off = proposal.notes.filter((note) => note.state !== 'onTime').map((note) => note.number);
	if (off.length > 0) return `${lostNotes(off)} ${off.length === 1 ? "doesn't" : "don't"} play`;
	const words = withNoteNames(proposal, proposal.words ?? '');
	const found = PLAIN_REASONS.find(([pattern]) => pattern.test(words));
	if (found != null) {
		const plain = (words.match(found[0])?.[0] ?? '').replace(found[0], found[1]);
		// Where it goes wrong, when the refusal names a note and the reason doesn't, before what to do about it:
		// "Steeper than its Tilt Limit at Note 11", "Lands beside its platform at Note 6: try another Width"
		const [, at] = /doesn't fit at (Note \d+)/.exec(words) ?? [];
		return at != null && !plain.includes('Note') ? plain.replace(/^[^:]+/, (what) => `${what} at ${at}`) : plain;
	}
	// Else the sentence after "Zigzag doesn't fit at Note 11 of Melody.", when it is short and has no measures in it
	const [, said] = /doesn't fit [^.]*\. (.+?)\.(?:\s|$)/.exec(words) ?? [];
	const why = said != null ? namedPlatform(proposal.base, words, said) : null;
	return why != null && why.length <= MOVE_REASON_LENGTH && !MEASURE.test(why) ? why : null;
}

/** "The marble strikes this platform twice" at Note 11 of Melody, as the other chip says it: "Melody strikes Platform 11 twice" */
function namedPlatform(project: TProject, words: string, why: string): string {
	const [, number, name] = /at Note (\d+) of ([^.]+)\./.exec(words) ?? [];
	const marble = project.marbles.find((item) => item.name === name);
	const hit = marble?.hits[Number(number) - 1];
	if (marble == null || hit == null) return why;
	const piece = project.track.pieces.find((item) => { const tie = tieOf(item); return tie?.kind === 'plays' && tie.marbleId === marble.id && tie.hitId === hit.id; });
	return why.replace(/^The marble\b/, marble.name).replace('this platform', piece?.name ?? `the platform of Note ${number}`);
}

/** The longest reason line under a drag's verdict, in characters */
const MOVE_REASON_LENGTH = 48;

/** A number with a unit, which a plain reason never shows */
const MEASURE = /\d+(\.\d+)? ?(s|cm|m|°)(\s|$)/;

/**
 * The builder's reasons in the person's words, at a row's end, in the status popover and under a drag's verdict: what
 * goes wrong, never its seconds, degrees or centimeters, as `words.md` keeps engine language out of sight
 */
const PLAIN_REASONS: readonly (readonly [RegExp, string])[] = [
	[/The rail lets go [\d.]+ s (early|late) for (Note \d+)/, 'The rail ends too $1 for $2'],
	[/The rail lets go [\d.]+ s (early|late)/, 'The rail ends too $1'],
	[/The [\d.]+ s hop needs more than \d+° of tilt( at Width [\d.]+ cm)?/, 'Steeper than its Tilt Limit'],
	[/The [\d.]+ s hop lands [\d.]+ cm off its column( at Width [\d.]+ cm)?/, 'Lands beside its platform: try another Width'],
	[/The marble strikes another platform on the way( at Width [\d.]+ cm)?/, 'Strikes another platform on the way'],
	[/The marble falls [\d.]+ m after (Note \d+)/, 'A long fall follows $1'],
	[/No (rail|Switchback) holds the marble for [\d.]+ s here(: [^.]*)?/, 'No $1 fits this rest'],
	[/The rail touches a piece beside it( at [\d:]+)?/, 'The rail touches a piece beside it'],
	[/It's out of order: [^.]*/, 'Notes before it have no pieces yet']
];

/** Builder's words made plain, sentence by sentence, keeping what it says around them */
export function plainWords(words: string): string {
	return PLAIN_REASONS.reduce((text, [pattern, plain]) => text.replace(pattern, plain), words);
}

function reasonLine(project: TProject, reason: TProposal['reasons'][number]): string {
	const piece = (id: string): string => project.track.pieces.find((item) => item.id === id)?.name ?? 'a piece';
	const marble = (id: string): string => project.marbles.find((item) => item.id === id)?.name ?? 'a marble';
	const note = (marbleId: string, hitId: string): string => `Note ${(project.marbles.find((item) => item.id === marbleId)?.hits.findIndex((hit) => hit.id === hitId) ?? -1) + 1}`;
	switch (reason.kind) {
		case 'late':
			return `${note(reason.marbleId, reason.hitId)} off time`;
		case 'blocked':
			return `${piece(reason.pieceId)} is left out`;
		case 'crossing':
			return `${marble(reason.marbleId)} hits ${project.marbles.some((item) => item.id === reason.otherId) ? marble(reason.otherId) : piece(reason.otherId)}`;
		case 'outsideBand':
			return `${note(reason.marbleId, reason.hitId)} leaves the frame`;
		case 'struckTwice':
			return `Strikes ${piece(reason.pieceId)} twice`;
		case 'rolls':
			return `Rolls on ${piece(reason.pieceId)}`;
		case 'passesThrough':
			return `Passes through ${piece(reason.pieceId)}`;
		case 'touching':
			return `${piece(reason.a)} touches ${piece(reason.b)}`;
		case 'nextOutOfBand':
			return 'The marble lands outside the frame';
		case 'noRoom':
			return `No room for a platform at ${note(reason.marbleId, reason.hitId)}`;
		case 'offPace':
			return `${note(reason.marbleId, reason.hitId)} is out of step with the other marbles`;
	}
}

/** What identifies a target across runs of the same track */
export function targetKey(target: TBarTarget): string {
	return target.kind === 'rest' ? `rest:${target.marbleId}:${target.gap.toHitId}` : target.kind === 'note' ? `note:${target.marbleId}:${target.hitId}` : `notes:${target.marbleId}:${target.hitIds.join(',')}`;
}

/** A rest by its length, the same in the bar, the inspector and the timeline: "Rest · 2.0 s" */
export function restWords(seconds: number): string {
	return `Rest · ${seconds.toFixed(1)} s`;
}

/** What Where says, short enough for its fixed width: "12 / 149", "8 notes", "Rest · 1.0 s" */
export function whereWords(target: TBarTarget): string {
	if (target.kind === 'rest') return restWords(target.gap.duration);
	return target.kind === 'note' ? `${target.number} / ${target.total}` : `${target.hitIds.length} notes`;
}

/** Where in words, for its tooltip and a screen reader: "Note 12 of 149", "Notes 12 to 19", "Rest of 1.0 s" */
export function whereTitle(target: TBarTarget): string {
	if (target.kind === 'rest') return `Rest of ${target.gap.duration.toFixed(1)} s`;
	return target.kind === 'note' ? `Note ${target.number} of ${target.total}` : `Notes ${target.first} to ${target.last}`;
}

// MARK: - Choices

/** What the bar can land, a kind of `propose`, or what's a command with no hint */
export type TBarChoice = string;

export const BUILD_ENTIRE = 'buildEntire';
export const BUILD_UP_TO = 'buildUpTo';
export const REBUILD = 'rebuild';

/** Notes a stretch offer on a note goes over: as `patternPhrase` finds them */
function stretchOf(project: TProject, target: TBarTarget): string[] {
	if (target.kind === 'notes') return target.hitIds;
	if (target.kind === 'rest') return [target.gap.toHitId];
	return patternPhrase(project, target.marbleId, target.hitId).flatMap((key) => parseHitKey(key)?.hitId ?? []);
}

/** What the dropdown offers at an empty rest, in the order Build fills one (`restOffers`), the plain piece last */
const REST_ORDER: readonly TBarChoice[] = restOffers();

/**
 * What a press does when nothing was chosen: Build Entire Track's step on an open note or rest (`BUILD_STEP`), what
 * comes first past the built notes, nothing on what's built
 */
export function defaultChoice(target: TBarTarget): TBarChoice | null {
	if (target.kind === 'notes') return null;
	if (target.stage === 'built') return null;
	if (target.stage === 'pastBuilt') return BUILD_UP_TO;
	return BUILD_STEP;
}

const KIND_NAMES: Record<string, string> = { platform: 'Platform', zigzag: 'Zigzag', staircase: 'Staircase', longRail: 'Curved Rail', switchback: 'Switchback', rail: 'Rail', chain: 'Chain' };

/** What `propose` is asked for a kind on this target */
export function askOf(project: TProject, target: TBarTarget, kind: string): TProposeAsk {
	const { marbleId } = target;
	if (kind === 'zigzag' || kind === 'staircase') return { marbleId, hitIds: stretchOf(project, target), kind };
	if (target.kind === 'rest') {
		const settings = (kind === 'remove' || kind === 'fix') && target.piece != null ? { settings: { pieceIds: [target.piece.id] } } : {};
		return { marbleId, hitIds: [target.gap.toHitId], kind, ...settings };
	}
	// Several notes' Remove takes every piece on them, the rails and Bowls that follow them too, so Select All and Remove leaves none
	if (kind === 'remove' && target.kind === 'notes') {
		const pieceIds = project.track.pieces.filter((piece) => { const tie = tieOf(piece); return tie?.marbleId === marbleId && target.hitIds.includes(tie.hitId); }).map((piece) => piece.id);
		return { marbleId, hitIds: target.hitIds, kind, settings: { pieceIds } };
	}
	return { marbleId, hitIds: target.kind === 'notes' ? target.hitIds : [target.hitId], kind };
}

export interface TBarRow {
	id: TBarChoice;
	label: string;
	/** A choice is asked of `propose`, shows a hint and waits for accept; a command runs at once */
	isChoice: boolean;
	/** Fixed words at the row's end, when it's a command */
	note?: string;
	/** Starts a new block of rows */
	isSplit?: boolean;
}

/** The dropdown: only what fits the selection, with Build Entire Track last. None past what's built, where the bar offers only Build Up to Here */
export function barRows(project: TProject, target: TBarTarget, openNotes: number): TBarRow[] {
	const rows: TBarRow[] = [];
	const buildEntire: TBarRow = { id: BUILD_ENTIRE, label: 'Build Entire Track', isChoice: false, note: `${openNotes} ${openNotes === 1 ? 'note' : 'notes'} left`, isSplit: true };
	if (target.kind !== 'notes' && target.stage === 'pastBuilt') return rows;
	const isBuilt = target.kind === 'notes' ? target.pieces.length > 0 : target.stage === 'built';
	const prefix = isBuilt ? 'Change to ' : '';
	if (target.kind === 'rest') {
		const current = target.piece != null ? restPieceWord(project, target.piece) : null;
		const kinds = isBuilt ? REST_ORDER.filter((kind) => kind !== 'platform') : REST_ORDER;
		for (const kind of kinds) if (KIND_NAMES[kind] !== current) rows.push({ id: kind, label: `${prefix}${KIND_NAMES[kind]}`, isChoice: true });
	} else {
		if (target.kind === 'note' && !isBuilt) rows.push({ id: 'platform', label: 'Platform', isChoice: true });
		const stretch = stretchOf(project, target);
		const count = target.kind === 'note' && stretch.length > 1 ? ` · ${stretch.length} notes` : '';
		if (stretch.length > 1) for (const kind of ['zigzag', 'staircase']) rows.push({ id: kind, label: `${prefix}${KIND_NAMES[kind]}${count}`, isChoice: true });
	}
	if (isBuilt) {
		if (target.kind !== 'rest') {
			const keeps = target.kind === 'note' ? target.number : target.first;
			rows.push({ id: REBUILD, label: 'Rebuild From Here', isChoice: false, note: keeps > 1 ? `Keeps Notes 1 to ${keeps}` : 'Keeps Note 1', isSplit: true });
		}
		rows.push({ id: 'remove', label: 'Remove', isChoice: true, ...(target.kind === 'rest' ? { isSplit: true } : {}) });
	}
	if (openNotes > 0) rows.push(buildEntire);
	return rows;
}

/** What a rest's piece is called: a Curved Rail by its Pattern or its one curved stroke, a Switchback by its turns, else its type */
function restPieceWord(project: TProject, piece: TPiece): string {
	if (patternOfPiece(project, piece.id)?.pattern.kind === 'longRail' || CURVED_LAYOUTS.has(piece.layout ?? '')) return 'Curved Rail';
	return piece.layout === 'switchback' ? 'Switchback' : (getPieceDefinition(piece.type)?.label ?? 'Rail');
}

/** Rail layouts that are one curved stroke, which is what a Curved Rail is */
const CURVED_LAYOUTS: ReadonlySet<string> = new Set(['curve', 'c']);

/** The What button when nothing is chosen: what stands here */
export function standingWords(project: TProject, target: TBarTarget): string {
	// Where already counts the notes: What says what stands on them
	if (target.kind === 'notes') {
		// A plain Group, as Flatten leaves it, reads by its name, as in Layers
		const plain = plainGroupOf(project, target);
		if (plain != null) return plain.name;
		const labels = new Set(target.pieces.map((piece) => getPieceDefinition(piece.type)?.label ?? 'Piece'));
		const [only] = labels;
		return !target.pieces.length ? 'Notes' : labels.size === 1 && only != null ? `${only}s` : 'Pieces';
	}
	if (target.piece == null) return target.kind === 'rest' ? 'Rest' : 'Note';
	if (target.kind === 'rest') return restPieceWord(project, target.piece);
	return getPieceDefinition(target.piece.type)?.label ?? 'Piece';
}

/** The plain Group that holds every piece on these notes, such as a Pattern after Flatten, or null */
export function plainGroupOf(project: TProject, target: TBarTarget): TGroup | null {
	if (target.kind !== 'notes' || !target.pieces.length) return null;
	const group = project.track.groups.find((item) => !isPatternGroup(item) && item.pieceIds.includes(target.pieces[0]?.id ?? ''));
	return group != null && target.pieces.every((piece) => group.pieceIds.includes(piece.id)) ? group : null;
}

/** The accept button's words while Build Entire Track's step is worked out, and where it places nothing */
export const CHECKING_WORDS = 'Checking…';
const NOTHING_FITS_WORDS = 'Nothing Fits';

/**
 * The accept button's words for a choice. Build Entire Track's step is named only by what it chose: Checking… until
 * `proposal` says, Nothing Fits where it places nothing
 */
export function acceptWords(project: TProject, target: TBarTarget, choice: TBarChoice, isProblem: boolean, proposal?: TProposal | null): string {
	const anyway = isProblem ? ' Anyway' : '';
	if (choice === BUILD_UP_TO) return 'Build Up to Here';
	if (choice === 'remove') return `Remove${anyway}`;
	if (choice === 'flip') return `Flip${anyway}`;
	if (choice === 'fix') return `Fix${anyway}`;
	const step = choice === BUILD_STEP ? proposal?.step : undefined;
	if (choice === BUILD_STEP && step == null) return proposal == null ? CHECKING_WORDS : NOTHING_FITS_WORDS;
	const kind = step?.kind ?? choice;
	const name = KIND_NAMES[kind] ?? kind;
	const isBuilt = target.kind === 'notes' ? target.pieces.length > 0 : target.stage === 'built';
	const stretch = step != null ? step.notes : choice === 'zigzag' || choice === 'staircase' ? stretchOf(project, target).length : 0;
	return `${isBuilt ? 'Change to' : 'Add'} ${name}${stretch > 1 ? ` · ${stretch} notes` : ''}${anyway}`;
}

// MARK: - What a proposal does

/** One line on what a proposal does to the notes, in the bar's words; null when there's nothing to say */
export function effectWords(target: TBarTarget, proposal: TProposal): string | null {
	// A hint changed nothing, so it needn't say so
	if (proposal.status === 'refused' || proposal.status === 'buildUpTo') return proposal.words != null ? plainWords(withNoteNames(proposal, proposal.words.replace(/ Nothing changed\.$/, ''))) : null;
	const asked = new Set(proposal.notes.map((note) => note.number));
	const lost = (proposal.facts?.lostNumbers ?? []).filter((number) => !asked.has(number));
	if (lost.length > 0) return `${lostNotes(lost)} ${lost.length === 1 ? 'stops' : 'stop'} playing.${lost.length > 1 ? ' Their pieces stay.' : ''}`;
	if (proposal.status === 'problems') return proposal.words != null ? plainWords(withNoteNames(proposal, proposal.words)) : null;
	return proposal.ask.kind === 'remove' || proposal.ask.kind === 'flip' ? null : laterWords(proposal, isOverBuilt(target));
}

/** It places what's asked but breaks something: never a plain accept */
export function isBadProposal(proposal: TProposal): boolean {
	const asked = new Set(proposal.notes.map((note) => note.number));
	return proposal.status === 'problems' || (proposal.facts?.lostNumbers ?? []).some((number) => !asked.has(number));
}

/** Whether something stands here to remove or fix */
export function isOverBuilt(target: TBarTarget): boolean {
	return target.kind === 'notes' ? target.pieces.length > 0 : target.stage === 'built';
}

function lostNotes(numbers: number[]): string {
	const sorted = [...numbers].sort((a, b) => a - b);
	const [first] = sorted;
	const last = sorted.at(-1);
	return sorted.length === 1 ? `Note ${first}` : `Notes ${first} to ${last}`;
}

/** What it moves after it, which only a change on what's built can */
function laterWords(proposal: TProposal, isOverBuiltNotes: boolean): string | null {
	if (!isOverBuiltNotes) return null;
	const moved = proposal.changes.filter((change) => change.how !== 'removed').length;
	return moved > 0 ? `${moved} later ${moved === 1 ? 'piece changes' : 'pieces change'} to keep notes on time.` : 'Later pieces stay.';
}

/** A row's short answer, at its end */
export function rowWords(target: TBarTarget, proposal: TProposal, isWhole = false): string {
	const words = effectWords(target, proposal) ?? (proposal.status === 'fits' ? '' : plainWords(withNoteNames(proposal, proposal.words ?? '')));
	// The row already names it, so it says why, in its first sentence: the rest is in the row's tooltip, so none is cut off
	const why = proposal.status === 'refused' ? words.replace(/^[^.]* doesn't fit [^.]*\. /, '') : words;
	return isWhole ? why : oneLine(firstSentence(why));
}

/** The first sentence of words, with its period; a dot inside a number such as "0.70 s" doesn't end one */
function firstSentence(words: string): string {
	return /^.*?\.(?=\s|$)/.exec(words.trim())?.[0] ?? words;
}

/**
 * A reason names its note the way the bar and the timeline do, "Note 12", where the builder gave its time in whole
 * seconds ("the note at 0:09"): the asked note at that time first, else the marble's first note there
 */
export function withNoteNames(proposal: Partial<Pick<TProposal, 'base' | 'ask'>>, words: string): string {
	const { base, ask } = proposal;
	const marble = base?.marbles.find((item) => item.id === ask?.marbleId);
	if (marble == null || ask == null) return words;
	return words.replace(/the note at (\d+):(\d{2})\b/g, (match, minutes: string, seconds: string) => {
		const at = Number(minutes) * 60 + Number(seconds);
		const isThere = (index: number): boolean => Math.max(0, Math.round(marble.hits[index]?.time ?? -1)) === at;
		const asked = ask.hitIds.map((id) => marble.hits.findIndex((hit) => hit.id === id)).find((index) => index >= 0 && isThere(index));
		const index = asked ?? marble.hits.findIndex((_, item) => isThere(item));
		return index >= 0 ? `Note ${index + 1}` : match;
	});
}

/** A reason shown as one line, at a row's end or in the bar's place, ends without a period, as `words.md` has labels and hints */
export function oneLine(words: string): string {
	const line = words.trim();
	// One sentence: no period that ends one before the last, though "0.70 s" has a dot
	return line.endsWith('.') && !/\.\s/.test(line.slice(0, -1)) ? line.slice(0, -1) : words;
}
