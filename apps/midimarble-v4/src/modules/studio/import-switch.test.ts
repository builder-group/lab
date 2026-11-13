import { afterEach, describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import { host } from '@/environment';
import { createProject, type TProject } from '@/modules/project';
import { StudioCx } from './StudioCx';

function load(cx: StudioCx, title: string, path: string): void {
	(cx as unknown as { load: (project: TProject, path: string) => void }).load(createProject({ title }), path);
}

afterEach(() => vi.restoreAllMocks());

describe('A song import', () => {
	it('should add nothing to a project opened while its file was copied, and say so', async () => {
		const cx = new StudioCx();
		load(cx, 'First', '/tmp/First.marble');
		let copied: () => void = () => undefined;
		vi.spyOn(host, 'importSource').mockImplementation(async () => {
			await new Promise<void>((resolve) => (copied = resolve));
			return Ok('sources/song.wav');
		});
		const importing = cx.sources.importAudio({ name: 'song.wav', path: '/songs/song.wav' });
		await vi.waitFor(() => expect(host.importSource).toHaveBeenCalledTimes(1));

		load(cx, 'Second', '/tmp/Second.marble');
		copied();
		await importing;

		expect(cx.project?.title).toBe('Second');
		expect(cx.project?.songs).toEqual([]);
		expect(cx.$notice.get()?.message).toBe("song.wav wasn't added, as another project opened or this one moved meanwhile. Import it again.");
	});
});
