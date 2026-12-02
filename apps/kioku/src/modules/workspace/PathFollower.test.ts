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

	it('should keep who the pages below a moved folder are', () => {
		const { paths } = follower();
		const key = paths.pageKey('Trip/Packing.md');

		move(paths, [
			{ from: 'Trip.md', to: 'Archive/Trip.md' },
			{ from: 'Trip', to: 'Archive/Trip' }
		]);

		expect(paths.pageKey('Archive/Trip/Packing.md')).toBe(key);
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

	it('should lead a path the tree lists not yet back to the one it lists, until it lists the new one', () => {
		// Prepare
		const listed = new Set(['Trip.md', 'Trip/Packing.md']);
		const { paths } = follower(listed);

		// Act
		move(paths, [{ from: 'Trip', to: 'Trips' }]);
		move(paths, [{ from: 'Trips', to: 'Archive/Trips' }]);
		const before = paths.listedPath('Archive/Trips/Packing.md');
		listed.add('Archive/Trips/Packing.md');
		listed.add('Archive/Trips');
		paths.forgetListed(2);

		// Assert
		expect(before).toBe('Trip/Packing.md');
		expect(paths.listedPath('Archive/Trips/Packing.md')).toBe('Archive/Trips/Packing.md');
		expect(paths.listedPath('Notes.md')).toBe('Notes.md');
	});
});
