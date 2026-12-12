import { tellError } from '@/components';
import {
	commands,
	type Listed,
	type Relocated,
	type TitleInput,
	type TrashItem
} from '@/environment';
import { isoDay } from '@/lib';
import { baseName, parentPath } from './page-file';
import type { TShownMove } from './tree';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

/**
 * A place in the sidebar: `folder`, `''` for the top level, at `index` among `others`, the names of the rest of the
 * folder as the sidebar shows them, or `null` after the pages the folder lists, as for a page dropped onto another
 */
export interface TPlace {
	folder: string;
	others: string[];
	index: number | null;
}

/**
 * Pages, databases and folders as files: renamed, moved, placed in the sidebar, duplicated, deleted and brought back
 * from Trash, each one step for ⌘Z. A rename or move is one Rust op that takes along what belongs to the page and
 * points what names it at its new place (`relocate`), and the tabs, the peek and the open pages follow it.
 */
export class PageFiles {
	// The last rename asked for, which the next one waits for, see `rename`
	private renaming: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/**
	 * Gives a page or database a new title and returns its path then: Rust writes `title:` and renames the file to the
	 * slug of the title's words, `untitled` for an empty one, with every link that named it (`commands.retitlePage`).
	 * The title keeps every character typed; only the file name drops what a slug can't hold. A string is text typed
	 * in a plain field, which a mention or link in it doesn't start. Renames go one after another, and each renames
	 * the page where the ones before left it: a title left again while its last rename is on its way, such as a date
	 * picked and then deleted, names the page where it was. With `seen`, the title the caller last saw, as an undo has,
	 * a title changed since, such as by an agent, is left as it is and the rename refused.
	 */
	rename(path: string, next: string | TitleInput, seen?: TitleInput): Promise<string> {
		const { root, tree, openPages, places, paths } = this.workspace;
		const title: TitleInput = typeof next === 'string' ? { text: next } : next;
		// The title as `title:` held it, its mentions and links included, for the Undo
		const before: TitleInput = { written: tree.writtenTitleOf(path) };
		const run = this.renaming
			.catch(() => undefined)
			.then(async () => {
				const from = await paths.pathAfterMoves(path);
				return this.relocate(from, async () => {
					// A new page's first read can still be on its way when its title is typed at once, and would find it
					// moved
					await openPages.readsBelow(from);
					const relocated = await commands.retitlePage(root, from, title, seen ?? null);
					const shown =
						'text' in title && title.text != null
							? title.text.trim()
							: await commands.shownTitle(root, relocated.path, title, isoDay(new Date()));
					tree.knowTitle(relocated.path, shown);
					// Its file holds the new title now, so an open page reads it again, keeping what is typed
					return { ...relocated, rewritten: [...relocated.rewritten, relocated.path] };
				});
			});
		this.renaming = run;
		// Where the page is now, followed through the undo and redo
		let current = run;
		this.writes.record(run, {
			// Each only while the title is the one the other left, so neither overwrites a later one
			undo: async () =>
				(current = Promise.resolve(await this.rename(await current, before, title))),
			redo: async () =>
				(current = Promise.resolve(await this.rename(await current, title, before))),
			places: [path, places.holderOf(path)],
			isFollowed: true
		});
		return run;
	}

	/** Gives a database whose title was typed into its file the name the title gets, and returns its path then */
	nameByTitle(path: string): Promise<string> {
		return this.relocate(path, () => commands.nameByTitle(this.workspace.root, path));
	}

	/**
	 * Moves a page or database into `folder`, `''` for the top level, and returns its new path: its own name, with
	 * `-2` added when that is taken there
	 */
	async move(path: string, folder: string): Promise<string> {
		const { paths, places } = this.workspace;
		// What asked, such as the Move dialog, may name the page where it was before a rename or move still on its way,
		// such as an Undo of the last move
		const from = await paths.pathAfterMoves(path);
		if (parentPath(from) === folder) {
			return from;
		}
		const run = this.moveNow(from, folder);
		// Where the page is now, followed through the undo, which puts it back under its old name, and the redo
		let current = run;
		this.writes.record(run, {
			undo: async () => (current = Promise.resolve(await this.renameTo(await current, from))),
			redo: async () => (current = Promise.resolve(await this.moveNow(await current, folder))),
			places: [from, places.holderOf(from), places.placeOf(folder)],
			isFollowed: true
		});
		return run;
	}

	private moveNow(path: string, folder: string): Promise<string> {
		return this.relocate(path, () => commands.movePath(this.workspace.root, path, folder), {
			folder,
			index: null
		});
	}

	/**
	 * Puts a page, folder or database dragged in the sidebar at `to` and returns its new path, as one step for ⌘Z,
	 * which puts it back at `from`, where it was, under its old name. The folder's page keeps the order
	 * (`commands.placePath`), changing only the lines the place needs, so the undo leaves both parents as they were.
	 */
	place(path: string, to: TPlace, from: TPlace): Promise<string> {
		const { places } = this.workspace;
		const run = this.placeNow(path, to);
		// Where the page is now, followed through the undo and redo
		let current = run;
		this.writes.record(run, {
			undo: async () => {
				const back = await this.placeNow(await current, from);
				current = Promise.resolve(back === path ? back : await this.renameTo(back, path));
			},
			redo: async () => (current = Promise.resolve(await this.placeNow(await current, to))),
			places: [path, places.holderOf(path), places.placeOf(to.folder)],
			isFollowed: true
		});
		return run;
	}

	// The page whose subpages the folder holds keeps the order, its typing written first by `relocate`, with every
	// open page's
	private placeNow(path: string, to: TPlace): Promise<string> {
		const { root } = this.workspace;
		return this.relocate(
			path,
			() => commands.placePath(root, path, to.folder, to.others, to.index),
			{ folder: to.folder, index: to.index }
		);
	}

	// Renames or moves a page or folder to the path `to`, such as back to where it was, and returns its new path
	private renameTo(path: string, to: string): Promise<string> {
		const folder = parentPath(to);
		const shown = folder === parentPath(path) ? undefined : { folder, index: null };
		return this.relocate(path, () => commands.renamePath(this.workspace.root, path, to), shown);
	}

	/**
	 * A copy of a page with its subpages and files, or of a database with its views, rows, files and templates, next
	 * to it, named like it with `-2`, in one op (`commands.duplicatePath`). It opens in the current tab unless
	 * `isOpened` is false, as for a row duplicated from its view, which shows it in place. ⌘Z moves the copy to Trash,
	 * and ⌘⇧Z brings it back.
	 */
	duplicate(path: string, isOpened = true): Promise<string> {
		const { root, tabs, paths, places } = this.workspace;
		const run = (async () => {
			const next = await this.writes.run({
				flush: [path],
				send: () => commands.duplicatePath(root, path),
				refresh: (copy) => ({ paths: [copy], isTreeChanged: true })
			});
			if (isOpened) {
				tabs.open(next);
			}
			return next;
		})();
		let restore: (() => Promise<void>) | null = null;
		this.writes.record(run, {
			undo: async () => {
				restore = await this.removeWhole(await paths.pathAfterMoves(await run));
			},
			redo: async () => {
				const back = restore;
				restore = null;
				await back?.();
			},
			places: [path, places.holderOf(path)],
			isFollowed: true
		});
		return run;
	}

	/**
	 * Deletes a page or folder and returns a function that puts it back as it was, for an Undo right after.
	 * Until a version is saved, the delete can also be reverted in Changes.
	 */
	remove(path: string): Promise<() => Promise<void>> {
		const run = this.removeNow(path);
		// Recorded as asked for, so ⌘Z pressed while the delete is on its way brings the page back once it is gone
		let restore = run.catch(() => null);
		this.writes.record(run, {
			undo: async () => {
				await (
					await restore
				)?.();
			},
			redo: async () => {
				restore = Promise.resolve(await this.removeNow(path));
			},
			places: [path, this.workspace.places.holderOf(path)],
			isFollowed: true
		});
		return run;
	}

	/**
	 * Deletes a page with its folder of subpages and images, or a database with the page of its name, as Move to
	 * Trash does, and returns a function that puts them back
	 */
	async removeWhole(path: string): Promise<() => Promise<void>> {
		const companion = this.workspace.tree.entry(path)?.companion;
		const restores = [await this.removeNow(path)];
		if (companion != null && this.workspace.tree.has(companion)) {
			restores.push(await this.removeNow(companion));
		}
		return async () => {
			for (const restore of restores) {
				await restore();
			}
		};
	}

	private async removeNow(path: string): Promise<() => Promise<void>> {
		const { root, tabs } = this.workspace;
		await this.writes.flush([path]);
		const open = tabs.$path.get();
		const wasOpen = open != null && (open === path || open.startsWith(`${path}/`));
		// The files Undo brings back are those Rust deleted, also one an agent added since the tree was read
		let below: string[];
		let isTaken = false;
		try {
			const removed = await commands.removePath(root, path);
			this.workspace.tree.take(removed.tree);
			isTaken = true;
			below = removed.files;
		} finally {
			// Closes the tabs on what is gone, whose pages have nothing to read, also after a delete that stopped
			// halfway, whose files gone are in Changes and which the list is read again for
			await this.writes.refresh([path], {
				isTreeTaken: isTaken,
				isTreeChanged: true,
				reload: []
			});
		}

		const restore = async (): Promise<void> => {
			// Each file comes back byte for byte as it was deleted, from the trust record, with who made what. A file
			// made again meanwhile stays as it is, and the others still come back.
			const back = await this.writes.run({
				send: () =>
					commands.bringBack(root, below).then(
						(brought) => {
							this.workspace.tree.take(brought.tree);
							return brought;
						},
						(error: unknown) => {
							tellError("Couldn't undo the delete", error);
							return null;
						}
					),
				// The answer says how the list changed; after a failure it is read again
				refresh: (brought) => ({ paths: below, isTreeTaken: brought != null, isTreeChanged: true })
			});
			const missing = below.filter((file) => !this.workspace.tree.has(file));
			if (back != null && missing.length > 0) {
				const names = missing.length === 1 ? baseName(missing[0] ?? '') : `${missing.length} files`;
				tellError(
					"Couldn't put back every file",
					`${names} didn't come back, since a version was saved after the delete.`
				);
			}
			// Back in the tab left empty, or in a new one
			if (wasOpen && open != null) {
				tabs.open(open, tabs.$path.get() == null ? 'current-tab' : 'new-tab');
			}
		};
		return restore;
	}

	/**
	 * Brings back a page or database from Trash and opens it, as Notion does. Answers where it went: the top level
	 * when the folder it was in is gone.
	 */
	async restoreFromTrash(item: TrashItem): Promise<{ path: string; isMoved: boolean }> {
		const { root, tabs } = this.workspace;
		const restored = await this.writes.run({
			send: async () => {
				const done = await commands.restoreFromTrash(root, item.path, item.version);
				this.workspace.tree.take(done.tree);
				return done;
			},
			refresh: (done) => ({ paths: [done.path], isTreeTaken: true })
		});
		tabs.open(restored.path, tabs.$path.get() == null ? 'current-tab' : 'new-tab');
		return restored;
	}

	/**
	 * Renames or moves a page or folder through one Rust op, which takes along what belongs to it (a page's folder of
	 * subpages and images, a folder's page, a database's templates) and points links, images, database names,
	 * template settings and favorites at the new place, see `pages::rename`. Here the typing of every open page is
	 * written first, the tabs and the peek follow, and the open pages it moved or rewrote reload. `moving` are the
	 * pages or folders `send` moves, several for Discard all, which takes back several renames in one op.
	 *
	 * A move into another folder or to another place, `shown`, shows there in the sidebar at once (`FileTree.showMove`)
	 * and keeps its old path until Rust's answer, which the tree then takes in the same moment; a move that fails shows
	 * back where it was, and its caller tells why. So every move, a drag, Move to and their ⌘Z, shows the same way.
	 */
	async relocate(
		moving: string | readonly string[],
		send: () => Promise<Listed<Relocated>>,
		shown?: TShownMove
	): Promise<string> {
		const { paths, tree, tabs, openPages, content, repeats } = this.workspace;
		const moved = typeof moving === 'string' ? [moving] : moving;
		const stopShowing =
			shown != null && typeof moving === 'string' ? tree.showMove(moving, shown) : () => {};
		const stopMoving = paths.startMoving(
			moved.flatMap((path) => [path, tree.entry(path)?.companion ?? path])
		);
		let relocated: Listed<Relocated> | null = null;
		let settle = (_done: Relocated | null): void => {};
		try {
			// Every open page's typing first, not only the moved pages': the move rewrites links and views in pages that
			// name it, as they are on disk, so a link just typed and not written yet would keep the old name
			await this.writes.flush(['']);
			// So would a value set just before, such as right after a new row's name, find its page gone
			await content.propertiesWritten();
			// The open page keeps its editor while its file moves, so typing goes on there. Its saves meanwhile wait for
			// the move and go to the new path, see `FileContent.savePage`.
			const settles = moved.map((path) => paths.startRelocating(path));
			settle = (done) => {
				for (const each of settles) {
					each(done);
				}
			};
			relocated = await send();
		} finally {
			settle(relocated);
			if (relocated == null) {
				stopMoving();
				stopShowing();
			}
		}
		// A renamed template keeps repeating under its new name
		const isTemplate = (path: string): boolean => tree.entry(path)?.templateOf != null;
		const wasTemplate = relocated.moves.some(({ from }) => isTemplate(from));
		// Listed while the old paths still count as moving, so their tabs stay until they follow
		stopShowing();
		tree.take(relocated.tree, relocated.moves);
		const old: string[] = [];
		for (const { from, to } of relocated.moves) {
			old.push(...paths.follow(from, to));
			tabs.followRename(from, to);
			this.workspace.followRenameInPeek(from, to);
		}
		openPages.follow(relocated.moves);
		paths.keepOld(
			old,
			relocated.moves.map((move) => move.to),
			tree.lastAsked
		);
		stopMoving();
		// The pages that moved read their files again too: a move rewrites what they name by path, such as a database
		// inside them
		await this.writes.refresh(
			[...new Set([...relocated.moves.map((move) => move.to), ...relocated.rewritten])],
			{ isTreeTaken: true }
		);
		// A rename changes more names than the pages moved: titles that link a renamed page, and favorites. A place
		// within its folder moves nothing, and its answer places it.
		if (relocated.moves.length > 0) {
			tree.refreshNamesSoon();
		}
		if (wasTemplate || relocated.moves.some(({ to }) => isTemplate(to))) {
			await repeats.run();
		}
		return relocated.path;
	}
}
