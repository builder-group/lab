import {
	commands,
	type Created,
	type FromTemplate,
	type ImportSummary,
	type Listed,
	type Made,
	type NotionApiOutcome,
	type RowLink,
	type TreeChange
} from '@/environment';
import type { TStandIn } from './PathFollower';
import { findHolder, findNode, orderName } from './tree';
import { titleInput, type TTypedTitle } from './typed-title';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

/**
 * How a page just made opens, with the caret in its title: `true` in the current tab, a function opening it
 * elsewhere, such as in its view's peek, or `false` not at all
 */
export type TOpenMade = boolean | ((path: string) => void);

/** A row to make in a database, see `PageMaker.createRow` */
export interface TNewRow {
	folder: string;
	/** The template it starts from, by name, `null` for an empty row */
	template: string | null;
	/** `null` lets the template title it, else "Untitled" */
	title: TTypedTitle | null;
	/** The day a template's `{{date}}`, its @Today, means, `YYYY-MM-DD` */
	at: string;
	/** Its values, which win over the template's presets */
	properties: Record<string, unknown>;
	/** The links other rows get to it, written in those rows */
	links: RowLink[];
	/** The page showing the view it was added in, a place of its ⌘Z step */
	showing: string | null;
}

/**
 * New pages and databases: made one at a time, from the sidebar, a link, a template or `/page`, or many at once by
 * an import. One made to open opens as soon as its file is written and listed, from Rust's answer, with the keys
 * typed since it was asked for held for its title (`NewPageHold`).
 */
export class PageMaker {
	// Inline databases just made, whose title in the page takes the caret as it shows
	private readonly naming = new Set<string>();

	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/** Whether the database at `folder` was just made in a page, to be named there; asks once */
	takeNaming(folder: string): boolean {
		return this.naming.delete(folder);
	}

	/** Whether the database at `folder` was just made in a page and doesn't show there yet, see `takeNaming` */
	isNaming(folder: string | null): boolean {
		return folder != null && this.naming.has(folder);
	}

	/**
	 * Makes a page in `folder` and resolves to its path, which Rust names for `title` as it names every page, with
	 * `-2` added when that is taken there; an empty title makes an untitled page, `untitled.md` with `title: ""`. It
	 * goes last among what the sidebar shows there, as in Notion, kept in the parent's `order:`
	 * (`commands.createPage`), so its title doesn't move it. `open` opens it, see `TOpenMade`.
	 */
	async createPage(
		folder: string,
		title = '',
		content = '',
		open: TOpenMade = true
	): Promise<string> {
		const { path } = await this.makePage(folder, title, content, open);
		return path;
	}

	/**
	 * Makes a database in `folder` and resolves to its folder's path, named for `title` as a page is, holding a
	 * `database.yaml` with the title alone and one table view, as Notion starts one (`commands.createDatabase`). It
	 * goes last in the sidebar like `createPage`'s page, and `open` opens it with the caret in its title.
	 */
	async createDatabase(folder: string, title = '', open: TOpenMade = true): Promise<string> {
		const { path } = await this.makeDatabase(folder, title, open);
		return path;
	}

	/**
	 * Makes a row of the database at `row.folder`, from its template `row.template` or empty, with `row.properties`
	 * and the links other rows get to it (`row.links`, see `newRowValues`), written with it in one op, and resolves to
	 * its path. It is one step for ⌘Z, as a new row is in Notion: the undo takes its links out of the rows they were
	 * written in and moves it to Trash, and the redo brings both back. Like Notion's New, it is always a new page,
	 * also from a repeating template whose page for the day is there. `open` opens it, see `TOpenMade`, and `standIn`
	 * leads to it as soon as its file is there.
	 */
	createRow(row: TNewRow, open: TOpenMade, standIn: TStandIn | null = null): Promise<string> {
		const { content, pages, paths, places } = this.workspace;
		const run = this.makeRow(row, open, standIn);
		let restore: (() => Promise<void>) | null = null;
		const linkAll = async (path: string, linked: boolean): Promise<void> => {
			for (const link of row.links) {
				await content.linkRow(row.folder, path, link.property, link.target, linked);
			}
		};
		this.writes.record(run, {
			undo: async () => {
				const made = await run;
				if (!made.isNew) {
					return;
				}
				const path = await paths.pathAfterMoves(made.path);
				// While the row is there, so the links that name it are found
				await linkAll(path, false);
				restore = await pages.removeWhole(path);
			},
			redo: async () => {
				const back = restore;
				restore = null;
				if (back == null) {
					return;
				}
				await back();
				await linkAll((await run).path, true);
			},
			places: [places.placeOf(row.folder), row.showing]
		});
		return run.then((made) => made.path);
	}

	private async makeRow(
		row: TNewRow,
		open: TOpenMade,
		standIn: TStandIn | null
	): Promise<Listed<Made>> {
		const links = row.links.length > 0 ? row.links : null;
		// The rows the links go in write their typing first
		if (links != null) {
			await this.writes.flush(links.map((link) => link.target));
		}
		// Rust makes every row the same way, from its template or empty, its values in the database's order
		return this.makeFromTemplate(
			{
				database: row.folder,
				...(row.template != null ? { template: row.template } : { empty: true }),
				properties: row.properties,
				at: row.at,
				// New always makes a page, as Notion's does, also once a repeat made the day's
				alwaysNew: true,
				...(links != null ? { links } : {})
			},
			row.title,
			open,
			standIn
		);
	}

	/**
	 * Makes a row from one of a database's templates in Rust, the same as an agent's `create_from_template`; see
	 * `templates::create_from_template` in src-tauri. `open` opens it, see `TOpenMade`, with the caret at the end of
	 * its title, which its template can have given it, such as its day.
	 */
	private async makeFromTemplate(
		args: FromTemplate,
		title: TTypedTitle | null,
		open: TOpenMade,
		standIn: TStandIn | null
	): Promise<Listed<Made>> {
		const { root, newPageHold } = this.workspace;
		if (open !== false) {
			newPageHold.hold();
		}
		const made = await newPageHold.dropOnError(
			commands.createFromTemplate(root, args, title == null ? null : titleInput(title))
		);
		await this.afterMade(made, open, null, made.linked, standIn);
		return made;
	}

	/**
	 * Makes an untitled page, or a database, inside the page at `parent`, in the folder of its subpages, as `/page`
	 * and `/database` full page do in Notion, so the sidebar nests it. `place` puts the link to it, as Rust writes one,
	 * in the parent's text, which is written before the new page opens with the caret in its title; the link follows
	 * the page when the title renames it. An inline database's `place` gets the view block that shows it instead,
	 * whose title takes the caret once it shows, see `takeNaming`; `onDatabase` gets its folder as soon as it is made, such as
	 * to read what the block will show while the block's YAML is on its way.
	 */
	async createSubPage(
		parent: string,
		place: (link: string) => void,
		kind: 'page' | 'database' | 'inline-database' = 'page',
		onDatabase?: (path: string) => void
	): Promise<string> {
		const folder = this.subPagesOf(parent);
		if (kind === 'inline-database') {
			// Notion's Database - Inline: shown in the page rather than linked, by a view block's YAML as Rust writes it
			const made = await this.createDatabase(folder, '', false);
			this.naming.add(made);
			onDatabase?.(made);
			try {
				place(
					await commands.withViewBlock(this.workspace.root, '', {
						kind: 'setDatabase',
						database: made
					})
				);
			} catch (error) {
				// Not placed, so nothing will take its naming
				this.naming.delete(made);
				throw error;
			}
			return made;
		}
		const open = (path: string): void => {
			void this.writes.flush([parent]).finally(() => this.workspace.tabs.open(path));
		};
		const onMade = (created: Created): void => place(created.link);
		const { path } =
			kind === 'database'
				? await this.makeDatabase(folder, '', open, onMade)
				: await this.makePage(folder, '', '', open, onMade);
		return path;
	}

	/**
	 * Makes a page with `title` and `content` inside the page at `parent`, in the folder of its subpages, without
	 * opening it, as Notion's Turn into Page does. Resolves to the link to it, as Rust writes one, and how to delete it
	 * again, wherever it went since, and bring it back, for the editor's undo and redo of the turn.
	 */
	async createPageFrom(
		parent: string,
		title: string,
		content: string
	): Promise<{ link: string; undo: () => Promise<void>; redo: () => Promise<void> }> {
		const { paths, pages } = this.workspace;
		const { path, link } = await this.makePage(this.subPagesOf(parent), title, content, false);
		// The delete of the last undo, which a redo waits for, since the editor's ⌘⇧Z can come before it is done
		let removing: Promise<(() => Promise<void>) | null> = Promise.resolve(null);
		return {
			link,
			undo: async () => {
				removing = paths.pathAfterMoves(path).then((now) => pages.removeWhole(now));
				await removing;
			},
			redo: async () => {
				const back = await removing;
				removing = Promise.resolve(null);
				await back?.();
			}
		};
	}

	/** Imports a Notion export, saved as one version, and opens its report. See src-tauri/src/modules/import/mod.rs */
	async importNotion(sourcePath: string): Promise<ImportSummary> {
		const summary = await this.writes.run({
			send: () => commands.notionExportImport(this.workspace.root, sourcePath),
			refresh: (done) => ({ paths: [done.report], isTreeChanged: true })
		});
		this.workspace.tabs.open(summary.report);
		return summary;
	}

	/**
	 * Imports through Notion's API, resuming a stopped import, saved as one version, and opens its report. See
	 * src-tauri/src/modules/import/notion_api/mod.rs
	 */
	async importNotionApi(): Promise<NotionApiOutcome> {
		const outcome = await commands.notionApiImport(this.workspace.root);
		if (outcome.summary != null) {
			await this.writes.refresh([outcome.summary.report], { isTreeChanged: true });
			this.workspace.tabs.open(outcome.summary.report);
		}
		return outcome;
	}

	// The folder of the subpages of the page at `parent`
	private subPagesOf(parent: string): string {
		const { tree } = this.workspace;
		const node = findNode(tree.$tree.get(), parent);
		return node?.folder ?? tree.entry(parent)?.companion ?? parent;
	}

	/*
	 * Runs `make` for a new page or database in `folder`, given what the sidebar shows there for it to go last
	 * among, then has `onMade` take what it made and opens it as `open` says. The parent page keeps the order, so its
	 * typing is written first and it reloads after.
	 */
	private async makeIn(
		folder: string,
		title: string,
		open: TOpenMade,
		make: (shown: string[]) => Promise<Listed<Created>>,
		onMade?: (created: Created) => void
	): Promise<Listed<Created>> {
		const { tree, newPageHold } = this.workspace;
		if (open !== false) {
			newPageHold.hold();
		}
		const nodes = tree.$tree.get();
		const parent = folder === '' ? null : findHolder(nodes, folder);
		const shown = (folder === '' ? nodes : (parent?.children ?? [])).map(orderName);
		const holder = parent?.kind === 'page' ? parent.path : null;
		if (holder != null) {
			await this.writes.flush([holder]);
		}
		const created = await newPageHold.dropOnError(make(shown));
		tree.knowTitle(created.path, title);
		onMade?.(created);
		await this.afterMade(created, open, holder, created.linked);
		return created;
	}

	private makePage(
		folder: string,
		title: string,
		content: string,
		open: TOpenMade,
		onMade?: (created: Created) => void
	): Promise<Listed<Created>> {
		const make = (shown: string[]): Promise<Listed<Created>> =>
			commands.createPage(this.workspace.root, folder, title, content, shown, null);
		return this.makeIn(folder, title, open, make, onMade);
	}

	private makeDatabase(
		folder: string,
		title: string,
		open: TOpenMade,
		onMade?: (created: Created) => void
	): Promise<Listed<Created>> {
		const make = (shown: string[]): Promise<Listed<Created>> =>
			commands.createDatabase(this.workspace.root, folder, title, shown);
		return this.makeIn(folder, title, open, make, onMade);
	}

	/*
	 * A page just written is listed from Rust's answer and opens at once, with the caret in its title taking the keys
	 * held since it was asked for. The tree is read again meanwhile, for titles, icons and orders, which takes longest
	 * in a big workspace. `holder` is the parent page whose order Rust wrote, and `linked` the rows a link to it was
	 * written in, which read their files again.
	 */
	private async afterMade(
		made: { path: string; tree: TreeChange },
		open: TOpenMade,
		holder: string | null = null,
		linked: readonly string[] = [],
		standIn: TStandIn | null = null
	): Promise<void> {
		const { paths, newPageHold, tabs, tree } = this.workspace;
		const { path } = made;
		// A page made where another was moved from is a page of its own
		paths.forget(path);
		standIn?.arrive(path);
		tree.take(made.tree);
		if (open !== false) {
			newPageHold.giveTo(path);
			if (open === true) {
				tabs.open(path);
			} else {
				open(path);
			}
		}
		// The new page reads its file as it opens
		const reload = [...(holder != null ? [holder] : []), ...linked];
		await this.writes.refresh([path, ...linked], { reload, isTreeTaken: true });
	}
}
