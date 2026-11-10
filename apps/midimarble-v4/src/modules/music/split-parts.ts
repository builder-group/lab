import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';
import { createId, formatClock, isOutsideSong, parsePartNoteKey, type THit, type TMarble, type TPartNote, type TProject, type TProjectCommand, type TSong, type TSongPart, toPartNoteKey } from '@/modules/project';
import { MIN_HIT_GAP } from './marble-proposal';

// Split into Parts: what the host's split helper finds in a recording (`parts.json`), the parts a song keeps from it with
// the notes they suggest, which marble plays each of those notes, how they are handed over, and what Remove Parts changes

const SSplitNote = z.object({ time: z.number(), duration: z.number(), pitch: z.number().optional(), velocity: z.number().optional() });
const SSplitPart = z.object({
	id: z.string(),
	name: z.string(),
	kind: z.enum(['melodic', 'drums']),
	// The part's M4A beside `parts.json`; none for a silent part
	audio: z.string().optional(),
	levelDb: z.number(),
	isSilent: z.boolean(),
	notes: z.array(SSplitNote)
});
const SSplitResult = z.object({ sourceSha256: z.string(), modelSha256: z.string(), duration: z.number(), seconds: z.number(), parts: z.array(SSplitPart) });

export type TSplitPart = z.infer<typeof SSplitPart>;
export type TSplitResult = z.infer<typeof SSplitResult>;

/** How far the helper is: the splitter's download, the song's segments, then each part's notes */
export type TSplitProgress = { phase: 'download'; received: number; total: number } | { phase: 'split'; done: number; total: number } | { phase: 'notes'; done: number; total: number };

const SSplitProgress = z.discriminatedUnion('phase', [
	z.object({ phase: z.literal('download'), received: z.number(), total: z.number() }),
	z.object({ phase: z.literal('split'), done: z.number(), total: z.number() }),
	z.object({ phase: z.literal('notes'), done: z.number(), total: z.number() })
]);

export function parseSplitResult(json: string): TResult<TSplitResult, Error> {
	try {
		const parsed = SSplitResult.safeParse(JSON.parse(json));
		return parsed.success ? Ok(parsed.data) : Err(new Error(`The parts don't read as this version of MidiMarble writes them: ${parsed.error.issues[0]?.message ?? ''}`));
	} catch (error) {
		return Err(error instanceof Error ? error : new Error(String(error)));
	}
}

export function parseSplitProgress(json: string): TSplitProgress | null {
	try {
		const parsed = SSplitProgress.safeParse(JSON.parse(json));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

// Splitting the song takes most of the time; finding each part's notes the rest
const SPLIT_SHARE = 0.85;

/** How much of the split is done, 0 to 1, after the download */
export function splitFraction(progress: TSplitProgress | null): number {
	if (progress == null || progress.phase === 'download') return 0;
	const share = progress.done / Math.max(1, progress.total);
	return progress.phase === 'split' ? SPLIT_SHARE * share : SPLIT_SHARE + (1 - SPLIT_SHARE) * share;
}

/** How full a running split's notice bar is, 0 to 1: the download first, then the split */
export function splitBarFraction(progress: TSplitProgress | null): number {
	if (progress?.phase === 'download') return progress.received / Math.max(1, progress.total);
	return splitFraction(progress);
}

// MARK: - The song's parts

/** Whether Split into Parts applies to a song: a recording with its file, not split yet */
export function canSplitSong(song: TSong): boolean {
	return song.kind === 'audio' && song.path != null && !hasParts(song);
}

export function hasParts(song: TSong): song is TSong & { parts: TSongPart[] } {
	return song.parts != null && song.parts.length > 0;
}

/**
 * What a finished split adds to its song, as one edit: the parts the recording has, their sound in `folder`, and the notes
 * each suggests, read-only on the part. They keep their pitch, so they show by pitch as a MIDI song's do, but they never
 * sound: the recording plays them.
 */
export function splitSongCommands(song: TSong, result: TSplitResult, folder: string): TProjectCommand[] {
	const kept = result.parts.filter((part): part is TSplitPart & { audio: string } => !part.isSilent && part.audio != null);
	const parts: TSongPart[] = kept.map((part) => ({ id: part.id, name: part.name, kind: part.kind, audio: `${folder}/${part.audio}`, notes: toPartNotes(part) }));
	return [{ type: 'updateSong', songId: song.id, patch: { parts } }];
}

function toPartNotes(part: TSplitPart): TPartNote[] {
	return part.notes
		.map((note) => ({
			time: roundTime(note.time),
			...(part.kind === 'melodic' && note.pitch != null ? { pitch: note.pitch } : {}),
			...(note.velocity != null ? { velocity: Math.min(1, Math.max(0, note.velocity)) } : {}),
			...(note.duration > 0 ? { duration: roundTime(note.duration) } : {})
		}))
		.sort((a, b) => a.time - b.time);
}

function roundTime(seconds: number): number {
	return Math.round(seconds * 10000) / 10000;
}

/** Where a part's note is on the timeline: its time in the recording from the song's start */
export function partNoteTime(song: Pick<TSong, 'start'>, note: Pick<TPartNote, 'time'>): number {
	return roundTime(song.start + note.time);
}

// How far apart a marble's note and a part's note may be and still be the same strike
const TAKEN_TOLERANCE = 0.02;

/** Whether a marble's note plays a part's note: tied to the song within 20 ms of it and of the same pitch, or of none for the drums */
function playsPartNote(hit: THit, song: Pick<TSong, 'id' | 'start'>, note: Pick<TPartNote, 'time' | 'pitch'>): boolean {
	return hit.songId === song.id && Math.abs(hit.time - partNoteTime(song, note)) <= TAKEN_TOLERANCE + 1e-9 && hit.pitch === note.pitch;
}

/** A marble that plays a part's note, with its note that does */
export interface TPartNotePlayer {
	marble: TMarble;
	hit: THit;
}

/**
 * Which marbles play each of a part's notes, in the part's order, in marble order: those with a note tied to the song
 * within 20 ms of it, of the same pitch, or without a pitch for the drums, whose notes have none: another part's notes
 * struck at the same time don't count. A part's note belongs to one marble at most, the first; more come only from old
 * data or a note edited by hand. Derived each time, so it follows every edit.
 */
export function partNotePlayers(project: Pick<TProject, 'marbles'>, song: Pick<TSong, 'id' | 'start'>, part: Pick<TSongPart, 'notes'>): TPartNotePlayer[][] {
	const order = new Map(project.marbles.map((marble, index) => [marble.id, index]));
	const tied = project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === song.id).map((hit) => ({ marble, hit }))).sort((a, b) => a.hit.time - b.hit.time);
	return part.notes.map((note) => {
		const time = partNoteTime(song, note);
		const players: TPartNotePlayer[] = [];
		for (let index = firstAtOrAfter(tied, time - TAKEN_TOLERANCE - 1e-9, (item) => item.hit.time); index < tied.length; index++) {
			const candidate = tied[index];
			if (candidate == null || candidate.hit.time > time + TAKEN_TOLERANCE + 1e-9) break;
			if (playsPartNote(candidate.hit, song, note) && !players.some((player) => player.marble.id === candidate.marble.id)) players.push(candidate);
		}
		return players.sort((a, b) => (order.get(a.marble.id) ?? 0) - (order.get(b.marble.id) ?? 0));
	});
}

/** The marble each of a part's notes belongs to, or null for a free note: the color of its tick */
export function partNotesTakenBy(project: Pick<TProject, 'marbles'>, song: Pick<TSong, 'id' | 'start'>, part: Pick<TSongPart, 'notes'>): (TMarble | null)[] {
	return partNotePlayers(project, song, part).map((players) => players[0]?.marble ?? null);
}

/** The index of the first item at or after `time` in items sorted by time */
function firstAtOrAfter<GItem>(sorted: readonly GItem[], time: number, timeOf: (item: GItem) => number): number {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		const item = sorted[middle];
		if (item != null && timeOf(item) < time) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** How many of a part's notes a marble plays */
export function takenCount(takenBy: readonly (TMarble | null)[]): number {
	return takenBy.reduce((sum, marble) => sum + (marble == null ? 0 : 1), 0);
}

/** A marble's note, by marble */
export interface TMarbleNote {
	marbleId: string;
	hitId: string;
}

/** What handing a part's notes over changes, and what it leaves */
export interface TPartHandOver {
	// New notes for the marble, of notes no marble played
	copies: THit[];
	// Other marbles' notes of the part's notes, which move to the marble
	moving: TMarbleNote[];
	// Notes that go: the part's notes on every other marble for None, else those beyond the one that moves
	dropping: TMarbleNote[];
	// Notes the marble plays already
	already: number;
	// Notes closer than `MIN_HIT_GAP` to the marble's notes or to an earlier one handed over, left where they were
	tooClose: number;
}

/**
 * What handing some of a part's notes to a marble does, as 1 to 9, Played By and Give Part a Marble do it. A part's note
 * belongs to one marble at most, as a MIDI note has one place, so it moves: the note that plays it on another marble moves
 * to this one, with its platform, and a free note gets a new note tied to the song. A marble plays one note at a time at
 * least `MIN_HIT_GAP` apart, as MIDI import gives an instrument its marble, so a note too close to its notes or to an
 * earlier one stays where it was; of notes struck together the highest comes first. A note before 0, or outside the
 * song's trim, where the song is cut, is left out. `marble` null is None: the notes are taken off their marbles and are free
 * again. The part keeps its notes either way.
 */
export function partNoteHandOver(
	project: Pick<TProject, 'marbles'>,
	song: Pick<TSong, 'id' | 'start' | 'trimStart' | 'trimEnd'>,
	part: Pick<TSongPart, 'notes'>,
	indexes: readonly number[],
	marble: Pick<TMarble, 'id' | 'hits'> | null
): TPartHandOver {
	const players = partNotePlayers(project, song, part);
	const plan: TPartHandOver = { copies: [], moving: [], dropping: [], already: 0, tooClose: 0 };
	const toNote = (player: TPartNotePlayer): TMarbleNote => ({ marbleId: player.marble.id, hitId: player.hit.id });
	const candidates = indexes
		.flatMap((index) => {
			const note = part.notes[index];
			return note != null ? [{ note, time: partNoteTime(song, note), players: players[index] ?? [] }] : [];
		})
		.filter((item) => item.time >= 0 && !isOutsideSong(song, item.time))
		.sort((a, b) => a.time - b.time || (b.note.pitch ?? -1) - (a.note.pitch ?? -1));
	if (marble == null) {
		plan.dropping = candidates.flatMap((item) => item.players.map(toNote));
		return plan;
	}
	const taken = [...marble.hits].sort((a, b) => a.time - b.time);
	for (const { note, time, players: playing } of candidates) {
		const others = playing.filter((player) => player.marble.id !== marble.id);
		if (others.length < playing.length) {
			plan.already++;
			plan.dropping.push(...others.map(toNote));
			continue;
		}
		const next = firstAtOrAfter(taken, time, (hit) => hit.time);
		if ([taken[next - 1], taken[next]].some((hit) => hit != null && Math.abs(hit.time - time) < MIN_HIT_GAP - 1e-6)) {
			plan.tooClose++;
			continue;
		}
		const [owner, ...extra] = others;
		const { time: _time, ...rest } = note;
		const hit: THit = owner?.hit ?? { id: createId('hit'), time, ...rest, songId: song.id };
		taken.splice(next, 0, hit);
		if (owner != null) plan.moving.push(toNote(owner));
		else plan.copies.push(hit);
		plan.dropping.push(...extra.map(toNote));
	}
	return plan;
}

/**
 * The notes of a part from `from` to `to` on the timeline, by default all of them, as selection keys. A note outside the
 * song's trim isn't among them: its lane hides it, as the song doesn't play there.
 */
export function partNoteKeys(song: Pick<TSong, 'id' | 'start' | 'trimStart' | 'trimEnd'>, part: Pick<TSongPart, 'id' | 'notes'>, from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY): string[] {
	return part.notes.filter((note) => isPartNoteShown(song, note) && partNoteTime(song, note) >= from - 1e-6 && partNoteTime(song, note) <= to + 1e-6).map((note) => toPartNoteKey(song.id, part.id, note));
}

/** Whether a part's note lies inside the song's trim, where its lane shows it; one outside comes back with the edge */
export function isPartNoteShown(song: Pick<TSong, 'start' | 'trimStart' | 'trimEnd'>, note: Pick<TPartNote, 'time'>): boolean {
	return !isOutsideSong(song, partNoteTime(song, note));
}

/** One part's notes in a selection, with each one's place in the part */
export interface TSelectedPartNotes {
	song: TSong;
	part: TSongPart;
	notes: { note: TPartNote; index: number; key: string }[];
}

/** The part notes of selection keys, in the part's order, when every key is a note of one part; null for any other selection */
export function selectedPartNotes(project: Pick<TProject, 'songs'>, keys: readonly string[]): TSelectedPartNotes | null {
	const first = keys[0] != null ? parsePartNoteKey(keys[0]) : null;
	const song = project.songs.find((item) => item.id === first?.songId);
	const part = song?.parts?.find((item) => item.id === first?.partId);
	if (song == null || part == null) return null;
	const wanted = new Set(keys);
	const notes = part.notes.flatMap((note, index) => {
		const key = toPartNoteKey(song.id, part.id, note);
		return wanted.has(key) ? [{ note, index, key }] : [];
	});
	return notes.length === wanted.size ? { song, part, notes } : null;
}

/** The name of a part's next marble: "Bass", then "Bass 2" once a marble has that name */
export function partMarbleName(project: Pick<TProject, 'marbles'>, part: Pick<TSongPart, 'name'>): string {
	const names = new Set(project.marbles.map((marble) => marble.name));
	return [part.name, ...Array.from({ length: names.size }, (_, index) => `${part.name} ${index + 2}`)].find((candidate) => !names.has(candidate)) ?? part.name;
}

/** Remove Parts, as one edit: the song keeps its recording and loses its parts with their notes; marbles keep theirs */
export function removePartsCommands(song: TSong): TProjectCommand[] {
	return hasParts(song) ? [{ type: 'updateSong', songId: song.id, patch: { parts: null } }] : [];
}

/**
 * A part's key in Mute and Solo, beside marble and song IDs: `<songId>/<partId>`. A song's ID has no slash, so the two
 * never meet.
 */
export function partMixId(songId: string, partId: string): string {
	return `${songId}/${partId}`;
}

export function isPartMixId(id: string): boolean {
	return id.includes('/');
}

// MARK: - Words

/** Why a split ended without parts: `start` is the host's refusal to begin, in its own words; Stop isn't a failure */
export type TSplitFailure = 'start' | 'download' | 'engine' | 'read' | 'split';

const MB = 1_000_000;

/** One line for a running split: "Downloading the splitter · 60 MB", "Splitting into parts · 42% · about 20 s left" */
export function splitProgressWords(progress: TSplitProgress | null, left: string): string {
	if (progress?.phase === 'download') return `Downloading the splitter · ${Math.max(1, Math.round(progress.total / MB))} MB`;
	const percent = Math.floor(splitFraction(progress) * 100);
	return ['Splitting into parts', `${percent}%`, ...(left !== '' ? [left] : [])].join(' · ');
}

/** What went wrong, then what to do; what the helper said goes behind Details, but a refusal to start is said as the host says it */
export function splitFailureWords(kind: TSplitFailure, fileName: string, details = ''): string {
	switch (kind) {
		case 'start':
			return details;
		case 'download':
			return "Can't download the splitter. Check the internet connection, then try again.";
		case 'engine':
			return "The splitter can't run in this copy of MidiMarble. Install MidiMarble again, then try again.";
		case 'read':
			return `${fileName} couldn't be read as a recording. Replace the song with a .wav, .mp3, .m4a or .mp4 file, then try again.`;
		case 'split':
			return `${fileName} couldn't be split into parts. Try again.`;
	}
}

/** The helper's error kind as the song's split treats it */
export function splitFailureKind(kind: string): TSplitFailure | 'stopped' {
	return kind === 'download' || kind === 'engine' || kind === 'read' || kind === 'stopped' ? kind : 'split';
}

/** The notice once a split is done: "Split into 4 parts · 0:48", counting the parts the recording has */
export function splitDoneNotice(result: TSplitResult): string {
	const parts = result.parts.filter((part) => !part.isSilent).length;
	return `Split into ${parts} ${parts === 1 ? 'part' : 'parts'} · ${formatClock(result.seconds)}`;
}

/** A part's count in its lane: "54 notes", "128 beats" for the drums */
export function partCountWords(part: Pick<TSongPart, 'kind'>, count: number): string {
	if (part.kind === 'drums') return `${count} ${count === 1 ? 'beat' : 'beats'}`;
	return `${count} ${count === 1 ? 'note' : 'notes'}`;
}

/** Remove Parts' notice, saying what stays: "Removed 4 parts. Marbles keep their 54 notes." */
export function removePartsNotice(parts: number, kept: number): string {
	const removed = `Removed ${parts === 1 ? '1 part' : `${parts} parts`}.`;
	if (kept === 0) return removed;
	return `${removed} ${kept === 1 ? 'The marble keeps its note.' : `Marbles keep their ${kept} notes.`}`;
}

/**
 * What handing a part's notes over did, for 1 to 9, Played By and Give Part a Marble alike: "Bass plays 12 notes · 4 moved
 * from Marble 1 · 3 skipped, too close to its notes", or for None "Removed 5 notes from Marble 1"
 */
export function partHandOverNotice(part: Pick<TSongPart, 'kind'>, marbleName: string | null, said: { played: number; movedFrom: readonly string[]; tooClose: number; removedFrom: readonly string[] }): string {
	const from = (names: readonly string[]): string => {
		const distinct = [...new Set(names)];
		return distinct.length === 1 ? (distinct[0] ?? '') : `${distinct.length} marbles`;
	};
	if (marbleName == null) return `Removed ${partCountWords(part, said.removedFrom.length)} from ${from(said.removedFrom)}`;
	const played = said.played > 0 ? partCountWords(part, said.played) : part.kind === 'drums' ? 'no new beats' : 'no new notes';
	return [
		`${marbleName} plays ${played}`,
		...(said.movedFrom.length > 0 ? [`${said.movedFrom.length} moved from ${from(said.movedFrom)}`] : []),
		...(said.tooClose > 0 ? [`${said.tooClose} skipped, too close to its notes`] : [])
	].join(' · ');
}

/** The part an agent names, by name or id */
export function namedPart(parts: readonly TSongPart[], name: string): TSongPart | undefined {
	const wanted = name.trim().toLowerCase();
	return parts.find((part) => part.id === wanted || part.name.toLowerCase() === wanted);
}
