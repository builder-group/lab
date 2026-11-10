import { MIN_SONG_LENGTH, playsOnlySong, roundStored, songFileSpan, type TProject, type TProjectCommand } from '@/modules/project';
import { PHYSICS_HZ, type TSimulationResult } from '@/modules/simulation';

/**
 * A dragged song, and a trimmed start, land on this grid in seconds, like a timeline's snapping. It is whole physics steps
 * at the rate pieces wake up (6 of 240 Hz), so its marbles' runs stay what they were and only start earlier or later.
 */
export const SONG_MOVE_STEP = 6 / PHYSICS_HZ;

/**
 * The edit that moves a song to a new start, as one undo step. The length stays, as with every edit: Fit to Song is offered
 * when the song no longer matches it.
 */
export function moveSongCommands(project: TProject, result: TSimulationResult | null, songId: string, start: number): TProjectCommand[] {
	const steps = (start - (project.songs.find((song) => song.id === songId)?.start ?? start)) * PHYSICS_HZ;
	const isWholeSteps = Math.abs(steps - Math.round(steps)) < 1e-6;
	// A marble that plays only this song runs the same, later: its hand-overs go along. Between steps a run from the release is what's left
	const chains: TProjectCommand[] = project.marbles.flatMap((marble) => {
		if (marble.handOvers == null || !playsOnlySong(marble, songId)) return [];
		return [{ type: 'updateMarble', marbleId: marble.id, patch: { handOvers: isWholeSteps ? marble.handOvers.map((handOver) => ({ ...handOver, step: handOver.step + Math.round(steps) })) : null } }];
	});
	return [{ type: 'moveSong', songId, start }, ...chains];
}

/**
 * The edit that trims a song to the part of its file from `start` to `end`, in seconds of the file, as one undo step, like
 * dragging a clip's ends in Final Cut. Null is the file's own start or end. The trim never reaches past the file
 * (`songFileSpan`, a recording's end from its decoded `duration`) and keeps `MIN_SONG_LENGTH`.
 *
 * A start trim ripples, as Final Cut's magnetic timeline does: the song moves so what it now plays begins where it began
 * before, with its Backing, its tied notes and a marble that plays only it (`moveSongCommands`), so the film still opens on
 * the music and every run stays on time. The move lands on `SONG_MOVE_STEP`, so the trimmed start does too. An end trim
 * moves nothing. Dragging an edge back out brings back what it hid. Empty when nothing changes.
 */
export function trimSongCommands(project: TProject, result: TSimulationResult | null, songId: string, trim: { start: number | null; end: number | null }, duration?: number): TProjectCommand[] {
	const song = project.songs.find((item) => item.id === songId);
	const file = song == null ? null : songFileSpan(project, song, duration);
	if (song == null || file == null) return [];
	const playsFrom = Math.max(file.from, song.trimStart ?? -Infinity);
	// The start moves on a grid of whole physics steps from where the song plays now, and the end makes room after it
	const latest = file.to - MIN_SONG_LENGTH;
	const shift = Math.round((Math.min(Math.max(file.from, trim.start ?? file.from), latest) - playsFrom) / SONG_MOVE_STEP);
	const fits = (steps: number): boolean => playsFrom + steps * SONG_MOVE_STEP >= file.from - 1e-9 && playsFrom + steps * SONG_MOVE_STEP <= latest + 1e-9;
	const steps = fits(shift) ? shift : fits(shift + 1) ? shift + 1 : fits(shift - 1) ? shift - 1 : 0;
	const start = roundStored(playsFrom + steps * SONG_MOVE_STEP);
	const end = roundStored(Math.min(file.to, Math.max(trim.end ?? file.to, start + MIN_SONG_LENGTH)));
	// At the file's own edge the trim is no trim
	const trimStart = start <= file.from + 1e-6 ? null : start;
	const trimEnd = end >= file.to - 1e-6 ? null : end;
	if (trimStart === (song.trimStart ?? null) && trimEnd === (song.trimEnd ?? null)) return [];
	const delta = roundStored(-steps * SONG_MOVE_STEP);
	return [{ type: 'trimSong', songId, start: trimStart, end: trimEnd }, ...(delta !== 0 ? moveSongCommands(project, result, songId, roundStored(song.start + delta)) : [])];
}
