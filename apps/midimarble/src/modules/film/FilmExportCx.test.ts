import { createState } from 'feature-state';
import { describe, expect, it, vi } from 'vitest';
import { createProject } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { FilmExportCx } from './FilmExportCx';

describe('FilmExportCx class', () => {
	it('should leave a second export alone when the first, canceled while preparing, finishes preparing', async () => {
		const pauseForFilm = vi.fn();
		// Prepare: each export waits for Blender to prepare until it is let go
		const prepared: ((isOk: boolean) => void)[] = [];
		const studio = {
			project: createProject({ title: 'Film' }),
			$path: createState<string | null>('/tmp/Film.marble'),
			simulation: { $result: createState(null) },
			film: { prepareRender: () => new Promise<boolean>((resolve) => prepared.push(resolve)), $error: createState<string | null>(null), $preview: createState(null), live: { $pace: createState(null), pauseForFilm } }
		} as unknown as StudioCx;
		const exporter = new FilmExportCx(studio);
		const first = exporter.start();
		exporter.cancel();
		const second = exporter.start();
		expect(exporter.$job.get().phase).toBe('preparing');

		// Act
		prepared[0]?.(false);
		await first;

		// Assert: the second is still preparing, with the background frames still paused for it, and Cancel still reaches it
		expect(exporter.$job.get().phase).toBe('preparing');
		expect(pauseForFilm).not.toHaveBeenCalledWith(false);
		exporter.cancel();
		prepared[1]?.(true);
		await second;
		expect(exporter.$job.get().phase).toBe('canceled');
		expect(pauseForFilm).toHaveBeenLastCalledWith(false);
	});

	it('should offer the Repeat Range that is on, named so it never replaces the film', () => {
		const project = createProject({ title: 'Song' });
		const repeat = createState({ projectId: project.id, isOn: true, start: 4, end: 8 });
		const studio = {
			project,
			$path: createState<string | null>('/tmp/Song.marble'),
			$repeatRange: repeat,
			simulation: { $result: createState({ duration: 20 }) }
		} as unknown as StudioCx;
		const exporter = new FilmExportCx(studio);
		exporter.openSheet();
		expect(exporter.$settings.get()).toMatchObject({ range: { from: 4, to: 8 }, fileName: 'Song 4-8s.mp4' });
		exporter.chooseRange(null);
		expect(exporter.$settings.get()).toMatchObject({ range: null, fileName: 'Song.mp4' });
		repeat.set({ projectId: project.id, isOn: false, start: 4, end: 8 });
		exporter.openSheet();
		expect(exporter.$settings.get().range).toBeNull();
	});

	it('should give a stretch its own name in a location the person chose, so it never replaces their film', () => {
		const project = createProject({ title: 'Song' });
		const repeat = createState({ projectId: project.id, isOn: false, start: 4, end: 8 });
		const studio = { project, $path: createState<string | null>('/tmp/Song.marble'), $repeatRange: repeat, simulation: { $result: createState({ duration: 20 }) } } as unknown as StudioCx;
		const exporter = new FilmExportCx(studio);
		exporter.updateSettings({ fileName: 'Mine.mp4', chosenPath: '/Users/me/Desktop/Mine.mp4' });
		repeat.set({ projectId: project.id, isOn: true, start: 4, end: 8 });
		exporter.openSheet();
		expect(exporter.$settings.get()).toMatchObject({ range: { from: 4, to: 8 }, fileName: 'Mine 4-8s.mp4', chosenPath: '/Users/me/Desktop/Mine 4-8s.mp4' });
		exporter.chooseRange(null);
		expect(exporter.$settings.get()).toMatchObject({ range: null, fileName: 'Mine.mp4', chosenPath: '/Users/me/Desktop/Mine.mp4' });
	});
});
