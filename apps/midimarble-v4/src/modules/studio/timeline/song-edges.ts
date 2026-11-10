import { SONG_MOVE_STEP } from '@/modules/building';
import { formatTime, MIN_SONG_LENGTH, notesOutsideSong, roundStored, songFileSpan, songPlayedPart, type TProject, type TSong } from '@/modules/project';

export type TSongEdge = 'start' | 'end';

/** A song's ends in seconds of its file, with how far the file reaches; null when its end isn't known yet, as for a recording still decoding */
export interface TSongEdges {
	start: number;
	end: number;
	file: { from: number; to: number };
}

export function songEdges(project: TProject, song: TSong, duration: number | undefined): TSongEdges | null {
	const file = songFileSpan(project, song, duration);
	const part = songPlayedPart(project, song, duration);
	if (file == null || part == null || !Number.isFinite(part.to)) return null;
	return { start: part.from, end: part.to, file };
}

/**
 * Where a dragged edge lands, in seconds of the file, moved `seconds` on the timeline: on the song's grid as a dragged song
 * is, within the file and at least `MIN_SONG_LENGTH` from the other edge. The start moves by whole steps of the grid, which
 * `trimSongCommands` moves the song back by, so the runs tied to it stay what they were.
 */
export function draggedEdge(edges: TSongEdges, edge: TSongEdge, seconds: number): number {
	if (edge === 'end') {
		const steps = Math.round(seconds / SONG_MOVE_STEP);
		return roundStored(Math.min(edges.file.to, Math.max(edges.start + MIN_SONG_LENGTH, edges.end + steps * SONG_MOVE_STEP)));
	}
	const earliest = Math.ceil((edges.file.from - edges.start) / SONG_MOVE_STEP - 1e-6);
	const latest = Math.floor((edges.end - MIN_SONG_LENGTH - edges.start) / SONG_MOVE_STEP + 1e-6);
	const steps = earliest > latest ? 0 : Math.min(latest, Math.max(earliest, Math.round(seconds / SONG_MOVE_STEP)));
	return roundStored(edges.start + steps * SONG_MOVE_STEP);
}

/** The song as a trim being dragged leaves it, at its old start: what a start trim moves comes after, as the drag's shift */
export function trimmedSong(song: TSong, edges: TSongEdges, edge: TSongEdge, value: number): TSong {
	const trimmed: TSong = { ...song };
	if (edge === 'start') trimmed.trimStart = value;
	else trimmed.trimEnd = value;
	// An edge at the file's own isn't a trim
	if (trimmed.trimStart != null && trimmed.trimStart <= edges.file.from + 1e-6) delete trimmed.trimStart;
	if (trimmed.trimEnd != null && trimmed.trimEnd >= edges.file.to - 1e-6) delete trimmed.trimEnd;
	return trimmed;
}

/** The drag chip's words: the edge's time in the file, and how many of the marbles' notes it leaves outside the song */
export function edgeChipWords(project: TProject, song: TSong, value: number): string {
	const outside = notesOutsideSong({ ...project, songs: project.songs.map((item) => (item.id === song.id ? song : item)) }, song.id).reduce((sum, item) => sum + item.hits.length, 0);
	const time = formatTime(value);
	return outside > 0 ? `${time} · ${outside} ${outside === 1 ? 'note' : 'notes'} outside the song` : time;
}
