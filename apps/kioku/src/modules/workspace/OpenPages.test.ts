import { describe, expect, it, vi } from 'vitest';
import { OpenPages } from './OpenPages';
import type { PageCx } from './PageCx';

/** A stand-in for an open page at `path`: what `OpenPages` calls on one */
function openPage(path: string): PageCx {
	const page = {
		path,
		flush: vi.fn(() => Promise.resolve()),
		reload: vi.fn(),
		follow: vi.fn()
	};
	return page as unknown as PageCx;
}

describe('OpenPages class', () => {
	it('should write the typing of the pages at or below a path, and wait for those just closed there', async () => {
		// Prepare
		const pages = new OpenPages();
		const trip = openPage('Trip.md');
		const packing = openPage('Trip/Packing.md');
		const ideas = openPage('Ideas.md');
		const closed = openPage('Trip/Route.md');
		for (const page of [trip, packing, ideas]) {
			pages.add(page);
		}
		let finishClosing = (): void => {};
		const leave = pages.add(closed);
		leave(new Promise<void>((resolve) => (finishClosing = resolve)));
		const isDone = vi.fn();

		// Act
		const flushing = pages.flushBelow('Trip').then(isDone);
		await Promise.resolve();
		const isDoneBeforeClose = isDone.mock.calls.length > 0;
		finishClosing();
		await flushing;

		// Assert
		expect(isDoneBeforeClose).toBe(false);
		expect(packing.flush).toHaveBeenCalled();
		expect(trip.flush).not.toHaveBeenCalled();
		expect(ideas.flush).not.toHaveBeenCalled();
	});

	it('should reload the pages a write changed, but not the one whose write it was', () => {
		const pages = new OpenPages();
		const trip = openPage('Trip.md');
		const packing = openPage('Trip/Packing.md');
		const ideas = openPage('Ideas.md');
		for (const page of [trip, packing, ideas]) {
			pages.add(page);
		}

		pages.reload(['Trip'], packing);
		pages.reload(['Ideas.md']);

		expect(trip.reload).not.toHaveBeenCalled();
		expect(packing.reload).not.toHaveBeenCalled();
		expect(ideas.reload).toHaveBeenCalledOnce();
	});

	it('should move the open pages a move takes along to their new paths', () => {
		const pages = new OpenPages();
		const packing = openPage('Trip/Packing.md');
		const ideas = openPage('Ideas.md');
		pages.add(packing);
		pages.add(ideas);

		pages.follow([{ from: 'Trip', to: 'Archive/Trip' }]);

		expect(packing.follow).toHaveBeenCalledWith('Archive/Trip/Packing.md');
		expect(ideas.follow).not.toHaveBeenCalled();
	});
});
