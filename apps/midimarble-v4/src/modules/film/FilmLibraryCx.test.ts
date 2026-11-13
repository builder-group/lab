import { createState } from 'feature-state';
import { Ok } from 'tuple-result';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { library } from '@/modules/library';
import type { TLibraryItem } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { FilmLibraryCx } from './FilmLibraryCx';

afterEach(() => vi.restoreAllMocks());

describe('FilmLibraryCx class', () => {
	it("should show the open project's items when the last project's slow listing arrives after", async () => {
		// Prepare: A's listing waits until it is let go, B's answers at once
		const $path = createState<string | null>('/tmp/A.marble');
		const cx = new FilmLibraryCx({ $path } as unknown as StudioCx);
		let listedA: () => void = () => undefined;
		const item = (id: string): TLibraryItem => ({ id }) as unknown as TLibraryItem;
		vi.spyOn(library, 'isAvailable').mockReturnValue(true);
		vi.spyOn(library, 'listPacks').mockResolvedValue(Ok([]));
		vi.spyOn(library, 'listBundledPacks').mockResolvedValue(Ok([]));
		vi.spyOn(library, 'list').mockImplementation(async (packagePath) => {
			if (packagePath === '/tmp/A.marble') await new Promise<void>((resolve) => (listedA = resolve));
			return Ok([item(packagePath)]);
		});
		const first = cx.refresh();
		await vi.waitFor(() => expect(library.list).toHaveBeenCalledTimes(1));

		// Act
		$path.set('/tmp/B.marble');
		await cx.refresh();
		listedA();
		await first;

		// Assert
		expect(cx.$projectItems.get().map((entry) => entry.id)).toEqual(['/tmp/B.marble']);
		expect(cx.$status.get()).toBe('ready');
	});
});
