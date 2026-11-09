import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';
import { BACKING_ID, createId, formatClock, type THit, type TProject, type TProjectCommand, type TSong, type TSongPart } from '@/modules/project';
import { proposeMarbles } from './marble-proposal';
import type { TMidiNote } from './midi';

// Split into Parts: what the host's split helper finds in a recording (`parts.json`), the parts a song keeps from it with
// their notes in its Backing, and what Give Part a Marble and Remove Parts change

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
 * What a finished split adds to its song, as one edit: the parts the recording has, their sound in `folder`, and every
 * note they play as the song's Backing, each with its part. Notes keep their pitch, so they show by pitch as a MIDI song's
 * do, but they never sound: the recording plays them. A note that would fall before 0, where the song is cut, is left out.
 */
export function splitSongCommands(song: TSong, result: TSplitResult, folder: string): TProjectCommand[] {
	const kept = result.parts.filter((part): part is TSplitPart & { audio: string } => !part.isSilent && part.audio != null);
	const parts: TSongPart[] = kept.map((part) => ({ id: part.id, name: part.name, kind: part.kind, audio: `${folder}/${part.audio}` }));
	const notes = kept.flatMap((part) => part.notes.flatMap((note) => toPartHit(song, part, note)));
	const backing = [...song.backing.filter((hit) => hit.part == null), ...notes].sort((a, b) => a.time - b.time);
	return [{ type: 'updateSong', songId: song.id, patch: { parts, backing } }];
}

function toPartHit(song: TSong, part: TSplitPart, note: TSplitNote): THit[] {
	const time = roundTime(song.start + note.time);
	if (time < 0) return [];
	return [
		{
			id: createId('hit'),
			time,
			...(part.kind === 'melodic' && note.pitch != null ? { pitch: note.pitch } : {}),
			...(note.velocity != null ? { velocity: Math.min(1, Math.max(0, note.velocity)) } : {}),
			...(note.duration > 0 ? { duration: roundTime(note.duration) } : {}),
			part: part.id
		}
	];
}

function roundTime(seconds: number): number {
	return Math.round(seconds * 10000) / 10000;
}

/** A part's notes wherever they are: in the song's Backing, or handed to a marble */
export function partNotes(project: Pick<TProject, 'songs' | 'marbles'>, songId: string, partId: string): { ownerId: string; hit: THit }[] {
	const song = project.songs.find((item) => item.id === songId);
	const onMarbles = project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === songId && hit.part === partId).map((hit) => ({ ownerId: marble.id, hit })));
	const inBacking = (song?.backing ?? []).filter((hit) => hit.part === partId).map((hit) => ({ ownerId: BACKING_ID, hit }));
	return [...inBacking, ...onMarbles];
}

/**
 * The notes Give Part a Marble hands to the new marble: the part's notes still in Backing that one marble can play, one
 * strike at a time and at least `MIN_HIT_GAP` apart, the highest of notes struck together, as MIDI import gives an
 * instrument its marble. The rest stay in Backing.
 */
export function partMarbleHitIds(project: Pick<TProject, 'songs' | 'marbles'>, songId: string, partId: string): string[] {
	const backing = partNotes(project, songId, partId).filter((note) => note.ownerId === BACKING_ID);
	const byNote = new Map<TMidiNote, string>();
	const notes = backing.map(({ hit }) => {
		const note: TMidiNote = { time: hit.time, duration: hit.duration ?? 0, pitch: hit.pitch ?? 0, velocity: hit.velocity ?? 1 };
		byNote.set(note, hit.id);
		return note;
	});
	const [marble = []] = proposeMarbles(notes, { strategy: 'melody', maxMarbles: 1 }).marbles;
	return marble.flatMap((note) => byNote.get(note) ?? []);
}

/**
 * Remove Parts, as one edit: the song keeps its recording and loses its parts, and the parts' notes still in Backing go
 * with them. Notes handed to a marble stay that marble's, tied to the song as any of its beats; only their part goes.
 */
export function removePartsCommands(project: Pick<TProject, 'songs' | 'marbles'>, songId: string): TProjectCommand[] {
	const song = project.songs.find((item) => item.id === songId);
	if (song == null || !hasParts(song)) return [];
	const untagged = project.marbles.flatMap((marble): TProjectCommand[] => {
		const tagged = marble.hits.filter((hit) => hit.songId === songId && hit.part != null);
		if (!tagged.length) return [];
		return [{ type: 'upsertHits', marbleId: marble.id, hits: tagged.map(({ part: _part, ...hit }) => hit) }];
	});
	return [{ type: 'updateSong', songId, patch: { parts: null, backing: song.backing.filter((hit) => hit.part == null) } }, ...untagged];
}

/** What Remove Parts takes away and what stays, for its notice and the agents' reply */
export function removePartsCounts(project: Pick<TProject, 'songs' | 'marbles'>, songId: string): { parts: number; backing: number; onMarbles: number } {
	const song = project.songs.find((item) => item.id === songId);
	const backing = song?.backing.filter((hit) => hit.part != null).length ?? 0;
	const onMarbles = project.marbles.reduce((sum, marble) => sum + marble.hits.filter((hit) => hit.songId === songId && hit.part != null).length, 0);
	return { parts: song?.parts?.length ?? 0, backing, onMarbles };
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

/** Remove Parts' notice, saying what went and what stays: "Removed 4 parts and their 312 Backing notes. Marbles keep their 54." */
export function removePartsNotice(counts: { parts: number; backing: number; onMarbles: number }): string {
	const parts = counts.parts === 1 ? '1 part' : `${counts.parts} parts`;
	const backing = counts.backing === 0 ? '' : ` and ${counts.backing === 1 ? 'its Backing note' : `their ${counts.backing} Backing notes`}`;
	const kept = counts.onMarbles === 0 ? '' : counts.onMarbles === 1 ? ' The marble keeps its note.' : ` Marbles keep their ${counts.onMarbles} notes.`;
	return `Removed ${parts}${backing}.${kept}`;
}

/** The part an agent names, by name or id */
export function namedPart(parts: readonly TSongPart[], name: string): TSongPart | undefined {
	const wanted = name.trim().toLowerCase();
	return parts.find((part) => part.id === wanted || part.name.toLowerCase() === wanted);
}
