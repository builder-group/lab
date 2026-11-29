import { createComputed, createState } from 'feature-state';
import { isoDay, tellError, toasts, tryOrTell } from '@/components';
import {
	commands,
	isErrorKind,
	mediaUrl,
	onFilesChanged,
	type Database,
	type Discarded,
	type DiscardedPart,
	type FileChange,
	type FileEntry,
	type FilesChanged,
	type FromTemplate,
	type ImportSummary,
	type LastEdit,
	type PropertyChanges,
	type RowPage,
	type RowQuery,
	type SchemaEdit,
	type SearchHit,
	type WorkspaceInfo,
	type Wrote
} from '@/environment';
import { VersionsCx } from '../versions';
import { readFavorites, withFavorite, withFavoritesRenamed } from './favorites';
import { isImageIcon } from './icons';
import { assetFolder, relativeImagePath } from './media-path';
import {
	appendBlocks,
	baseName,
	fileNameFromTitle,
	joinPath,
	pageTitle,
	parentPath,
	parsePageFile
} from './page-file';
import { RepeatsCx } from './RepeatsCx';
import { reviewPlace, type TReviewTarget } from './review-place';
import { seedFiles } from './seed';
import { TabsCx, type TOpenTarget } from './TabsCx';
import { withTemplateRenamed } from './template-settings';
import { SETTINGS_FILE, TEMPLATE_FOLDER, templateDatabase, templateFolder } from './templates';
import { buildTree, DATABASE_FILE } from './tree';

/** An image to add to a workspace: a file picked in the app's dialog, or its bytes in the browser */
export type TAddedFile = { source: string } | { name: string; bytes: Uint8Array };

/** One open workspace folder: its files, its tabs and the page open in the current one, and its versions */
export class WorkspaceCx {
	readonly info: WorkspaceInfo;
	readonly versions: VersionsCx;
	readonly tabs: TabsCx;
	readonly repeats: RepeatsCx;
	readonly $files = createState<FileEntry[]>([]);
	readonly $tree = createComputed(this.$files, buildTree);
	/** The tree the sidebar shows, without `Templates/`: like Notion's, templates open from a database's New menu */
	readonly $pageTree = createComputed(this.$tree, (tree) =>
		tree.filter((node) => node.path !== TEMPLATE_FOLDER)
	);
	/** Page and database icons by path, see `commands.pageIcons` */
	readonly $icons = createState<Record<string, string>>({});
	/** Pages and databases in the sidebar's Favorites, from `favorites:` in kioku.yaml */
	readonly $favorites = createState<string[]>([]);
	/** Pages and databases opened lately, the latest first, kept per workspace on this device */
	readonly $recent: ReturnType<typeof createState<string[]>>;
	/** Bumped when the app itself changes files on disk, such as an undo, so open views reload */
	readonly $diskRevision = createState(0);

	// Open pages register how to write their unsaved typing, so a rename or delete never races it
	private readonly flushers = new Map<string, () => Promise<void>>();
	/*
	 * Pages opened but not written yet, by path: today's page that ⌘J opens before its repeat made it stays in
	 * memory until the first edit
	 */
	private readonly drafts = new Map<string, string>();
	// The last property change of each file, queued through `setProperties`
	private readonly updates = new Map<string, Promise<unknown>>();
	// The page whose editor takes the caret once it shows, such as today's page just opened
	private bodyFocus: string | null = null;
	private readonly fileListeners = new Set<(change: FilesChanged) => void>();
	private refreshingFiles: Promise<void> | null = null;
	private isFilesRefreshQueued = false;

	constructor(info: WorkspaceInfo) {
		this.info = info;
		this.tabs = new TabsCx(`kioku:tabs:${info.path}`);
		this.$recent = createState(readList(`kioku:recent:${info.path}`));
		this.versions = new VersionsCx(
			info.path,
			async (paths) => {
				await Promise.all(paths.map((path) => this.flushBelow(path)));
			},
			info.isWatched
		);
		this.repeats = new RepeatsCx(this);
	}

	static async open(path: string): Promise<WorkspaceCx> {
		const info = await commands.openWorkspace(path);
		const cx = new WorkspaceCx(info);
		await cx.refreshFiles();
		if (info.isNew) {
			await cx.setUp();
			await cx.refreshFiles();
		}
		await cx.repeats.run();
		cx.tabs.load((p) => cx.exists(p), cx.firstPage(cx.repeats.$today.get()));
		return cx;
	}

	mount(): () => void {
		const unmountVersions = this.versions.mount();
		// Outside changes can add or remove files, so the tree follows the change list
		const unlisten = this.versions.$changes.listen(() => void this.refreshFiles());
		// Also files that leave the change list as they are, such as a page committed outside, and icons
		const stopFiles = onFilesChanged(this.root, (change) => {
			if (change.external) {
				this.refreshFilesSoon();
			}
			for (const listener of this.fileListeners) {
				listener(change);
			}
		});
		const unlistenPulls = this.versions.$pulls.listen(() => {
			void this.refreshFiles();
			this.$diskRevision.set((n) => n + 1);
		});
		const unmountTabs = this.tabs.mount();
		const unmountRepeats = this.repeats.mount();
		// Tabs on a page deleted here, by an agent or by a pull close
		const unlistenFiles = this.$files.listen(() => this.tabs.keepExisting((p) => this.exists(p)));
		const visit = (path: string | null): void => {
			if (path != null) {
				this.$recent.set((list) => [path, ...list.filter((p) => p !== path)].slice(0, 20));
				writeList(`kioku:recent:${this.root}`, this.$recent.get());
			}
		};
		visit(this.$openPath.get());
		const unlistenRecent = this.$openPath.listen(({ value }) => visit(value));
		return () => {
			unlistenRecent();
			unmountVersions();
			unlisten();
			stopFiles();
			unlistenPulls();
			unmountTabs();
			unmountRepeats();
			unlistenFiles();
		};
	}

	/** The page or database shown: the current tab's, `null` while it shows a review */
	get $openPath(): TabsCx['$path'] {
		return this.tabs.$path;
	}

	/** The change the current tab shows for review */
	get $openReview(): TabsCx['$review'] {
		return this.tabs.$review;
	}

	get root(): string {
		return this.info.path;
	}

	/**
	 * Calls `listener` when files of this workspace changed on disk: written by the app, or seen by Rust's watcher with
	 * `external` set, such as an agent's write through `kioku mcp`, another editor or git. Paths are
	 * workspace-relative files and folders; a folder can mean anything below it, and `''` the whole workspace. See
	 * src-tauri/src/modules/files/watcher.rs.
	 */
	onFilesChanged(listener: (change: FilesChanged) => void): () => void {
		this.fileListeners.add(listener);
		return () => void this.fileListeners.delete(listener);
	}

	// Once more after a refresh in progress, so a burst of events costs at most two
	private refreshFilesSoon(): void {
		if (this.refreshingFiles != null) {
			this.isFilesRefreshQueued = true;
			return;
		}
		this.refreshingFiles = this.refreshFiles()
			.catch((error: unknown) => console.error(error))
			.finally(() => {
				this.refreshingFiles = null;
				if (this.isFilesRefreshQueued) {
					this.isFilesRefreshQueued = false;
					this.refreshFilesSoon();
				}
			});
	}

	async refreshFiles(): Promise<void> {
		const [files, icons] = await Promise.all([
			commands.listFiles(this.root),
			commands.pageIcons(this.root).catch(() => this.$icons.get())
		]);
		if (JSON.stringify(files) !== JSON.stringify(this.$files.get())) {
			this.$files.set(files);
		}
		if (JSON.stringify(icons) !== JSON.stringify(this.$icons.get())) {
			this.$icons.set(icons);
		}
		const settingsText = this.exists(SETTINGS_FILE)
			? await this.read(SETTINGS_FILE).catch(() => '')
			: '';
		const favorites = readFavorites(settingsText);
		if (JSON.stringify(favorites) !== JSON.stringify(this.$favorites.get())) {
			this.$favorites.set(favorites);
		}
	}

	/** Adds a page or database to Favorites, or removes it, in kioku.yaml */
	async setFavorite(path: string, isFavorite: boolean): Promise<void> {
		const base = this.exists(SETTINGS_FILE) ? await this.read(SETTINGS_FILE) : null;
		// A new kioku.yaml starts with its format's tag, see "Format versions" in docs/workspace-format.md
		const text = base ?? 'kioku: workspace@1\n';
		await this.write(SETTINGS_FILE, withFavorite(text, path, isFavorite), base);
		this.$favorites.set(readFavorites(withFavorite(text, path, isFavorite)));
	}

	/** When a page or database last changed and by whom, see `commands.lastEdit` */
	lastEdit(path: string): Promise<LastEdit | null> {
		return commands.lastEdit(this.root, path);
	}

	/** When lines of a page as the editor holds it last changed and by whom, see `commands.blockEdit` */
	blockEdit(path: string, text: string, from: number, to: number): Promise<LastEdit | null> {
		return commands.blockEdit(this.root, path, text, from, to);
	}

	/**
	 * Adds an image for the page or database whose file is `base`, such as an uploaded icon or cover, in the
	 * folder beside the page, and returns how its frontmatter names it
	 */
	async addImage(base: string, file: TAddedFile): Promise<string> {
		const folder = assetFolder(base);
		const path =
			'source' in file
				? await commands.copyFile(this.root, folder, file.source)
				: await commands.addFile(this.root, folder, file.name, Array.from(file.bytes));
		await this.refreshFiles();
		await this.versions.refresh();
		return relativeImagePath(base, path);
	}

	/** Shows a new icon right away; the next refresh reads it back from the file */
	showIcon(path: string, icon: string | null): void {
		const { [path]: _previous, ...rest } = this.$icons.get();
		this.$icons.set(icon == null ? rest : { ...rest, [path]: icon });
	}

	/**
	 * The page to show when no saved tab is left: today's page, then the first page in the sidebar. Never a page
	 * that isn't there, which would show as an empty editor.
	 */
	private firstPage(today: string | null): string | null {
		if (today != null && this.exists(today)) {
			return today;
		}
		const first = this.$tree.get().find((node) => node.kind !== 'folder');
		return first?.path ?? null;
	}

	// Like `freePath`, for a folder such as a moved database
	private freeFolder(folder: string, name: string): string {
		const taken = new Set(this.$files.get().map((f) => f.path.toLowerCase()));
		for (let n = 1; ; n++) {
			const candidate = joinPath(folder, n === 1 ? name : `${name} ${n}`);
			if (!taken.has(candidate.toLowerCase())) {
				return candidate;
			}
		}
	}

	private isDir(path: string): boolean {
		return this.$files.get().some((f) => f.isDir && f.path === path);
	}

	/** Whether a file or folder is there, or today's page waits unwritten, see `drafts` */
	exists(path: string): boolean {
		return this.drafts.has(path) || this.isOnDisk(path);
	}

	private isOnDisk(path: string): boolean {
		return this.$files.get().some((f) => f.path === path);
	}

	/** Shows a page or database in the current tab, or in a new tab */
	open(path: string, target: TOpenTarget = 'current-tab'): void {
		this.tabs.open(path, target);
	}

	/** Shows a review in the review tab, or with ⌘ in a tab of its own, see `TabsCx.openReview` */
	openReview(review: TReviewTarget, target: TOpenTarget = 'current-tab'): void {
		if (target === 'current-tab') {
			this.tabs.openReview(reviewPlace(review));
		} else {
			this.tabs.open(reviewPlace(review), target);
		}
	}

	queryRows(query: RowQuery): Promise<RowPage> {
		return commands.queryRows(this.root, query);
	}

	/** A database as Rust reads its database.yaml, with what doesn't fit in `diagnostics`, see `read_database` */
	readDatabase(folder: string): Promise<Database> {
		return commands.readDatabase(this.root, folder);
	}

	/** Every database, sorted by folder */
	readDatabases(): Promise<Database[]> {
		return commands.readDatabases(this.root);
	}

	/** `text` read as the database.yaml of the database at `folder`, such as a version of it */
	checkDatabase(folder: string, text: string): Promise<Database> {
		return commands.checkDatabase(this.root, folder, text);
	}

	search(text: string, limit = 20): Promise<SearchHit[]> {
		return commands.search(this.root, text, limit);
	}

	/** A URL for an image file in the workspace */
	mediaUrl(path: string): string {
		return mediaUrl(this.root, path);
	}

	read(path: string): Promise<string> {
		const draft = this.drafts.get(path);
		return draft != null ? Promise.resolve(draft) : commands.readText(this.root, path);
	}

	/**
	 * Writes a file made from `base`, the text `read` gave for it, `null` for a file this creates. A write that landed
	 * since, such as an agent's, merges with it; where both change the same lines Rust refuses, so nothing is
	 * overwritten. See `commands::write_text`.
	 */
	async write(path: string, content: string, base: string | null): Promise<void> {
		// A page waiting in memory isn't on disk yet, so it is created
		await commands.writeText(this.root, path, content, this.drafts.has(path) ? null : base);
		await this.afterWrite(path);
	}

	/**
	 * Changes properties of a page, a row's cell or a page's icon, through Rust, which rewrites only their lines,
	 * and resolves to the page's text after. The page's typing is written first, and changes of one page run one
	 * after another, so two quick edits, such as two picks in a date picker, never both start from the same text.
	 * See `commands::set_properties`.
	 */
	async setProperties(path: string, changes: PropertyChanges): Promise<string> {
		const previous = this.updates.get(path) ?? Promise.resolve();
		const run = previous
			.catch(() => {})
			.then(async () => {
				await this.flushBelow(path);
				await this.writeDraft(path);
				const base = await this.read(path);
				const text = await commands.setProperties(this.root, path, changes, base);
				await this.afterWrite(path);
				return text;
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

	/** `text` with its properties changed the way `setProperties` changes them, for a page not written yet */
	withProperties(text: string, changes: PropertyChanges): Promise<string> {
		return commands.withProperties(text, changes);
	}

	/**
	 * Renames a property in every row of a database at once, changing only that key in each, and writes `schema`,
	 * database.yaml with the property renamed, in the same op, so the rename is whole or not done. Open rows write
	 * their typing first and reload after.
	 */
	async renameProperty(
		database: string,
		from: string,
		to: string,
		schema: SchemaEdit
	): Promise<void> {
		// Its templates are renamed too
		await Promise.all([this.flushBelow(database), this.flushBelow(templateFolder(database))]);
		await commands.renameProperty(this.root, database, from, to, schema);
		await this.afterRowsChanged();
	}

	/** Renames an option of a property in every row that has it, also inside lists; `null` removes it */
	async renameOption(
		database: string,
		property: string,
		from: string,
		to: string | null
	): Promise<void> {
		await Promise.all([this.flushBelow(database), this.flushBelow(templateFolder(database))]);
		await commands.renameOption(this.root, database, property, from, to);
		await this.afterRowsChanged();
	}

	private async afterRowsChanged(): Promise<void> {
		this.versions.noteEdit();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	/**
	 * Writes a page's typing from `base`, the text its editor started from. A write that landed since merges with it,
	 * and where both change the same lines the typing wins and the answer is `replaced`. See `commands::save_page`.
	 */
	async savePage(path: string, content: string, base: string | null): Promise<Wrote> {
		const wrote = this.drafts.has(path)
			? await commands.writeText(this.root, path, content, null)
			: await commands.savePage(this.root, path, content, base);
		await this.afterWrite(path);
		return wrote;
	}

	private async afterWrite(path: string): Promise<void> {
		this.drafts.delete(path);
		this.versions.noteEdit();
		if (!this.isOnDisk(path)) {
			await this.refreshFiles();
		}
	}

	/**
	 * Writes a new page unless it is on disk already, such as a repeat's page made on another device and synced.
	 * A page that waits unwritten is written as it is. Resolves to whether it wrote.
	 */
	async writeNew(path: string, content: string): Promise<boolean> {
		if (this.isOnDisk(path)) {
			return false;
		}
		await this.write(path, this.drafts.get(path) ?? content, null);
		await this.versions.refresh();
		return true;
	}

	// Writes a page that only waits in memory, before something other than its editor changes it
	private async writeDraft(path: string): Promise<void> {
		const draft = this.drafts.get(path);
		if (draft != null) {
			await this.write(path, draft, null);
		}
	}

	/**
	 * Adds Markdown blocks to the end of a page, as Move to does, through the same write as typing, so a page with
	 * an outside change waiting is refused. Resolves to a function that takes them out again, which refuses when
	 * the page changed since.
	 */
	async appendBlocks(path: string, markdown: string): Promise<() => Promise<void>> {
		await this.flushBelow(path);
		const before = await this.read(path);
		const after = appendBlocks(before, markdown);
		await this.write(path, after, before);
		this.$diskRevision.set((n) => n + 1);
		return async () => {
			await this.flushBelow(path);
			if ((await this.read(path)) !== after) {
				throw new Error(`${pageTitle(path)} changed since, so the blocks stay there too.`);
			}
			await this.write(path, before, after);
			this.$diskRevision.set((n) => n + 1);
		};
	}

	/** Imports a Notion export, saved as one version, and opens its report. See src-tauri/src/modules/import/mod.rs */
	async importNotion(sourcePath: string): Promise<ImportSummary> {
		const summary = await commands.importNotion(this.root, sourcePath);
		await this.refreshFiles();
		await this.versions.refresh();
		this.open(summary.report);
		return summary;
	}

	/**
	 * Makes a row from one of a database's templates in Rust, the same as an agent's `create_from_template`, and
	 * resolves to its path. See `templates::create_from_template` in src-tauri.
	 */
	async createFromTemplate(args: FromTemplate, shouldOpen = false): Promise<string> {
		const { path } = await commands.createFromTemplate(this.root, args);
		await this.afterWrite(path);
		if (shouldOpen) {
			this.open(path);
		}
		return path;
	}

	/**
	 * `text`, the page at `path` with no text yet, started from a template of `database` as Notion does when one is
	 * picked on an empty page: the template's body, and its presets where the page has no value. Resolves to the text
	 * for the page's own save.
	 */
	startFromTemplate(
		database: string,
		template: string,
		path: string,
		text: string
	): Promise<string> {
		return commands.startFromTemplate(
			this.root,
			database,
			template,
			path,
			text,
			isoDay(new Date())
		);
	}

	async createPage(
		folder: string,
		title = 'Untitled',
		content = '',
		shouldOpen = true
	): Promise<string> {
		const path = this.freePath(folder, fileNameFromTitle(title));
		await this.write(path, content, null);
		if (shouldOpen) {
			this.open(path);
		}
		return path;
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
		await this.flushBelow(path);
		await this.writeDraft(path);
		await this.writeDraft(target);
		await this.flushBelow(target);
		await commands.linkRow(this.root, folder, path, property, target, linked);
		this.versions.noteEdit();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	/**
	 * Opens today's page of the template that repeats daily, with the caret in its text. One its repeat hasn't made
	 * yet starts from the template and waits in memory until its first edit. A template whose frontmatter can't be
	 * read is told rather than starting the page without its properties.
	 */
	async openToday(target: TOpenTarget = 'current-tab'): Promise<void> {
		await tryOrTell("Couldn't open today's page", async () => {
			const page = await this.repeats.todayPage();
			if (page == null) {
				toasts.add({
					title: 'No template repeats daily',
					description:
						'In a database, open the menu next to New, then a template’s ⋯ › Repeat › Daily.'
				});
				return;
			}
			const { path, text: content } = page;
			if (!this.exists(path)) {
				// A view of `this` page, such as a day's tracking, finds its rows only once the page is a file
				if (/```kioku-view[^`]*\bthis\b/.test(content)) {
					await this.writeNew(path, content);
				} else {
					this.drafts.set(path, content);
				}
			}
			this.bodyFocus = path;
			this.open(path, target);
		});
	}

	/**
	 * Opens the page a `[[link]]` names: by path, or by title without case or accents. A link to no page creates
	 * it at the top level, like Obsidian.
	 */
	async openLink(value: string, openIn: TOpenTarget = 'current-tab'): Promise<void> {
		const target = linkTarget(value);
		if (target === '') {
			return;
		}
		const found = this.linkedPage(value);
		if (found != null) {
			this.open(found, openIn);
			return;
		}
		this.open(await this.createPage(parentPath(target), baseName(target), '', false), openIn);
	}

	/** The path of the page a `[[link]]` names, by path or by title without case or accents, `null` for none */
	linkedPage(value: string): string | null {
		const wanted = fold(linkTarget(value));
		if (wanted === '') {
			return null;
		}
		const pages = this.$files.get().filter((f) => !f.isDir && f.path.endsWith('.md'));
		const found =
			pages.find((f) => fold(f.path.replace(/\.md$/i, '')) === wanted) ??
			pages.find((f) => fold(baseName(f.path)) === wanted);
		return found?.path ?? null;
	}

	/** Calls `onIcon` with the emoji of the page a `[[link]]` names, now and whenever it changes */
	watchLinkIcon(value: string, onIcon: (icon: string | null) => void): () => void {
		let last: string | null | undefined;
		const emit = (): void => {
			const path = this.linkedPage(value);
			const own = path == null ? null : (this.$icons.get()[path] ?? null);
			// Links show emoji only; an image icon leaves the page glyph
			const icon = own != null && isImageIcon(own) ? null : own;
			if (icon !== last) {
				last = icon;
				onIcon(icon);
			}
		};
		emit();
		const unlistenIcons = this.$icons.listen(emit);
		const unlistenFiles = this.$files.listen(emit);
		return () => {
			unlistenIcons();
			unlistenFiles();
		};
	}

	/** Whether `path`'s editor should take the caret once it shows, asked once per opening */
	takeBodyFocus(path: string): boolean {
		if (this.bodyFocus !== path) {
			return false;
		}
		this.bodyFocus = null;
		return true;
	}

	registerFlush(path: string, flush: () => Promise<void>): () => void {
		this.flushers.set(path, flush);
		return () => {
			if (this.flushers.get(path) === flush) {
				this.flushers.delete(path);
			}
		};
	}

	/** Renames a page from a new title and returns its new path */
	async rename(path: string, title: string): Promise<string> {
		const next = this.freePath(parentPath(path), fileNameFromTitle(title), path);
		if (next === path) {
			return path;
		}
		await this.relocate(path, next);
		return next;
	}

	/** Moves a page or database into `folder`, `''` for the top level, and returns its new path */
	async move(path: string, folder: string): Promise<string> {
		if (parentPath(path) === folder) {
			return path;
		}
		const isPage = /\.md$/i.test(path);
		const own = isPage ? path.slice(0, -3) : path;
		if (folder === own || folder.startsWith(`${own}/`)) {
			throw new Error("A page can't move into itself");
		}
		const next = isPage
			? this.freePath(folder, baseName(path))
			: this.freeFolder(folder, path.split('/').pop() ?? path);
		await this.relocate(path, next);
		return next;
	}

	/** A copy of a page next to it, named like it with ` 2`, opened in the current tab */
	async duplicate(path: string): Promise<string> {
		await this.flushBelow(path);
		const next = this.freePath(parentPath(path), baseName(path));
		await this.write(next, await this.read(path), null);
		await this.versions.refresh();
		this.open(next);
		return next;
	}

	/**
	 * Renames or moves a page or folder with what belongs to it: a page's folder of subpages and images, a
	 * database's introducing page, the tabs on them and their favourites. Rust rewrites links to them.
	 */
	private async relocate(path: string, next: string): Promise<void> {
		await this.flushBelow(path);
		await commands.renamePath(this.root, path, next);
		// Before the files refresh, which would close tabs on the old path
		this.tabs.followRename(path, next);
		const moves: [string, string][] = [[path, next]];
		const isPage = /\.md$/i.test(path);
		const companion = isPage ? path.slice(0, -3) : `${path}.md`;
		const nextCompanion = isPage ? next.slice(0, -3) : `${next}.md`;
		const hasCompanion = isPage ? this.isDir(companion) : this.exists(companion);
		const isCompanionFree = isPage ? !this.isDir(nextCompanion) : !this.exists(nextCompanion);
		if (hasCompanion && isCompanionFree) {
			await this.flushBelow(companion);
			await commands.renamePath(this.root, companion, nextCompanion);
			this.tabs.followRename(companion, nextCompanion);
			moves.push([companion, nextCompanion]);
		}
		const hasMovedImages = isPage && moves.length > 1 && baseName(path) !== baseName(next);
		if (hasMovedImages) {
			await this.followImages(next, baseName(path), baseName(next));
		}
		await this.followTemplate(path, next);
		if (this.exists(SETTINGS_FILE)) {
			const text = await this.read(SETTINGS_FILE);
			const renamed = moves.reduce((t, [from, to]) => withFavoritesRenamed(t, from, to), text);
			if (renamed !== text) {
				await this.write(SETTINGS_FILE, renamed, text);
			}
		}
		await this.refreshFiles();
	}

	/** A renamed template stays its database's default and keeps repeating, see `templates:` in database.yaml */
	private async followTemplate(path: string, next: string): Promise<void> {
		const databases = this.$files
			.get()
			.filter((f) => !f.isDir && f.path.endsWith(`/${DATABASE_FILE}`))
			.map((f) => parentPath(f.path));
		const database = templateDatabase(path, databases);
		if (database == null || parentPath(path) !== parentPath(next)) {
			return;
		}
		const schemaPath = joinPath(database, DATABASE_FILE);
		const text = await this.read(schemaPath);
		const renamed = withTemplateRenamed(text, baseName(path), baseName(next));
		if (renamed !== text) {
			await this.write(schemaPath, renamed, text);
			await this.repeats.run();
		}
	}

	/** A renamed page's icon and cover in its folder of images follow the folder's new name */
	private async followImages(path: string, from: string, to: string): Promise<void> {
		const text = await this.read(path).catch(() => null);
		const file = text == null ? null : parsePageFile(text);
		if (file == null || file.isUnreadable) {
			return;
		}
		// Written like `relativeImagePath` writes them
		const [old, folder] = [from, to].map((name) => `${name.replace(/%/g, '%25')}/`) as [
			string,
			string
		];
		const set: Record<string, string> = {};
		for (const key of ['icon', 'cover'] as const) {
			const value = file.properties[key];
			if (typeof value === 'string' && value.startsWith(old)) {
				set[key] = folder + value.slice(old.length);
			}
		}
		if (Object.keys(set).length > 0 && text != null) {
			await commands.setProperties(this.root, path, { set, remove: [] }, text);
			await this.afterWrite(path);
		}
	}

	/**
	 * Deletes a page or folder and returns a function that puts it back as it was, for an Undo right after.
	 * Until a version is saved, the delete can also be reverted in Changes.
	 */
	async remove(path: string): Promise<() => Promise<void>> {
		await this.flushBelow(path);
		const below = this.$files
			.get()
			.filter((f) => !f.isDir && (f.path === path || f.path.startsWith(`${path}/`)));
		// Pages come back from their text. Attachments, such as images, aren't text, so they come back byte for byte
		// from their last version.
		const read = await Promise.all(
			below.map(async (f) => [f.path, await this.read(f.path).catch(() => null)] as const)
		);
		const contents = read.flatMap(([file, text]) => (text == null ? [] : [[file, text] as const]));
		const binaries = read.flatMap(([file, text]) => (text == null ? [file] : []));
		const open = this.$openPath.get();
		const wasOpen = open != null && (open === path || open.startsWith(`${path}/`));
		await commands.removePath(this.root, path);
		// Closes the tabs on it
		await this.refreshFiles();
		await this.versions.refresh();

		return async () => {
			// A file made again meanwhile stays as it is, and the others still come back
			for (const [file, content] of contents) {
				await commands.writeText(this.root, file, content, null).catch((error: unknown) => {
					if (!isErrorKind(error, 'createdMeanwhile')) {
						throw error;
					}
				});
			}
			for (const file of binaries) {
				await commands
					.revertChange(this.root, file)
					.catch((error: unknown) => console.error(error));
			}
			await this.refreshFiles();
			const missing = binaries.filter((file) => !this.exists(file));
			if (missing.length > 0) {
				const names = missing.length === 1 ? baseName(missing[0] ?? '') : `${missing.length} files`;
				tellError(
					"Couldn't put back every attachment",
					`${names} didn't come back. The last version still has ${missing.length === 1 ? 'it' : 'them'}.`
				);
			}
			await this.versions.refresh();
			this.$diskRevision.set((n) => n + 1);
			// Back in the tab left empty, or in a new one
			if (wasOpen && open != null) {
				this.open(open, this.$openPath.get() == null ? 'current-tab' : 'new-tab');
			}
		};
	}

	async undo(path: string): Promise<void> {
		await this.versions.undo(path);
		await this.refreshFiles();
		this.$diskRevision.set((n) => n + 1);
	}

	/** Puts a changed file back to its last version, the person's edits and agents' alike */
	async revert(path: string): Promise<void> {
		// Typing still waiting to save would otherwise land after the revert
		await this.flushBelow(path);
		// Byte for byte, so images and PDFs come back intact too
		await commands.revertChange(this.root, path);
		await this.afterDiskChange();
	}

	/**
	 * Discards a file's change: in a file agents wrote, only the agents' change, keeping the person's edits; in one
	 * only the person changed, all of it. See `commands::discard_change`.
	 */
	async discard(path: string): Promise<Discarded> {
		await this.flushBelow(path);
		const discarded = await commands.discardChange(this.root, path);
		await this.afterDiskChange();
		return discarded;
	}

	/** Discards some of a file's changes, split from `seen`, the file's text then. See `commands::discard_parts`. */
	async discardParts(path: string, seen: string, parts: DiscardedPart[]): Promise<void> {
		await this.flushBelow(path);
		try {
			await commands.discardParts(this.root, path, seen, parts);
		} finally {
			// Also when refused, so the review shows the file as it is now
			await this.afterDiskChange();
		}
	}

	/** Writes `content` as the person's edit, from `base`, the text the caller last saw, `null` for no file */
	async restore(path: string, content: string, base: string | null): Promise<void> {
		await this.flushBelow(path);
		await this.write(path, content, base);
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	/** Writes every open page's typing, such as before the window closes */
	flushAll(): Promise<void> {
		return this.flushBelow('');
	}

	private async afterDiskChange(): Promise<void> {
		await this.refreshFiles();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	// `''` is the whole workspace
	private async flushBelow(path: string): Promise<void> {
		const matching = [...this.flushers].filter(
			([p]) => path === '' || p === path || p.startsWith(`${path}/`)
		);
		await Promise.all(matching.map(([, flush]) => flush()));
	}

	// Compares without case, since macOS disks treat `Untitled.md` and `untitled.md` as one file
	private freePath(folder: string, name: string, current?: string): string {
		const taken = new Set(this.$files.get().map((f) => f.path.toLowerCase()));
		for (let n = 1; ; n++) {
			const candidate = joinPath(folder, `${n === 1 ? name : `${name} ${n}`}.md`);
			if (
				candidate === current ||
				candidate.toLowerCase() === current?.toLowerCase() ||
				!taken.has(candidate.toLowerCase())
			) {
				return candidate;
			}
		}
	}

	/**
	 * Sets up a folder without versions. An empty one, ignoring `.git` and other hidden files, gets the example
	 * workspace. A folder that already has files, such as an Obsidian vault or an unzipped export, only gets
	 * `AGENTS.md` and `.gitignore` if it lacks them, and its visible files are saved as a first version. A new
	 * `.gitignore` lists the hidden files found, such as `.obsidian/` or `.env`, so they stay out of versions.
	 * No file that is there is ever written over.
	 */
	private async setUp(): Promise<void> {
		const seed = seedFiles();
		const isEmpty = !this.$files.get().length;
		const hidden = isEmpty ? [] : hiddenEntries(await commands.changes(this.root));
		const wanted = isEmpty
			? seed
			: {
					'AGENTS.md': seed['AGENTS.md'] ?? '',
					'.gitignore': [...new Set(['.DS_Store', ...hidden])].join('\n') + '\n'
				};
		const written: string[] = [];
		for (const [path, content] of Object.entries(wanted)) {
			// A file that can't be read as text is there too
			const isThere = await commands.readText(this.root, path).then(
				() => true,
				(error: unknown) => !isErrorKind(error, 'notFound') || this.exists(path)
			);
			if (!isThere) {
				await commands.writeText(this.root, path, content, null);
				written.push(path);
			}
		}
		if (isEmpty) {
			if (written.length > 0) {
				await commands.saveVersion(this.root, written, 'Create workspace');
			}
			return;
		}
		// The files were there before Kioku, so they are the person's own, not changes to review. Hidden files
		// a `.gitignore` already there doesn't ignore stay for the person to keep or leave.
		const existing = (await commands.changes(this.root))
			.filter((change) => change.state !== 'deleted')
			.filter((change) => change.path === '.gitignore' || !isHidden(change.path));
		const paths = existing.map((change) => change.path);
		if (paths.length > 0) {
			await commands.keepChanges(
				this.root,
				existing.map((change) => ({ path: change.path, id: change.id }))
			);
			await commands.saveVersion(this.root, paths, 'Start versions');
		}
	}
}

function isHidden(path: string): boolean {
	return path.split('/').some((part) => part.startsWith('.'));
}

/** `.gitignore` lines for hidden files: a hidden folder as `name/`, a hidden file by its path */
function hiddenEntries(changes: readonly FileChange[]): string[] {
	const entries = changes
		.map((change) => change.path)
		.filter(isHidden)
		.map((path) => {
			const parts = path.split('/');
			const index = parts.findIndex((part) => part.startsWith('.'));
			const isFolder = index < parts.length - 1;
			return `${parts.slice(0, index + 1).join('/')}${isFolder ? '/' : ''}`;
		});
	return [...new Set(entries)].sort();
}

function readList(key: string): string[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
	} catch {
		return [];
	}
}

function writeList(key: string, list: string[]): void {
	try {
		localStorage.setItem(key, JSON.stringify(list));
	} catch {
		// Storage can be full or blocked; the list then lasts until the window closes
	}
}

/** Lowercase without accents, so links match titles the way the index does */
function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

/** The page part of a `[[link]]`, without heading and label */
function linkTarget(value: string): string {
	return (value.split('|')[0] ?? '').split('#')[0]?.trim() ?? '';
}
