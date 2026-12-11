import type { Relocated } from '@/environment';
import { joinPath } from './page-file';

/**
 * Follows pages through the renames and moves made in this window, so what shows a page keeps showing it at its new
 * path: who a page is across its renames (`pageKey`), where a page asked for by an old path is now
 * (`pathAfterMoves`), and the paths moved from, which lists can still show a while. `PageFiles.relocate` drives it
 * through a move: `startMoving`, `startRelocating`, then `follow` for each move and `keepOld` once all are followed.
 */
export class PathFollower {
	// Pages and folders being renamed or moved, whose tabs stay while a refresh meanwhile no longer finds them
	private readonly moving = new Set<string>();
	// Renames and moves on their way in Rust, by the path moved, which saves of typing meanwhile wait for
	private readonly relocating = new Map<string, Promise<Relocated | null>>();
	// Pages renamed or moved in this window, from their old path to their new one, until a page is made at the old one
	private readonly movedTo = new Map<string, string>();
	// Who a page is across its renames in this window, see `pageKey`
	private readonly pageKeys = new Map<string, string>();
	private pageKeyCount = 0;
	private standInCount = 0;
	/*
	 * Paths pages were renamed or moved from, with the read of the file tree asked for last at the move: their typed
	 * title, `movedTo` and page key stay until a later read lists a file there again, see `forgetListed`
	 */
	private readonly oldPaths = new Map<string, number>();

	/**
	 * `isListed` says whether the file tree lists a file at a path, `pageOf` names a folder's page, which moves with it,
	 * as Rust names it (`FileEntry.companion`), and `clearTitle` drops the title typed for a path that is no longer old,
	 * see `WorkspaceCx.showTitle`
	 */
	constructor(
		private readonly isListed: (path: string) => boolean,
		private readonly pageOf: (folder: string) => string | null,
		private readonly clearTitle: (path: string) => void
	) {}

	/**
	 * Who the page at `path` is in this window, the same across its renames and moves in Kioku, so the view showing
	 * it keys on this rather than the path and keeps its editor, caret and typing as the title renames the file
	 */
	pageKey(path: string): string {
		let key = this.pageKeys.get(path);
		if (key == null) {
			key = `page-${++this.pageKeyCount}`;
			this.pageKeys.set(path, key);
		}
		return key;
	}

	/**
	 * The path the page at `path` has once the renames and moves on their way that take it along are done, also for
	 * a view that still names its old path a moment after one, so its reads and saves never ask for a file just moved
	 */
	async pathAfterMoves(path: string): Promise<string> {
		let current = path;
		for (const [moving, pending] of this.relocating) {
			if (this.isBelow(current, moving)) {
				const relocated = await pending;
				current = relocated == null ? current : movedPath(current, relocated.moves);
			}
		}
		return this.latestPath(current);
	}

	/** Where the page at `path` is after the renames and moves done in this window */
	latestPath(path: string): string {
		return this.movedTo.get(path) ?? path;
	}

	/** Where what is at `path` is after the renames and moves done in this window, also of a folder it is in */
	latestPathBelow(path: string): string {
		return movedPath(
			path,
			[...this.movedTo].map(([from, to]) => ({ from, to }))
		);
	}

	/** Whether `path` is a page or folder being renamed or moved, or below one */
	isMoving(path: string): boolean {
		for (const moving of this.moving) {
			if (path === moving || path.startsWith(`${moving}/`)) {
				return true;
			}
		}
		return false;
	}

	/** Counts `paths` as moving, see `isMoving`, until the returned function is called */
	startMoving(paths: readonly string[]): () => void {
		for (const path of paths) {
			this.moving.add(path);
		}
		return () => {
			for (const path of paths) {
				this.moving.delete(path);
			}
		};
	}

	/**
	 * Has `pathAfterMoves` wait for the move of `path` until the returned function is called with what it moved, or
	 * `null` for a move that failed
	 */
	startRelocating(path: string): (relocated: Relocated | null) => void {
		let settle = (_done: Relocated | null): void => {};
		this.relocating.set(path, new Promise((resolve) => (settle = resolve)));
		return (relocated) => {
			this.relocating.delete(path);
			settle(relocated);
		};
	}

	/**
	 * A path in `folder` standing in for a page about to be made, whose own path isn't known yet, so what shows the page
	 * before its file is there goes on showing it: from `arrive` on it leads to the page, as the old path of one moved
	 * does, and until then it is moving (`isMoving`) and `pathAfterMoves` waits for it.
	 */
	standIn(folder: string): TStandIn {
		const path = joinPath(folder, `${STAND_IN}${++this.standInCount}`);
		const settle = this.startRelocating(path);
		const stopMoving = this.startMoving([path]);
		return {
			path,
			arrive: (at) => {
				stopMoving();
				if (at == null) {
					settle(null);
					return;
				}
				this.follow(path, at);
				settle({ path: at, moves: [{ from: path, to: at }], rewritten: [] });
			}
		};
	}

	/**
	 * Follows one move of a page or folder: where it went, and who the pages below it are at their new paths. The old
	 * paths keep who they are too until every list shows the new ones, such as a database's rows before they are read
	 * again, so their rows stay; answers those old paths, `from` first, for `keepOld`.
	 */
	follow(from: string, to: string): string[] {
		// A page that takes its new path is no longer the one moved
		for (const [old, now] of this.movedTo) {
			if (now === from) {
				this.movedTo.set(old, to);
			}
		}
		this.movedTo.delete(to);
		this.movedTo.set(from, to);
		const old = [from];
		for (const [path, key] of [...this.pageKeys]) {
			if (this.isBelow(path, from)) {
				this.pageKeys.set(movedPath(path, [{ from, to }]), key);
				old.push(path);
			}
		}
		return old;
	}

	/**
	 * A title typed stays shown for its old path after the rename, `movedTo` leads from it and its page key stays,
	 * since a list can still show the old path a while, such as a database's rows until they are read again. They go
	 * once a read of the tree asked after the move lists a file there again (`forgetListed`), such as a page made
	 * there by an agent, or a page is made there here (`forget`). A path moved back to is no longer old. `read` is the
	 * read of the tree asked for last.
	 */
	keepOld(paths: readonly string[], movedTo: readonly string[], read: number): void {
		for (const path of this.oldPaths.keys()) {
			if (movedTo.some((to) => path === to || path.startsWith(`${to}/`))) {
				this.oldPaths.delete(path);
				// Its file's name is its title again, such as after ⌘Z took a rename back, not what was typed before
				this.clearTitle(path);
			}
		}
		for (const path of paths) {
			this.oldPaths.set(path, read);
		}
	}

	/** Forgets the old paths the tree lists again in `read`, a read asked for after their move, see `keepOld` */
	forgetListed(read: number): void {
		for (const [path, since] of this.oldPaths) {
			if (read > since && this.isListed(path)) {
				this.forget(path);
			}
		}
	}

	/** Forgets that a page was moved from `path`, such as for a page made there, which is a page of its own */
	forget(path: string): void {
		this.oldPaths.delete(path);
		this.clearTitle(path);
		this.movedTo.delete(path);
		this.pageKeys.delete(path);
	}

	// Whether `path` is `folder`, below it, or its page beside it, which moves with it
	private isBelow(path: string, folder: string): boolean {
		return path === folder || path.startsWith(`${folder}/`) || path === this.pageOf(folder);
	}
}

/** A path standing in for a page about to be made, see `PathFollower.standIn` */
export interface TStandIn {
	path: string;
	/** The page is at `path` now, or `null` for one that couldn't be made */
	arrive: (path: string | null) => void;
}

// How the name of a stand-in starts, which no page's does, as it has no `.md`
const STAND_IN = 'new:';

/** Where `path` is after `moves`, each moving a page or folder with what is below it */
export function movedPath(path: string, moves: readonly { from: string; to: string }[]): string {
	for (const { from, to } of moves) {
		if (path === from) {
			return to;
		}
		if (path.startsWith(`${from}/`)) {
			return to + path.slice(from.length);
		}
	}
	return path;
}
