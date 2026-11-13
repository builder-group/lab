import { afterEach, describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import { host } from '@/environment';
import { createProject, type TProject, type TSong } from '@/modules/project';
import { StudioCx } from './StudioCx';

afterEach(() => vi.restoreAllMocks());

const RECORDING: TSong = { id: 'recording', kind: 'audio', path: 'sources/song.mp3', name: 'song.mp3', start: 0, backing: [] };

function opened(end: number): { cx: StudioCx; marbleId: string } {
	const project = createProject({ title: 'Song' });
	const marble = project.marbles[0];
	if (marble == null) throw new Error('No marble');
	marble.hits = [{ id: 'h0', time: 1 }, { id: 'h1', time: 3.6 }];
	const cx = new StudioCx();
	(cx as unknown as { load: (project: TProject, path: string) => void }).load({ ...project, length: end }, '/tmp/Song.marble');
	return { cx, marbleId: marble.id };
}

describe('the film length', () => {
	// 4 is the last hit plus its tail: it read as following the song, and edits dragged it along
	it.each([4, 34])('should stay %d through adding and deleting hits', (end) => {
		const { cx, marbleId } = opened(end);
		cx.execute([{ type: 'upsertHits', marbleId, hits: [{ id: 'h2', time: 3.9 }] }]);
		expect(cx.project?.length).toBe(end);
		cx.execute([{ type: 'removeHits', marbleId, hitIds: ['h1', 'h2'] }]);
		expect(cx.project?.length).toBe(end);
	});

	it('should stay when a Bowl is added or removed', () => {
		const { cx, marbleId } = opened(4);
		cx.execute([{ type: 'addPiece', piece: { id: 'bowl', type: 'bowl', params: {}, angle: 0, place: { kind: 'follows', marbleId, hitId: 'h1' } } }]);
		expect(cx.project?.length).toBe(4);
		cx.execute([{ type: 'removePieces', pieceIds: ['bowl'] }]);
		expect(cx.project?.length).toBe(4);
	});

	it('should change when the length itself is set', () => {
		const { cx } = opened(4);
		cx.execute([{ type: 'updateProject', patch: { length: 9 } }]);
		expect(cx.project?.length).toBe(9);
	});

	it('should fit to the notes the marbles play, not a long recording, and say where', async () => {
		const { cx } = opened(166);
		cx.execute([{ type: 'addSong', song: RECORDING }]);

		await cx.fitToSong();

		expect(cx.project?.length).toBe(4);
		expect(cx.$notice.get()?.message).toBe('The film now runs to 0:04.00.');
	});

	it('should stay when a recording is added beside notes, and run to the recording in a project without notes', async () => {
		const { cx } = opened(4);
		vi.spyOn(host, 'importSource').mockResolvedValue(Ok('sources/song.mp3'));
		vi.spyOn(cx.sources as unknown as { analyze: () => Promise<unknown> }, 'analyze').mockResolvedValue({ duration: 166, bucketSeconds: 0.01, peaks: [], onsets: [] });

		await cx.sources.importAudio({ name: 'song.mp3', path: '/songs/song.mp3' });
		expect(cx.project?.songs.map((song) => song.name)).toEqual(['song.mp3']);
		expect(cx.project?.length).toBe(4);

		const empty = new StudioCx();
		(empty as unknown as { load: (project: TProject, path: string) => void }).load(createProject({ title: 'Empty' }), '/tmp/Empty.marble');
		vi.spyOn(empty.sources as unknown as { analyze: () => Promise<unknown> }, 'analyze').mockResolvedValue({ duration: 166, bucketSeconds: 0.01, peaks: [], onsets: [] });
		await empty.sources.importAudio({ name: 'song.mp3', path: '/songs/song.mp3' });
		expect(empty.project?.length).toBe(166.5);
		expect(empty.$notice.get()?.message).toContain('The film runs to 2:46.50, the recording');
	});
});
