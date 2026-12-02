import { commands, type PropertyChanges, type Wrote } from '@/environment';
import { parentPath } from './page-file';
import type { PageCx } from './PageCx';
import type { WorkspaceCx } from './WorkspaceCx';
import type { TUndo, WriteGateway } from './WriteGateway';

/**
 * What is inside a file, written in place: a page's typing, properties, relations, links and blocks moved to it, and
 * the text of any file, such as a database.yaml put back by ⌘Z. A page's text has the editor's own undo; a property or
 * a settings file's text records its step here.
 */
export class FileContent {
	// The last property change of each file, so the next one waits for it, see `setProperties`
	private readonly updates = new Map<string, Promise<unknown>>();

	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/**
	 * Writes a file made from `base`, the text `read` gave for it, `null` for a file this creates. A write that landed
	 * since, such as an agent's, merges with it; where both change the same lines Rust refuses, so nothing is
	 * overwritten. See `commands::write_text`.
	 */
	async write(path: string, content: string, base: string | null): Promise<void> {
		const { root } = this.workspace;
		await this.writes.run({
			send: () =>
				this.writes.sendText(path, base, (from) => commands.writeText(root, path, content, from)),
			refresh: { paths: [path] },
			// A database's or the workspace's settings, such as a view or a property; a page's text has the editor's undo
			undo:
				base != null && !this.workspace.isPage(path)
					? () => ({
							undo: () => this.write(path, base, content),
							redo: () => this.write(path, content, base),
							places: [parentPath(path)]
						})
					: undefined
		});
	}

	/**
	 * Writes the typing of an open page from `base`, the text its editor started from. A write that landed since
	 * merges with it, and where both change the same lines the typing wins and the answer is `replaced`. See
	 * `commands::save_page`. `isFrontmatterTyped` says the typing may have changed the frontmatter, as Markdown mode's
	 * can.
	 */
	async savePage(
		page: PageCx,
		content: string,
		base: string | null,
		isFrontmatterTyped: boolean
	): Promise<Wrote> {
		const { root, paths, tree } = this.workspace;
		// Typing during a rename of its page, such as right after Enter leaves a new page's title, goes to the new name
		const target = await paths.pathAfterMoves(page.path);
		const wrote = await this.writes.run({
			send: () =>
				this.writes.sendText(target, base, (from) =>
					commands.savePage(root, target, content, from)
				),
			refresh: { paths: [target], isTyping: true, by: page }
		});
		// Such as an icon or an order the sidebar shows
		if (base == null || isFrontmatterTyped) {
			tree.refreshSoon();
		}
		return wrote;
	}

	/**
	 * Changes properties of a page, a row's cell or a page's icon, through Rust, which rewrites only their lines,
	 * and resolves to the page's text after. `shown` holds the values the person saw, of which those changed go
	 * along, so a value an agent changed since to another one is refused rather than overwritten. The page's typing
	 * is written first, and changes of one page run one after another, so two quick edits, such as two picks in a
	 * date picker, never both start from the same text. See `commands::set_properties`. `by` is the open page asking,
	 * which takes the text answered rather than reading its file again.
	 */
	async setProperties(
		path: string,
		changes: PropertyChanges,
		shown: Record<string, unknown>,
		by: PageCx | null = null
	): Promise<string> {
		const seen = Object.fromEntries(
			[...Object.keys(changes.set ?? {}), ...(changes.remove ?? []), ...(changes.empty ?? [])].map(
				(name) => [name, shown[name] ?? null]
			)
		);
		// A rename of a property on one page is taken back by renaming it there again, which this can't say
		const isUndoable = (changes.rename ?? []).length === 0;
		const run = this.writes.run({
			after: (this.updates.get(path) ?? Promise.resolve()).catch(() => {}),
			flush: [path],
			drafts: [path],
			send: () => commands.setProperties(this.workspace.root, path, changes, seen),
			refresh: { paths: [path], by },
			undo: isUndoable ? () => this.propertiesUndo(path, changes, shown, seen) : undefined
		});
		this.updates.set(path, run);
		try {
			return await run;
		} finally {
			if (this.updates.get(path) === run) {
				this.updates.delete(path);
			}
		}
	}

	// Sets the values `seen` back, and `changes` again
	private propertiesUndo(
		path: string,
		changes: PropertyChanges,
		shown: Record<string, unknown>,
		seen: Record<string, unknown>
	): TUndo {
		const after = Object.fromEntries(
			Object.keys(seen).map((name) => [name, changes.set?.[name] ?? null])
		);
		// A property that was there without a value comes back empty, not removed
		const emptied = Object.keys(seen).filter((name) => name in shown && shown[name] == null);
		const before = {
			set: Object.fromEntries(Object.entries(seen).filter(([name]) => !emptied.includes(name))),
			empty: emptied
		};
		return {
			undo: () => this.setProperties(path, before, after),
			redo: () => this.setProperties(path, changes, shown),
			places: [path, this.workspace.places.databaseOfRow(path)]
		};
	}

	/**
	 * Links or unlinks two rows through a relation of `folder`'s database, or its reverse side. The link is
	 * written in the row that holds the relation, so open pages write their typing first and reload after.
	 */
	async linkRow(
		folder: string,
		path: string,
		property: string,
		target: string,
		linked: boolean
	): Promise<void> {
		await this.writes.run({
			flush: [path, target],
			drafts: [path, target],
			send: () =>
				commands.linkRow(this.workspace.root, {
					database: folder,
					path,
					property,
					target,
					linked
				}),
			refresh: { paths: [path, target] }
		});
	}

	/**
	 * Points every link in the page at `path` whose target is `value`'s at the page at `target`, written by its full
	 * path, `[[ideas/garden-plan]]`, for an ambiguous link the person picked a page for. The open page reloads.
	 */
	async pointLink(path: string, value: string, target: string): Promise<void> {
		await this.writes.flush([path]);
		const text = await this.workspace.read(path);
		const next = await commands.withLinkPointed(text, value, target);
		if (next !== text) {
			await this.write(path, next, text);
		}
	}

	/**
	 * Adds Markdown blocks to the end of a page, as Move to does, through the same write as typing. Resolves to how to
	 * take them out again, which refuses when the page changed since, and add them again, for the editor's undo and
	 * redo of the move.
	 */
	async appendBlocks(
		path: string,
		markdown: string
	): Promise<{ undo: () => Promise<void>; redo: () => Promise<void> }> {
		const { paths, tree } = this.workspace;
		const append = async (): Promise<() => Promise<void>> => {
			const target = await paths.pathAfterMoves(path);
			await this.writes.flush([target]);
			const before = await this.workspace.read(target);
			const after = await commands.withBlocksAppended(before, markdown);
			await this.write(target, after, before);
			return async () => {
				await this.writes.flush([target]);
				if ((await this.workspace.read(target)) !== after) {
					throw new Error(`${tree.pageTitle(target)} changed since, so the blocks stay there too.`);
				}
				await this.write(target, before, after);
			};
		};
		// How to take the blocks out while they are there; an undo that was refused leaves them, so a redo adds none
		let takeOut: (() => Promise<void>) | null = await append();
		return {
			undo: async () => {
				await takeOut?.();
				takeOut = null;
			},
			redo: async () => {
				takeOut ??= await append();
			}
		};
	}
}
