import { afterEach, describe, expect, it, vi } from 'vitest';
import { Err, Ok } from 'tuple-result';
import { host } from '@/environment';
import { createProject, type TProject } from '@/modules/project';
import { StudioCx } from './StudioCx';

function opened(): StudioCx {
	const cx = new StudioCx();
	(cx as unknown as { load: (project: TProject, path: string) => void }).load(createProject({ title: 'Song' }), '/tmp/Song.marble');
	return cx;
}

afterEach(() => vi.restoreAllMocks());

describe('Saving', () => {
	it('should write one save at a time, so the newest edit is what lands last', async () => {
		const cx = opened();
		const written: number[] = [];
		let releaseFirst: () => void = () => undefined;
		vi.spyOn(host, 'keepPreviousSave').mockResolvedValue(Ok(undefined));
		vi.spyOn(host, 'saveProject').mockImplementation(async (_path, json) => {
			const { revision } = JSON.parse(json) as { revision: number };
			if (written.length === 0) await new Promise<void>((resolve) => (releaseFirst = resolve));
			written.push(revision);
			return Ok(undefined);
		});
		cx.execute([{ type: 'updateProject', patch: { length: 10 } }]);
		const first = cx.flush();
		await vi.waitFor(() => expect(host.saveProject).toHaveBeenCalledTimes(1));
		cx.execute([{ type: 'updateProject', patch: { length: 20 } }]);
		const second = cx.flush();
		// The second write waits for the first instead of racing it
		expect(host.saveProject).toHaveBeenCalledTimes(1);
		releaseFirst();
		await Promise.all([first, second]);
		expect(written).toHaveLength(2);
		expect(written[1]).toBe(cx.project?.revision);
		expect(cx.$save.get()).toBe('saved');
	});

	it('should save anyway when the backup copy fails, say so, and try the copy again next time', async () => {
		const cx = opened();
		const keep = vi.spyOn(host, 'keepPreviousSave').mockResolvedValue(Err(new Error('disk full')));
		vi.spyOn(host, 'saveProject').mockResolvedValue(Ok(undefined));
		cx.execute([{ type: 'updateProject', patch: { length: 10 } }]);
		await cx.flush();
		expect(host.saveProject).toHaveBeenCalledTimes(1);
		expect(cx.$notice.get()?.message).toMatch(/couldn't be kept as a backup/);
		cx.execute([{ type: 'updateProject', patch: { length: 20 } }]);
		await cx.flush();
		expect(keep).toHaveBeenCalledTimes(2);
	});
});
