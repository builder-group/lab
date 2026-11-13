import { createState } from 'feature-state';
import { describe, expect, it } from 'vitest';
import { createProject } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { FilmExportCx } from './FilmExportCx';

describe('FilmExportCx class', () => {
	it('should leave a second export alone when the first, canceled while preparing, finishes preparing', async () => {
		// Prepare: each export waits for Blender to prepare until it is let go
		const prepared: ((isOk: boolean) => void)[] = [];
		const studio = {
			project: createProject({ title: 'Film' }),
			$path: createState<string | null>('/tmp/Film.marble'),
			film: { prepareRender: () => new Promise<boolean>((resolve) => prepared.push(resolve)), $error: createState<string | null>(null) }
		} as unknown as StudioCx;
		const exporter = new FilmExportCx(studio);
		const first = exporter.start();
		exporter.cancel();
		const second = exporter.start();
		expect(exporter.$job.get().phase).toBe('preparing');

		// Act
		prepared[0]?.(false);
		await first;

		// Assert: the second is still preparing, and Cancel still reaches it
		expect(exporter.$job.get().phase).toBe('preparing');
		exporter.cancel();
		prepared[1]?.(true);
		await second;
		expect(exporter.$job.get().phase).toBe('canceled');
	});
});
