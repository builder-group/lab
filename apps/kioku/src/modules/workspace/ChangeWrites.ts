import {
	commands,
	type Discarded,
	type DiscardedFile,
	type Listed,
	type Relocated,
	type Relocations,
	type ReviewedChange
} from '@/environment';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

/**
 * What takes changes back from Changes, review and history: a revert or discard of a file's change, of some of its
 * parts or of all changes, the undo of a discard, and an older version written as the person's edit. Each refuses
 * when the file is no longer as the person saw it (`seen`). None records a ⌘Z step: source control records each
 * action as a whole, with its toast.
 */
export class ChangeWrites {
	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/**
	 * Puts a changed file back to its last version, the person's edits and agents' alike, while it is still `seen`.
	 * See `commands::revert_change`.
	 */
	revert(path: string, seen: string | null): Promise<Discarded> {
		return this.writes.run({
			// Typing still waiting to save would otherwise land after the revert
			flush: [path],
			// Byte for byte, so images and PDFs come back intact too
			send: () => commands.revertChange(this.workspace.root, path, seen),
			refresh: { paths: [path], isTreeChanged: true }
		});
	}

	/**
	 * Discards a file's change: in a file agents wrote, only the agents' change, keeping the person's edits; in one
	 * only the person changed, all of it. Only while the file is still `seen`. See `commands::discard_change`.
	 */
	discard(path: string, seen: string | null): Promise<Discarded> {
		return this.writes.run({
			flush: [path],
			send: () => commands.discardChange(this.workspace.root, path, seen),
			refresh: { paths: [path], isTreeChanged: true }
		});
	}

	/**
	 * Discards the rename or move of the page at `path` from `from`, its path in the last version, while it is still
	 * `seen`: one op renames it back with the links the rename changed and puts its text back, see
	 * `commands::discard_rename`. The tabs follow it as after any rename.
	 */
	async discardRename(path: string, from: string, seen: string | null): Promise<Discarded> {
		let discarded: Discarded | null = null;
		await this.workspace.pages.relocate(path, async () => {
			const done = await commands.discardRename(this.workspace.root, path, from, seen);
			discarded = done.discarded;
			return { ...done.relocated, tree: done.tree };
		});
		// The page's text went back too
		await this.writes.refresh([from]);
		return discarded ?? { kind: 'tangled' };
	}

	/**
	 * Discards every change of `changes` as the review showed them, in one op, see `commands::discard_all`. The tabs
	 * follow the renames it takes back, and open pages it changed reload. Answers what it changed, in order, for
	 * `undoDiscardAll`.
	 */
	async discardAll(changes: ReviewedChange[]): Promise<DiscardedFile[]> {
		let files: DiscardedFile[] = [];
		const renamed = changes.flatMap((change) => (change.from != null ? [change.path] : []));
		await this.workspace.pages.relocate(renamed, async () => {
			const done = await commands.discardAll(this.workspace.root, changes);
			files = done.files;
			return relocatedBy(done.relocations);
		});
		return files;
	}

	/**
	 * Puts back what `discardAll` changed, `files` as it answered, in one op: each file as it was, with who made its
	 * change, and each rename done again. See `commands::undo_discard_all`.
	 */
	async undoDiscardAll(files: DiscardedFile[]): Promise<void> {
		const renamed = files.flatMap((file) => (file.renamed != null ? [file.path] : []));
		await this.workspace.pages.relocate(renamed, async () =>
			relocatedBy(await commands.undoDiscardAll(this.workspace.root, files))
		);
	}

	/**
	 * Puts back what a discard overwrote, `kept` as it answered, while the file is still `seen`, what the discard
	 * left. For a rename discarded, `to` is the path it had, which the page is renamed to again first, and the tabs
	 * follow it. See `commands::undo_discard`.
	 */
	async undoDiscard(
		path: string,
		kept: string,
		seen: string | null,
		to: string | null = null
	): Promise<void> {
		const { root, pages } = this.workspace;
		if (to != null) {
			await pages.relocate(path, async () =>
				relocatedBy(await commands.undoDiscard(root, path, kept, seen, to))
			);
			return;
		}
		await this.writes.run({
			flush: [path],
			send: () => commands.undoDiscard(root, path, kept, seen, null),
			refresh: { paths: [path], isTreeChanged: true }
		});
	}

	/**
	 * Discards some of a file's parts by id, as `change_parts` split them from `seen`, the file's blob then. See
	 * `commands::discard_parts`.
	 */
	async discardParts(path: string, seen: string, ids: string[]): Promise<void> {
		await this.writes.flush([path]);
		try {
			await commands.discardParts(this.workspace.root, path, seen, ids);
		} finally {
			// Also when refused, so the review shows the file as it is now
			await this.writes.refresh([path], { isTreeChanged: true });
		}
	}

	/**
	 * Writes an older version's `content` as the person's edit of the file at `path`, from `base`, the text the caller
	 * last saw, and returns its path then: a page whose title was another in the version gets its name back with it,
	 * as by a rename, see `commands::restore_text`
	 */
	async restore(path: string, content: string, base: string): Promise<string> {
		const { root, pages, paths, tree, content: files } = this.workspace;
		const from = await paths.pathAfterMoves(path);
		if (tree.isPage(from)) {
			return pages.relocate(from, () => commands.restoreText(root, from, content, base));
		}
		await files.write(from, content, base);
		return from;
	}
}

/**
 * What a Discard's Undo or Discard all did as one relocation, for `PageFiles.relocate`: the renames it moved, and as
 * rewritten every file it changed, so the open pages of each read it again, and how the file list changed
 */
function relocatedBy(relocations: Relocations): Listed<Relocated> {
	return {
		path: relocations.moves[0]?.to ?? '',
		moves: relocations.moves,
		rewritten: [...new Set([...relocations.rewritten, ...relocations.paths])],
		tree: relocations.tree
	};
}
