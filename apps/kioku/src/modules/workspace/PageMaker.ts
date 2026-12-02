import {
	commands,
	type Created,
	type FromTemplate,
	type ImportSummary,
	type Made,
	type NotionApiOutcome,
	type RowLink
} from '@/environment';
import { findHolder, findNode, orderName } from './tree';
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
	/** `null` lets the template name it, as a repeat's or an @Today template's day, else "Untitled" */
	title: string | null;
	/**
	 * The day `{{date}}` and the other variables mean, `YYYY-MM-DD`; a repeating template's row is the page of the
	 * first period from its on without one
	 */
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
 * an import. One made to open opens as soon as its file is written, with the keys typed since it was asked for held
 * for its title (`NewPageHold`), and counts as existing until the tree read after it lists it (`madeKind`).
 */
export class PageMaker {
	// Pages and databases just written and opened, by what they are, which exist before the tree read after them
	// lists them
	private readonly made = new Map<string, 'page' | 'database'>();

	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/** What the page or database just made and opened at `path` is, until the tree lists it, `null` for none */
	madeKind(path: string): 'page' | 'database' | null {
		return this.made.get(path) ?? null;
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
	 * Makes a row from one of a database's templates in Rust, the same as an agent's `create_from_template`, and
	 * resolves to its path. See `templates::create_from_template` in src-tauri. `open` opens it, see `TOpenMade`, with
	 * the caret in its title, unless the template names it, as by its day, when the title has nothing to type.
	 */
	async createFromTemplate(args: FromTemplate, open: TOpenMade = false): Promise<string> {
		const { path } = await this.makeFromTemplate(args, open);
		return path;
	}

	/**
	 * Makes a row of the database at `row.folder`, from its template `row.template` or empty, with `row.properties`
	 * and the links other rows get to it (`row.links`, see `newRowValues`), written with it in one op, and resolves to
	 * its path. It is one step for ⌘Z, as a new row is in Notion: the undo takes its links out of the rows they were
	 * written in and moves it to Trash, and the redo brings both back. A repeat's page that was there already is no
	 * new row, so its step does nothing. `open` opens it, see `TOpenMade`.
	 */
	createRow(row: TNewRow, open: TOpenMade): Promise<string> {
		const { content, pages, paths, places } = this.workspace;
		const run = this.makeRow(row, open);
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

	private async makeRow(row: TNewRow, open: TOpenMade): Promise<Made> {
		const { newPageHold } = this.workspace;
		const links = row.links.length > 0 ? row.links : null;
		// The rows the links go in write their typing first, and their file when they only wait in memory
		if (links != null) {
			await this.writes.prepare(links.map((link) => link.target));
		}
		if (row.template != null) {
			return this.makeFromTemplate(
				{
					database: row.folder,
					template: row.template,
					title: row.title ?? undefined,
					properties: row.properties,
					at: row.at,
					// New always makes a page: a repeating template's for the first period from `at`'s on without one, so
					// once today's is there it prepares tomorrow's
					firstFree: true,
					...(links != null ? { links } : {})
				},
				open
			);
		}
		if (open !== false) {
			newPageHold.hold();
		}
		const text = await newPageHold.dropOnError(
			commands.withProperties('', { set: row.properties, remove: [] })
		);
		const created = await this.makePage(row.folder, row.title ?? '', text, open, undefined, links);
		return { path: created.path, isNew: true, linked: created.linked };
	}

	private async makeFromTemplate(args: FromTemplate, open: TOpenMade): Promise<Made> {
		const { root, newPageHold } = this.workspace;
		if (open !== false && args.title != null) {
			newPageHold.hold();
		}
		const made = await newPageHold.dropOnError(commands.createFromTemplate(root, args));
		await this.afterMade(made.path, 'page', open, null, made.linked);
		return made;
	}

	/**
	 * Makes an untitled page, or a database, inside the page at `parent`, in the folder of its subpages, as `/page`
	 * and `/database` full page do in Notion, so the sidebar nests it. `place` puts the link to it, as Rust writes one,
	 * in the parent's text, which is written before the new page opens with the caret in its title; the link follows
	 * the page when the title renames it.
	 */
	async createSubPage(
		parent: string,
		place: (link: string) => void,
		kind: 'page' | 'database' = 'page'
	): Promise<string> {
		const folder = this.subPagesOf(parent);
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
			send: () => commands.importNotion(this.workspace.root, sourcePath),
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
		kind: 'page' | 'database',
		folder: string,
		title: string,
		open: TOpenMade,
		make: (shown: string[]) => Promise<Created>,
		onMade?: (created: Created) => void
	): Promise<Created> {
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
		await this.afterMade(created.path, kind, open, holder, created.linked);
		return created;
	}

	private makePage(
		folder: string,
		title: string,
		content: string,
		open: TOpenMade,
		onMade?: (created: Created) => void,
		links: RowLink[] | null = null
	): Promise<Created> {
		const make = (shown: string[]): Promise<Created> =>
			commands.createPage(this.workspace.root, folder, title, content, shown, links);
		return this.makeIn('page', folder, title, open, make, onMade);
	}

	private makeDatabase(
		folder: string,
		title: string,
		open: TOpenMade,
		onMade?: (created: Created) => void
	): Promise<Created> {
		const make = (shown: string[]): Promise<Created> =>
			commands.createDatabase(this.workspace.root, folder, title, shown);
		return this.makeIn('database', folder, title, open, make, onMade);
	}

	/*
	 * A page just written opens at once, with the caret in its title taking the keys held since it was asked for. The
	 * tree is read again meanwhile, which takes longest in a big workspace, and the page counts as existing until then.
	 * `holder` is the parent page whose order Rust wrote, and `linked` the rows a link to it was written in, which read
	 * their files again.
	 */
	private async afterMade(
		path: string,
		kind: 'page' | 'database',
		open: TOpenMade,
		holder: string | null = null,
		linked: readonly string[] = []
	): Promise<void> {
		const { paths, newPageHold, tabs } = this.workspace;
		// A page made where another was moved from is a page of its own
		paths.forget(path);
		if (open !== false) {
			newPageHold.giveTo(path);
			this.made.set(path, kind);
			if (open === true) {
				tabs.open(path);
			} else {
				open(path);
			}
		}
		try {
			// The new page reads its file as it opens
			const reload = [...(holder != null ? [holder] : []), ...linked];
			await this.writes.refresh([path, ...linked], { reload });
		} finally {
			this.made.delete(path);
		}
	}
}
