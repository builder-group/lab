import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';
import { formatClock } from '@/modules/project';
import { proposeMarbles } from './marble-proposal';
import type { TMidiNote } from './midi';

// Split into Parts: what the host's split helper finds in a recording (`parts.json`), and which parts become marbles

const SSplitNote = z.object({ time: z.number(), duration: z.number(), pitch: z.number().optional(), velocity: z.number().optional() });
const SSplitPart = z.object({
	id: z.string(),
	name: z.string(),
	kind: z.enum(['melodic', 'drums']),
	audio: z.string(),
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

/** Parts with notes or hits a marble can play: a silent part, or one with nothing heard, has none */
export function playableParts(parts: readonly TSplitPart[]): TSplitPart[] {
	return parts.filter((part) => !part.isSilent && part.notes.length > 0);
}

// A melodic part needs this share of the busiest melodic part's notes to be the melody, so leftovers in Other don't win
const MELODY_MIN_SHARE = 0.25;
const MELODY_MIN_NOTES = 4;

/**
 * What the sheet opens with after a split, as for a MIDI file: one marble for the melody, the melodic part whose notes
 * sit highest among those that play a real share of the notes. The drums never start checked.
 */
export function splitPartDefaults(parts: readonly TSplitPart[]): string[] {
	const melodic = playableParts(parts).filter((part) => part.kind === 'melodic');
	const busiest = Math.max(0, ...melodic.map((part) => part.notes.length));
	const pitch = (part: TSplitPart): number => part.notes.reduce((sum, note) => sum + (note.pitch ?? 0), 0) / part.notes.length;
	const candidates = melodic.filter((part) => part.notes.length >= Math.max(MELODY_MIN_NOTES, busiest * MELODY_MIN_SHARE));
	const melody = candidates.reduce<TSplitPart | null>((best, part) => (best == null || pitch(part) > pitch(best) ? part : best), null);
	return melody != null ? [melody.id] : [];
}

/**
 * The notes each chosen part gives its marble, at timeline times (`offset` added): one strike at a time and at least
 * `MIN_HIT_GAP` apart, as a marble plays. Parts keep the sheet's order.
 */
export function splitPartMarbles(parts: readonly TSplitPart[], chosen: readonly string[], offset: number): { marbles: TMidiNote[][]; names: string[] } {
	const marbles: TMidiNote[][] = [];
	const names: string[] = [];
	for (const part of playableParts(parts)) {
		if (!chosen.includes(part.id)) continue;
		const notes = part.notes.map((note) => ({ time: note.time + offset, duration: note.duration, pitch: note.pitch ?? 0, velocity: note.velocity ?? 1 }));
		const [marble] = proposeMarbles(notes, { strategy: 'melody', maxMarbles: 1 }).marbles;
		if (marble == null || marble.length === 0) continue;
		marbles.push(marble);
		names.push(part.name);
	}
	return { marbles, names };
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

/** How full a running split's bar is, 0 to 1: the download first, then the split */
export function splitBarFraction(progress: TSplitProgress | null): number {
	if (progress?.phase === 'download') return progress.received / Math.max(1, progress.total);
	return splitFraction(progress);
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
			return `${fileName} couldn't be read as a recording. Choose a .wav, .mp3, .m4a or .mp4 file.`;
		case 'split':
			return 'Splitting stopped before it was done. Try again.';
	}
}

/** The helper's error kind as the sheet treats it */
export function splitFailureKind(kind: string): TSplitFailure | 'stopped' {
	return kind === 'download' || kind === 'engine' || kind === 'read' || kind === 'stopped' ? kind : 'split';
}

/** The notice once a split is done: "Split into 4 parts · 0:48", counting the parts that aren't silent */
export function splitDoneNotice(result: TSplitResult): string {
	const parts = result.parts.filter((part) => !part.isSilent).length;
	return `Split into ${parts} ${parts === 1 ? 'part' : 'parts'} · ${formatClock(result.seconds)}`;
}

/** A part's count on the sheet: "54 notes", "128 beats" for the drums, "Silent" when the recording has none of it */
export function partCountWords(part: TSplitPart): string {
	if (part.isSilent) return 'Silent';
	const count = part.notes.length;
	if (part.kind === 'drums') return `${count} ${count === 1 ? 'beat' : 'beats'}`;
	return `${count} ${count === 1 ? 'note' : 'notes'}`;
}

/** The parts an agent names, by name or id, and the first name that isn't one */
export function namedParts(parts: readonly TSplitPart[], names: readonly string[]): { ids: string[]; missing: string | null } {
	const find = (name: string): TSplitPart | undefined => parts.find((part) => part.id === name.trim().toLowerCase() || part.name.toLowerCase() === name.trim().toLowerCase());
	const missing = names.find((name) => find(name) == null) ?? null;
	return { ids: [...new Set(names.flatMap((name) => find(name)?.id ?? []))], missing };
}
