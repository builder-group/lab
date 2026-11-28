import { createComputed, createState } from 'feature-state';
import {
	host,
	type TAddedFile,
	type TChange,
	type TFileEntry,
	type TImportSummary,
	type TLastEdit,
	type TRowPage,
	type TRowQuery,
	type TSearchHit,
	type TWorkspaceInfo
} from '@/environment';
// Note: imported directly because the versions module's panels use this module's provider
import { VersionsCx } from '../versions/VersionsCx';
import { readFavorites, withFavorite, withFavoritesRenamed, withJournal } from './favorites';
import { isImageIcon } from './icons';
import { assetFolder, relativeImagePath } from './media-path';
import {
	appendBlocks,
	baseName,
	fileNameFromTitle,
	joinPath,
	pageTitle,
	parentPath,
	parsePageFile,
	serializePageFile,
	withProperty
} from './page-file';
import { reviewPlace, type TReviewTarget } from './review-place';
import { seedFiles } from './seed';
import { TabsCx, type TOpenTarget } from './TabsCx';
import { tellError, tryOrTell } from './tell';
import {
	instantiateTemplate,
	isoDate,
	isoWeek,
	journalDatabase,
	parseSettings,
	renderTemplate,
	SETTINGS_FILE,
	TEMPLATE_FOLDER,
	templatePath,
	weekRange,
	type TJournalKind,
	type TWorkspaceSettings
} from './templates';
import { buildTree } from './tree';

/** One open workspace folder: its files, its tabs and the page open in the current one, and its versions */
export class WorkspaceCx {
	readonly info: TWorkspaceInfo;
	readonly versions: VersionsCx;
	readonly tabs: TabsCx;
	readonly $files = createState<TFileEntry[]>([]);
	readonly $tree = createComputed(this.$files, buildTree);
	/** Page and database icons by path, see `host.pageIcons` */
	readonly $icons = createState<Record<string, string>>({});
	/** Pages and databases in the sidebar's Favorites, from `favorites:` in kioku.yaml */
	readonly $favorites = createState<string[]>([]);
	/** Pages and databases opened lately, the latest first, kept per workspace on this device */
	readonly $recent: ReturnType<typeof createState<string[]>>;
	/** Bumped when the app itself changes files on disk, such as an undo, so open views reload */
	readonly $diskRevision = createState(0);
	/** The folders or databases Today and the weekly review use, from `journal:` in kioku.yaml */
	readonly $journal = createState<TWorkspaceSettings['journal']>({ daily: null, weekly: null });
	/** Today was asked for without a daily journal, so the shell offers to set one up */
	readonly $isJournalSetupOpen = createState(false);

	// Open pages register how to write their unsaved typing, so a rename or delete never races it
	private readonly flushers = new Map<string, () => Promise<void>>();
	/*
	 * Journal pages opened but not written yet, by path: a new day's page from its template stays in memory until
	 * the first edit, so opening Today makes no file and nothing to save in a version
	 */
	private readonly drafts = new Map<string, string>();
	// The page whose editor takes the caret once it shows, such as a journal page just opened
	private bodyFocus: string | null = null;

	constructor(info: TWorkspaceInfo) {
		this.info = info;
		this.tabs = new TabsCx(`kioku:tabs:${info.path}`);
		this.$recent = createState(readList(`kioku:recent:${info.path}`));
		this.versions = new VersionsCx(info.path, async (paths) => {
			await Promise.all(paths.map((path) => this.flushBelow(path)));
		});
	}

	static async open(path: string): Promise<WorkspaceCx> {
		const info = await host.openWorkspace(path);
		const cx = new WorkspaceCx(info);
		await cx.refreshFiles();
		if (info.isNew) {
			await cx.setUp();
			await cx.refreshFiles();
		}
		cx.tabs.load((p) => cx.exists(p), cx.firstPage(cx.journalPath('daily', new Date())));
		return cx;
	}

	mount(): () => void {
		const unmountVersions = this.versions.mount();
		// Outside changes can add or remove files, so the tree follows the change list
		const unlisten = this.versions.$changes.listen(() => void this.refreshFiles());
		const unlistenPulls = this.versions.$pulls.listen(() => {
			void this.refreshFiles();
			this.$diskRevision.set((n) => n + 1);
		});
		const unmountTabs = this.tabs.mount();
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
			unlistenPulls();
			unmountTabs();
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

	async refreshFiles(): Promise<void> {
		const [files, icons] = await Promise.all([
			host.listFiles(this.root),
			host.pageIcons(this.root).catch(() => this.$icons.get())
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
		const { journal } = parseSettings(settingsText);
		if (JSON.stringify(journal) !== JSON.stringify(this.$journal.get())) {
			this.$journal.set(journal);
		}
	}

	/** Points Today, or the weekly review, at a folder or database in kioku.yaml */
	async setJournal(kind: TJournalKind, folder: string): Promise<void> {
		const text = this.exists(SETTINGS_FILE) ? await this.read(SETTINGS_FILE) : '';
		await this.write(SETTINGS_FILE, withJournal(text, kind, folder));
		await this.refreshFiles();
	}

	/** Adds a page or database to Favorites, or removes it, in kioku.yaml */
	async setFavorite(path: string, isFavorite: boolean): Promise<void> {
		const text = this.exists(SETTINGS_FILE) ? await this.read(SETTINGS_FILE) : '';
		await this.write(SETTINGS_FILE, withFavorite(text, path, isFavorite));
		this.$favorites.set(readFavorites(withFavorite(text, path, isFavorite)));
	}

	/** When a page or database last changed and by whom, see `host.lastEdit` */
	lastEdit(path: string): Promise<TLastEdit | null> {
		return host.lastEdit(this.root, path);
	}

	/** When lines of a page as the editor holds it last changed and by whom, see `host.blockEdit` */
	blockEdit(path: string, text: string, from: number, to: number): Promise<TLastEdit | null> {
		return host.blockEdit(this.root, path, text, from, to);
	}

	/**
	 * Adds an image for the page or database whose file is `base`, such as an uploaded icon or cover, in the
	 * folder beside the page, and returns how its frontmatter names it
	 */
	async addImage(base: string, file: TAddedFile): Promise<string> {
		const path = await host.addFile(this.root, assetFolder(base), file);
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
	 * The page to show when no saved tab is left: today's journal page, then the first page in the sidebar. Never
	 * a page that isn't there, which would show as an empty editor.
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

	/** Whether a file or folder is there, or a journal page waits unwritten, see `drafts` */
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

	openReview(review: TReviewTarget, target: TOpenTarget = 'current-tab'): void {
		this.tabs.open(reviewPlace(review), target);
	}

	queryRows(query: TRowQuery): Promise<TRowPage> {
		return host.queryRows(this.root, query);
	}

	search(text: string, limit = 20): Promise<TSearchHit[]> {
		return host.search(this.root, text, limit);
	}

	/** A URL for an image file in the workspace */
	mediaUrl(path: string): string {
		return host.mediaUrl(this.root, path);
	}

	read(path: string): Promise<string> {
		const draft = this.drafts.get(path);
		return draft != null ? Promise.resolve(draft) : host.readText(this.root, path);
	}

	async write(path: string, content: string): Promise<void> {
		await host.writeText(this.root, path, content);
		this.drafts.delete(path);
		this.versions.noteEdit();
		if (!this.isOnDisk(path)) {
			await this.refreshFiles();
		}
	}

	// Writes a journal page that only waits in memory, before something other than its editor changes it
	private async writeDraft(path: string): Promise<void> {
		const draft = this.drafts.get(path);
		if (draft != null) {
			await this.write(path, draft);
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
		await this.write(path, after);
		this.$diskRevision.set((n) => n + 1);
		return async () => {
			await this.flushBelow(path);
			if ((await this.read(path)) !== after) {
				throw new Error(`${pageTitle(path)} changed since, so the blocks stay there too.`);
			}
			await this.write(path, before);
			this.$diskRevision.set((n) => n + 1);
		};
	}

	/** Imports a Notion export, saved as one version, and opens its report. See src-tauri/src/import/mod.rs */
	async importNotion(sourcePath: string): Promise<TImportSummary> {
		const summary = await host.importNotion(this.root, sourcePath);
		await this.refreshFiles();
		await this.versions.refresh();
		this.open(summary.report);
		return summary;
	}

	async createPage(
		folder: string,
		title = 'Untitled',
		content = '',
		shouldOpen = true
	): Promise<string> {
		const path = this.freePath(folder, fileNameFromTitle(title));
		await this.write(path, content);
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
		await host.linkRow(this.root, folder, path, property, target, linked);
		this.versions.noteEdit();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	// A template whose frontmatter can't be read is told rather than starting the page without its properties
	async openToday(target: TOpenTarget = 'current-tab'): Promise<void> {
		await tryOrTell("Couldn't open today's page", () =>
			this.openJournal('daily', new Date(), target)
		);
	}

	async openWeeklyReview(): Promise<void> {
		await tryOrTell("Couldn't open this week's review", () =>
			this.openJournal('weekly', new Date())
		);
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

	/** Where today's page or this week's review lives, from `journal:` in kioku.yaml; `null` when not set up */
	journalPath(kind: TJournalKind, date: Date): string | null {
		const folder = this.$journal.get()[kind];
		if (folder == null) {
			return null;
		}
		return joinPath(folder, `${kind === 'daily' ? isoDate(date) : isoWeek(date)}.md`);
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
		await this.write(next, await this.read(path));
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
		await host.renamePath(this.root, path, next);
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
			await host.renamePath(this.root, companion, nextCompanion);
			this.tabs.followRename(companion, nextCompanion);
			moves.push([companion, nextCompanion]);
		}
		const hasMovedImages = isPage && moves.length > 1 && baseName(path) !== baseName(next);
		if (hasMovedImages) {
			await this.followImages(next, baseName(path), baseName(next));
		}
		if (this.exists(SETTINGS_FILE)) {
			const text = await this.read(SETTINGS_FILE);
			const renamed = moves.reduce((t, [from, to]) => withFavoritesRenamed(t, from, to), text);
			if (renamed !== text) {
				await this.write(SETTINGS_FILE, renamed);
			}
		}
		await this.refreshFiles();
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
		let next = file;
		for (const key of ['icon', 'cover'] as const) {
			const value = next.properties[key];
			if (typeof value === 'string' && value.startsWith(old)) {
				next = withProperty(next, key, folder + value.slice(old.length));
			}
		}
		if (next !== file) {
			await this.write(path, serializePageFile(next));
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
		await host.removePath(this.root, path);
		// Closes the tabs on it
		await this.refreshFiles();
		await this.versions.refresh();

		return async () => {
			for (const [file, content] of contents) {
				await host.writeText(this.root, file, content);
			}
			for (const file of binaries) {
				await host.revertChange(this.root, file).catch((error: unknown) => console.error(error));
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

	/** Puts one of your edited files back to its last version */
	async revert(path: string): Promise<void> {
		// Typing still waiting to save would otherwise land after the revert
		await this.flushBelow(path);
		// Byte for byte, so images and PDFs come back intact too
		await host.revertChange(this.root, path);
		await this.refreshFiles();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	async restore(path: string, content: string): Promise<void> {
		await this.flushBelow(path);
		await this.write(path, content);
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	/**
	 * Opens today's page or this week's review with the caret in its text. A new one starts from a template and
	 * waits in memory until its first edit: in a journal database, the database's default template with its first
	 * date property set to the day or the week; in a plain folder, `Templates/Daily.md` or
	 * `Templates/Weekly review.md`. Without a daily journal in kioku.yaml, Today offers to set one up.
	 */
	private async openJournal(
		kind: TJournalKind,
		date: Date,
		target: TOpenTarget = 'current-tab'
	): Promise<void> {
		const folder = this.$journal.get()[kind];
		const path = this.journalPath(kind, date);
		if (folder == null || path == null) {
			if (kind === 'daily') {
				this.$isJournalSetupOpen.set(true);
				return;
			}
			throw new Error(
				'No weekly journal is set up. Name its folder as `journal: weekly:` in kioku.yaml.'
			);
		}
		if (!this.exists(path)) {
			const schema = await this.read(joinPath(folder, 'database.yaml')).catch(() => null);
			const content = await this.journalContent(kind, date, path, folder, schema);
			// A view of `this` page, such as a weekly review's days, finds its rows only once the page is a file
			if (/```kioku-view[^`]*\bthis\b/.test(content)) {
				await this.write(path, content);
			} else {
				this.drafts.set(path, content);
			}
		}
		this.bodyFocus = path;
		this.open(path, target);
	}

	private async journalContent(
		kind: TJournalKind,
		date: Date,
		path: string,
		folder: string | null,
		schema: string | null
	): Promise<string> {
		if (folder == null || schema == null) {
			const name = kind === 'daily' ? 'Daily.md' : 'Weekly review.md';
			const source = await this.read(joinPath(TEMPLATE_FOLDER, name)).catch(() => '');
			return renderTemplate(source, date, pageTitle(path));
		}
		const { defaultTemplate, dateProperty } = journalDatabase(schema);
		const text =
			defaultTemplate == null
				? null
				: await this.read(templatePath(folder, defaultTemplate)).catch(() => null);
		const page =
			text == null ? { properties: {}, body: '' } : instantiateTemplate(text, date, baseName(path));
		const properties =
			dateProperty == null
				? page.properties
				: {
						...page.properties,
						[dateProperty]: kind === 'daily' ? isoDate(date) : weekRange(date)
					};
		return serializePageFile({
			properties,
			rawFrontmatter: null,
			isUnreadable: false,
			body: page.body
		});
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
		const seed = seedFiles(new Date());
		const isEmpty = !this.$files.get().length;
		const hidden = isEmpty ? [] : hiddenEntries(await host.changes(this.root));
		const wanted = isEmpty
			? seed
			: {
					'AGENTS.md': seed['AGENTS.md'] ?? '',
					'.gitignore': [...new Set(['.DS_Store', ...hidden])].join('\n') + '\n'
				};
		const written: string[] = [];
		for (const [path, content] of Object.entries(wanted)) {
			const isThere = await host.readText(this.root, path).then(
				() => true,
				() => this.exists(path)
			);
			if (!isThere) {
				await host.writeText(this.root, path, content);
				written.push(path);
			}
		}
		if (isEmpty) {
			if (written.length > 0) {
				await host.saveVersion(this.root, written, 'Create workspace');
			}
			return;
		}
		// The files were there before Kioku, so they are the person's own, not changes to review. Hidden files
		// a `.gitignore` already there doesn't ignore stay for the person to keep or leave.
		const existing = (await host.changes(this.root))
			.filter((change) => change.state !== 'deleted')
			.filter((change) => change.path === '.gitignore' || !isHidden(change.path));
		const paths = existing.map((change) => change.path);
		if (paths.length > 0) {
			await host.keepChanges(
				this.root,
				existing.map((change) => ({ path: change.path, id: change.id }))
			);
			await host.saveVersion(this.root, paths, 'Start versions');
		}
	}
}

function isHidden(path: string): boolean {
	return path.split('/').some((part) => part.startsWith('.'));
}

/** `.gitignore` lines for hidden files: a hidden folder as `name/`, a hidden file by its path */
function hiddenEntries(changes: readonly TChange[]): string[] {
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
