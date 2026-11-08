import { playsOnlySong, type TProject, type TProjectCommand } from '@/modules/project';
import { PHYSICS_HZ, type TSimulationResult } from '@/modules/simulation';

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
