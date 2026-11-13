import { describe, expect, it } from 'vitest';
import { applyProjectCommands } from './commands';
import { createProject } from './create-project';
import { addMarkerCommands } from './markers';
import type { TProject } from './schema';

// A song from 1 s whose file plays from 0.5 s into it, so it is heard from 1.5 s
function project(): TProject {
	return { ...createProject({ id: 'p', title: 'Markers' }), songs: [{ id: 'song', name: 'Song.mid', kind: 'midi', path: 'song.mid', start: 1, trimStart: 0.5, backing: [{ id: 'b', time: 3 }] }] };
}

function added(from: TProject, time: number): TProject {
	const [isOk, error, next] = applyProjectCommands(from, addMarkerCommands(from, time).commands);
	if (!isOk) throw error;
	return next;
}

describe('addMarkerCommands function', () => {
	it('should name each new Marker after the last and tie it to the song heard at its time', () => {
		const next = added(added(added(project(), 2), 0.2), 1.2);
		expect(next.markers.map((marker) => [marker.name, marker.time, marker.songId ?? null])).toEqual([
			// Before the song starts, and in what its trim leaves out, no song is heard
			['Marker 2', 0.2, null],
			['Marker 3', 1.2, null],
			['Marker 1', 2, 'song']
		]);
	});
});
