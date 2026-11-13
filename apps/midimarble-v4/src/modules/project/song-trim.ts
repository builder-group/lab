import type { THit, TProject, TSong } from './schema';

// A note on a trim edge, give or take a stored time's rounding: on the start edge it plays, on the end edge it doesn't
const EDGE = 1e-6;

/** The shortest part of a file a song can be trimmed to, in seconds */
export const MIN_SONG_LENGTH = 0.5;

type TTrimmed = Pick<TSong, 'start' | 'trimStart' | 'trimEnd'>;

/** Whether a song plays only part of its file */
export function isTrimmed(song: Pick<TSong, 'trimStart' | 'trimEnd'>): boolean {
	return song.trimStart != null || song.trimEnd != null;
}

/**
 * Whether a moment of the timeline lies outside what a song plays of its file: before its trimmed start, or at or after
 * its trimmed end, like a note outside a Logic region. A note there stays in the project, silent, until the edge comes
 * back over it.
 */
export function isOutsideSong(song: TTrimmed, time: number): boolean {
	const fileTime = time - song.start;
	return (song.trimStart != null && fileTime < song.trimStart - EDGE) || (song.trimEnd != null && fileTime >= song.trimEnd - EDGE);
}

/** Whether a hit is tied to a song that doesn't play it, as it lies outside the song's trim */
export function isHitOutsideSong(songs: readonly TSong[], hit: Pick<THit, 'time' | 'songId'>): boolean {
	if (hit.songId == null) return false;
	const song = songs.find((item) => item.id === hit.songId);
	return song != null && isOutsideSong(song, hit.time);
}

/** The marbles' notes tied to a song that lie outside its trim, by marble in track order: kept, silent, and a tip */
export function notesOutsideSong(project: Pick<TProject, 'songs' | 'marbles'>, songId: string): { marbleId: string; hits: THit[] }[] {
	const song = project.songs.find((item) => item.id === songId);
	if (song == null || !isTrimmed(song)) return [];
	return project.marbles.flatMap((marble) => {
		const hits = marble.hits.filter((hit) => hit.songId === songId && isOutsideSong(song, hit.time));
		return hits.length ? [{ marbleId: marble.id, hits }] : [];
	});
}

/** The hits that sound: those not outside their song's trim. The same list when nothing is trimmed */
export function playedHits(songs: readonly TSong[], hits: THit[]): THit[] {
	if (!songs.some(isTrimmed)) return hits;
	const played = hits.filter((hit) => !isHitOutsideSong(songs, hit));
	return played.length === hits.length ? hits : played;
}

/** The Backing a song plays: its notes inside its trim, a note held past the trimmed end cut there, as a region cuts it */
export function playedBacking(song: TSong): THit[] {
	if (!isTrimmed(song)) return song.backing;
	const end = song.trimEnd == null ? Infinity : song.start + song.trimEnd;
	return song.backing.filter((hit) => !isOutsideSong(song, hit.time)).map((hit) => (hit.duration != null && hit.time + hit.duration > end ? { ...hit, duration: end - hit.time } : hit));
}

/**
 * Where a song's file lies in its own seconds, which a trim can't reach past: a recording from 0 to its length, which only
 * a decoded file knows (`duration`), so without it the end is open; a MIDI file's notes, Backing and those tied to it, as far
 * as they reach. Null for a song without notes or a file.
 */
export function songFileSpan(project: Pick<TProject, 'songs' | 'marbles'>, song: TSong, duration?: number): { from: number; to: number } | null {
	if (song.kind === 'audio' && song.path != null) return { from: 0, to: duration ?? Infinity };
	const hits = [...project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === song.id)), ...song.backing];
	if (!hits.length) return null;
	return { from: Math.min(...hits.map((hit) => hit.time)) - song.start, to: Math.max(...hits.map((hit) => hit.time + (hit.duration ?? 0))) - song.start };
}

/** The part of its file a song plays, in seconds of the file: its trim within the file's own span; null as `songFileSpan` */
export function songPlayedPart(project: Pick<TProject, 'songs' | 'marbles'>, song: TSong, duration?: number): { from: number; to: number } | null {
	const file = songFileSpan(project, song, duration);
	if (file == null) return null;
	return { from: Math.max(file.from, song.trimStart ?? -Infinity), to: Math.min(file.to, song.trimEnd ?? Infinity) };
}
