import { describe, expect, it, vi } from 'vitest';
import type { Relocated } from '@/environment';
import { PathFollower } from './PathFollower';

/** A follower over a tree listing `listed`, recording the paths whose typed title it drops */
function follower(listed: Set<string> = new Set()): { paths: PathFollower; cleared: string[] } {
	const cleared: string[] = [];
	const paths = new PathFollower(
		(path) => listed.has(path),
		// A folder's page as Rust names it, for paths without an extension
		(folder) => (folder.includes('.') ? null : `${folder}.md`),
		(path) => cleared.push(path)
	);
	return { paths, cleared };
}

/** Follows `moves` the way `PageFiles.relocate` does, at the tree's read `read` */
function move(paths: PathFollower, moves: { from: string; to: string }[], read = 1): void {
	const old = moves.flatMap(({ from, to }) => paths.follow(from, to));
	paths.keepOld(
		old,
		moves.map(({ to }) => to),
		read
	);
}

describe('PathFollower class', () => {
	it('should keep who a page is across its rename, at its new path and its old one', () => {
		// Prepare
		const { paths } = follower();
		const key = paths.pageKey('Ideas.md');

		// Act
		move(paths, [{ from: 'Ideas.md', to: 'Garden plan.md' }]);

		// Assert
		expect(paths.pageKey('Garden plan.md')).toBe(key);
		expect(paths.pageKey('Ideas.md')).toBe(key);
		expect(paths.latestPath('Ideas.md')).toBe('Garden plan.md');
	});

	it('should lead from a page’s stand-in to it and through its renames, once it is made', async () => {
		const { paths } = follower();
		const standIn = paths.standIn('Books');
		const key = paths.pageKey(standIn.path);
		const waiting = paths.pathAfterMoves(standIn.path);
		expect(paths.isMoving(standIn.path)).toBe(true);

		standIn.arrive('Books/untitled.md');
		expect(await waiting).toBe('Books/untitled.md');
		expect(paths.isMoving(standIn.path)).toBe(false);
		move(paths, [{ from: 'Books/untitled.md', to: 'Books/dune.md' }]);

		expect(paths.latestPath(standIn.path)).toBe('Books/dune.md');
		expect(paths.pageKey('Books/dune.md')).toBe(key);
	});

	it('should keep who the pages below a moved folder are', () => {
		const { paths } = follower();
		const key = paths.pageKey('Trip/Packing.md');

		move(paths, [
			{ from: 'Trip.md', to: 'Archive/Trip.md' },
			{ from: 'Trip', to: 'Archive/Trip' }
		]);

		expect(paths.pageKey('Archive/Trip/Packing.md')).toBe(key);
	});

	it('should lead from what was in a folder to where it is, until the folder is back', () => {
		const { paths } = follower();
		const there = { from: 'trip', to: 'archive/trip' };

		move(paths, [there]);
		const moved = paths.latestPathBelow('trip/stops');
		move(paths, [{ from: there.to, to: there.from }]);

		expect(moved).toBe('archive/trip/stops');
		expect(paths.latestPathBelow('trip/stops')).toBe('trip/stops');
		expect(paths.latestPathBelow('archive/trip/stops')).toBe('trip/stops');
	});

	it('should follow a page renamed twice from its first path', () => {
		const { paths } = follower();

		move(paths, [{ from: 'A.md', to: 'B.md' }]);
		move(paths, [{ from: 'B.md', to: 'C.md' }]);

		expect(paths.latestPath('A.md')).toBe('C.md');
		expect(paths.latestPath('B.md')).toBe('C.md');
	});

	it('should forget an old path once a read asked after the move lists a file there again', () => {
		// Prepare
		const listed = new Set(['Ideas.md']);
		const { paths, cleared } = follower(listed);
		const key = paths.pageKey('Ideas.md');
		move(paths, [{ from: 'Ideas.md', to: 'Garden plan.md' }], 3);

		// Act: the read the move was made at still lists the old file
		paths.forgetListed(3);
		const keptKey = paths.pageKey('Ideas.md');
		paths.forgetListed(4);

		// Assert
		expect(keptKey).toBe(key);
		expect(paths.pageKey('Ideas.md')).not.toBe(key);
		expect(paths.latestPath('Ideas.md')).toBe('Ideas.md');
		expect(cleared).toEqual(['Ideas.md']);
	});

	it('should drop the typed title of a path moved back to', () => {
		const { paths, cleared } = follower();

		move(paths, [{ from: 'A.md', to: 'B.md' }]);
		move(paths, [{ from: 'B.md', to: 'A.md' }]);

		expect(cleared).toEqual(['A.md']);
		expect(paths.latestPath('B.md')).toBe('A.md');
	});

	it('should answer where a page goes once a move on its way lands, and its path when the move fails', async () => {
		// Prepare
		const { paths } = follower();
		const relocated: Relocated = {
			path: 'Archive/Trip',
			moves: [
				{ from: 'Trip', to: 'Archive/Trip' },
				{ from: 'Trip.md', to: 'Archive/Trip.md' }
			],
			rewritten: []
		};
		const onAnswer = vi.fn();

		// Act
		const settle = paths.startRelocating('Trip');
		const moved = paths.pathAfterMoves('Trip/Packing.md').then(onAnswer);
		await Promise.resolve();
		const isWaiting = onAnswer.mock.calls.length === 0;
		settle(relocated);
		await moved;
		const failed = paths.startRelocating('Notes.md');
		const stays = paths.pathAfterMoves('Notes.md');
		failed(null);

		// Assert
		expect(isWaiting).toBe(true);
		expect(onAnswer).toHaveBeenCalledWith('Archive/Trip/Packing.md');
		expect(await stays).toBe('Notes.md');
	});

	it('should count what is below a page or folder as moving until the move stops', () => {
		const { paths } = follower();

		const stop = paths.startMoving(['Trip.md', 'Trip']);
		const whileMoving = paths.isMoving('Trip/Packing.md');
		stop();

		expect(whileMoving).toBe(true);
		expect(paths.isMoving('Trip/Packing.md')).toBe(false);
		expect(paths.isMoving('Trips.md')).toBe(false);
	});
});
