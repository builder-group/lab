import {
	commands,
	type BlockRun,
	type BlockSpan,
	type EmbedTarget,
	type Shown,
	type ViewBlockChange
} from '@/environment';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

/**
 * What refers to a block, written by Rust (`pages::blocks`): an anchor for a link to it, a synced block, its unsync and
 * deletion, blocks moved with their anchors, and a view an embed shows, changed in its original. A block's place comes
 * from the page's editor as a span in the page's text without its frontmatter, `TBlockPlace`; the page's typing is
 * written first, and the file on disk must hold that text, so the span names the block the person sees.
 *
 * A change that writes more than an anchor answers a `TPageChange` (`changePage`): the page's text after it, which the
 * page's editor takes as one step of its history rather than reading the page again, and how that step takes back and
 * does again what changed in the other pages.
 */
export class BlockReferences {
	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/** Gives the block at `at` of the page `path` an anchor, or answers the one it has, see `commands::anchor_block` */
	async anchor(path: string, at: TPlaces): Promise<string> {
		const { base, spans } = await this.based(path, at);
		const [block] = spans as [BlockSpan];
		return this.writes.run({
			send: () => commands.anchorBlock(this.workspace.root, path, block, base),
			refresh: { paths: [path] }
		});
	}

	/** Wraps the sibling blocks from `first` to `last` in a synced block */
	async sync(path: string, blocks: TPlaces): Promise<TPageChange> {
		const { base, spans } = await this.based(path, blocks);
		const [from, to] = spans as [BlockSpan, BlockSpan];
		return this.changePage(path, [], async () => {
			await commands.syncBlocks(this.workspace.root, path, from, to, base);
			return [path];
		});
	}

	/** Stops syncing the embed or synced block at `at`, see `commands::unsync_block` */
	async unsync(path: string, at: TPlaces, anchor: string | null): Promise<TPageChange> {
		const { base, spans } = await this.based(path, at);
		const [block] = spans as [BlockSpan];
		const showing = anchor != null ? await this.shownIn(path, anchor) : [];
		return this.changePage(path, showing, () =>
			commands.unsyncBlock(this.workspace.root, path, block, base)
		);
	}

	/** Deletes the synced block at `at`, writing its blocks in place of every copy first, Delete and unsync copies */
	async deleteOriginal(path: string, at: TPlaces, anchor: string): Promise<TPageChange> {
		const { base, spans } = await this.based(path, at);
		const [block] = spans as [BlockSpan];
		const showing = await this.shownIn(path, anchor);
		return this.changePage(path, showing, () =>
			commands.deleteOriginal(this.workspace.root, path, block, true, base)
		);
	}

	/**
	 * Moves runs of sibling blocks of the page `path`, `runs` the places of each one's first and last block in pairs,
	 * to the end of the page `to`, with their anchors, pointing every link and embed naming one at `to`, as Move to
	 * does
	 */
	async moveBlocks(path: string, runs: TPlaces, to: string): Promise<TPageChange> {
		const { base, spans } = await this.based(path, runs);
		const pairs: BlockRun[] = [];
		for (let i = 0; i + 1 < spans.length; i += 2) {
			pairs.push({ first: spans[i] as BlockSpan, last: spans[i + 1] as BlockSpan });
		}
		// The pages whose links may name a moved block: those linking to this page
		const linking = (await commands.backlinks(this.workspace.root, path)).map((link) => link.path);
		return this.changePage(path, [to, ...linking], () =>
			commands.moveBlocks(this.workspace.root, path, pairs, base, to)
		);
	}

	/**
	 * Turns the simple table at `at` of the page `path` into a database in the page's folder of subpages with a view of
	 * it in the table's place, as Notion's Turn into database, see `commands::table_to_database`. The step's undo
	 * deletes the database, wherever it went since, and its redo brings it back.
	 */
	async tableToDatabase(path: string, at: TPlaces): Promise<TPageChange> {
		const { base, spans } = await this.based(path, at);
		const [block] = spans as [BlockSpan];
		const { root, tree, paths, pages } = this.workspace;
		const folder = tree.entry(path)?.companion ?? path;
		const database = await this.writes.run({
			send: () => commands.tableToDatabase(root, path, block, base, folder),
			refresh: (made) => ({ paths: [path, made], reload: [], isTreeChanged: true })
		});
		const { body } = await commands.readPageFile(await this.workspace.read(path));
		// The delete of the last undo, which a redo waits for, since the editor's ⌘⇧Z can come before it is done
		let removing: Promise<(() => Promise<void>) | null> = Promise.resolve(null);
		return {
			text: body,
			elsewhere: {
				undo: async () => {
					removing = paths.pathAfterMoves(database).then((now) => pages.removeWhole(now));
					await removing;
				},
				redo: async () => {
					const back = await removing;
					removing = Promise.resolve(null);
					await back?.();
				}
			}
		};
	}

	/**
	 * Changes the `view`th view block of the page `path`, inside its block anchored `anchor` or the whole page without
	 * one, as an embed showing it changes a view: in the original, which every page showing it shows. `base` is the
	 * page's text the embed showed, in which the view is counted; a change of the view since refuses the edit.
	 */
	async editEmbeddedView(
		path: string,
		at: { anchor: string | null; view: number; tab: number | null },
		base: string,
		change: ViewBlockChange
	): Promise<void> {
		const { anchor, view, tab } = at;
		await this.writes.run({
			flush: [path],
			send: () =>
				commands.editEmbeddedView(this.workspace.root, path, anchor, view, tab, base, change),
			refresh: { paths: [path] }
		});
	}

	/** The pages other than `path` that show its block anchored `anchor`, most recently changed first */
	async shownIn(path: string, anchor: string | null): Promise<string[]> {
		const pages = await commands.shownIn(this.workspace.root, path, anchor);
		return pages.filter((page) => page !== path);
	}

	/** What an embed in the page `host` shows, `link` its target as written, inside the embeds `around` it */
	readEmbed(host: string, link: string, around: readonly Shown[]): Promise<EmbedTarget> {
		return commands.readEmbed(this.workspace.root, host, link, [...around]);
	}

	/**
	 * The page's text on disk once its typing is written, and the blocks' spans in it, asked of the page's editor after
	 * that write, so they name the blocks the person sees. The editor's text is the page's without its frontmatter, so
	 * the file ends with it; typing between the two asks again.
	 */
	private async based(
		path: string,
		places: TPlaces
	): Promise<{ base: string; spans: BlockSpan[] }> {
		for (let tries = 0; tries < 3; tries++) {
			await this.writes.flush([path]);
			const at = await places();
			if (at == null || at.length === 0) {
				throw new Error('The block went while its page was saved.');
			}
			const base = await this.workspace.read(path);
			const body = at[0]?.text ?? '';
			if (!base.endsWith(body)) {
				continue;
			}
			const offset = byteLength(base) - byteLength(body);
			return {
				base,
				spans: at.map((place) => ({ start: place.span[0] + offset, end: place.span[1] + offset }))
			};
		}
		this.workspace.openPages.reload([path]);
		throw new Error(
			`“${this.workspace.tree.pageTitle(path)}” changed meanwhile. Try again once it shows the change.`
		);
	}

	/**
	 * Runs a write of the page `path` that may change `others` too and answers the pages it wrote, and answers the
	 * page's text after it, which its editor takes as one step of its history, so the page isn't read again, and how
	 * that step writes back each other page it changed as it was, merging with what changed since, and its redo the
	 * texts it wrote
	 */
	private async changePage(
		path: string,
		others: readonly string[],
		send: () => Promise<string[]>
	): Promise<TPageChange> {
		const pages = [...new Set(others)].filter((page) => page !== path);
		await this.writes.flush(pages);
		const before = await this.texts(pages);
		const written = await this.writes.run({
			send,
			refresh: (wrote) => ({ paths: wrote, reload: wrote.filter((page) => page !== path) })
		});
		const changed = written.filter((page) => before.has(page));
		const after = await this.texts(changed);
		const { body } = await commands.readPageFile(await this.workspace.read(path));
		return {
			text: body,
			elsewhere: {
				undo: () => this.writeAll(changed, before, after),
				redo: () => this.writeAll(changed, after, before)
			}
		};
	}

	private async texts(paths: readonly string[]): Promise<Map<string, string>> {
		const read = await Promise.all(
			paths.map(async (path) => [path, await this.workspace.read(path).catch(() => null)] as const)
		);
		return new Map(read.filter((entry): entry is [string, string] => entry[1] != null));
	}

	// Each page `to` holds written over the text `from` holds for it, merged with what changed since
	private async writeAll(
		paths: readonly string[],
		to: ReadonlyMap<string, string>,
		from: ReadonlyMap<string, string>
	): Promise<void> {
		for (const path of paths) {
			const text = to.get(path);
			if (text != null) {
				await this.workspace.content.write(path, text, from.get(path) ?? null);
			}
		}
	}
}

/**
 * A change Rust wrote in a page and maybe others: the page's text after it, without its frontmatter, which its editor
 * takes as one step of its history, and what that step's undo and redo write in the others, the texts they had and
 * those it wrote
 */
export interface TPageChange {
	text: string;
	elsewhere: { undo: () => Promise<void>; redo: () => Promise<void> };
}

/** Where blocks are in their page's text, asked once the page's typing is written, `null` once one is gone */
export type TPlaces = () => Promise<readonly TPlace[] | null>;

/** A block's place in its page's text without the frontmatter, as the page's editor gives it */
export interface TPlace {
	span: readonly [number, number];
	text: string;
}

function byteLength(text: string): number {
	return new TextEncoder().encode(text).length;
}
