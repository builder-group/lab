import { songPlayingAt, type TProjectCommand } from './commands';
import { createId } from './create-project';
import { roundStored } from './format';
import type { TMarker, TProject } from './schema';
import { isOutsideSong } from './song-trim';

/**
 * A new Marker at `time`, named as Logic names one, "Marker 3", and tied to the song heard there, so it moves with the song
 * as its notes do
 */
export function addMarkerCommands(project: TProject, time: number, id = createId('marker')): { commands: TProjectCommand[]; markerId: string } {
	const at = roundStored(Math.max(0, time));
	const song = songPlayingAt(project, at);
	const names = new Set(project.markers.map((marker) => marker.name));
	let number = project.markers.length + 1;
	while (names.has(`Marker ${number}`)) number++;
	const marker: TMarker = { id, name: `Marker ${number}`, time: at, ...(song != null && !isOutsideSong(song, at) ? { songId: song.id } : {}) };
	return { commands: [{ type: 'addMarker', marker }], markerId: id };
}

/** The Marker's name for a tooltip: "Drop · 0:12.50 · Moves with Song.mid" */
export function markerTitle(project: Pick<TProject, 'songs'>, marker: TMarker, time: string): string {
	const song = project.songs.find((item) => item.id === marker.songId);
	return [marker.name, time, ...(song != null ? [`Moves with ${song.name}`] : [])].join(' · ');
}
