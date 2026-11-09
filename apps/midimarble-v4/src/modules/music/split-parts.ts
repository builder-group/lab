import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';
import { createId, formatClock, type THit, type TMarble, type TPartNote, type TProject, type TProjectCommand, type TSong, type TSongPart } from '@/modules/project';
import { proposeMarbles } from './marble-proposal';
import type { TMidiNote } from './midi';

// Split into Parts: what the host's split helper finds in a recording (`parts.json`), the parts a song keeps from it with
// the notes they suggest, which marbles play those notes, and what Give Part a Marble and Remove Parts change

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

export type TSplitNote = z.infer<typeof SSplitNote>;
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

/**
 * Which marble plays each of a part's notes, in the part's order: one with a note tied to the song within 20 ms of it, of
 * the same pitch, or without a pitch for the drums, whose notes have none: another part's notes struck at the same time
 * don't count. Null for a note no marble plays. Derived each time, so it follows every edit.
 */
export function partNotesTakenBy(project: Pick<TProject, 'marbles'>, song: Pick<TSong, 'id' | 'start'>, part: Pick<TSongPart, 'notes'>): (TMarble | null)[] {
	const tied = project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === song.id).map((hit) => ({ marble, hit }))).sort((a, b) => a.hit.time - b.hit.time);
	return part.notes.map((note) => {
		const time = partNoteTime(song, note);
		for (let index = firstAtOrAfter(tied, time - TAKEN_TOLERANCE); index < tied.length; index++) {
			const candidate = tied[index];
			if (candidate == null || candidate.hit.time > time + TAKEN_TOLERANCE) break;
			if (candidate.hit.pitch === note.pitch) return candidate.marble;
		}
		return null;
	});
}

function firstAtOrAfter(sorted: readonly { hit: THit }[], time: number): number {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((sorted[middle]?.hit.time ?? 0) < time) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** How many of a part's notes a marble plays */
export function takenCount(takenBy: readonly (TMarble | null)[]): number {
	return takenBy.reduce((sum, marble) => sum + (marble == null ? 0 : 1), 0);
}

/**
 * The notes Give Part a Marble gives the new marble, copies of the part's: those one marble can play, one strike at a time
 * and at least `MIN_HIT_GAP` apart, the highest of notes struck together, as MIDI import gives an instrument its marble.
 * Each is a new note tied to the song; a note before 0, where the song is cut, is left out. The part keeps its notes.
 */
export function partMarbleHits(song: Pick<TSong, 'id' | 'start'>, part: Pick<TSongPart, 'notes'>): THit[] {
	const byNote = new Map<TMidiNote, TPartNote>();
	const notes = part.notes.flatMap((note) => {
		const time = partNoteTime(song, note);
		if (time < 0) return [];
		const midi: TMidiNote = { time, duration: note.duration ?? 0, pitch: note.pitch ?? 0, velocity: note.velocity ?? 1 };
		byNote.set(midi, note);
		return [midi];
	});
	const [marble = []] = proposeMarbles(notes, { strategy: 'melody', maxMarbles: 1 }).marbles;
	return marble.flatMap((midi) => {
		const note = byNote.get(midi);
		if (note == null) return [];
		const { time: _time, ...rest } = note;
		return [{ id: createId('hit'), time: midi.time, ...rest, songId: song.id }];
	});
}

/** How many of a part's notes Give Part a Marble can reach: those from 0 on */
export function playablePartNotes(song: Pick<TSong, 'start'>, part: Pick<TSongPart, 'notes'>): number {
	return part.notes.filter((note) => partNoteTime(song, note) >= 0).length;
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

/** Give Part a Marble's notice: "Bass plays 54 notes on a marble of its own.", saying when one marble can't play them all */
export function givePartMarbleNotice(part: Pick<TSongPart, 'name' | 'kind'>, given: number, playable: number): string {
	if (given >= playable) return `${part.name} plays ${partCountWords(part, given)} on a marble of its own.`;
	return `${part.name} plays ${given} of its ${partCountWords(part, playable)} on a marble of its own: a marble plays one note at a time, 180 ms apart at least.`;
}

/** The part an agent names, by name or id */
export function namedPart(parts: readonly TSongPart[], name: string): TSongPart | undefined {
	const wanted = name.trim().toLowerCase();
	return parts.find((part) => part.id === wanted || part.name.toLowerCase() === wanted);
}
