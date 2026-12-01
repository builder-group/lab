import { createComputed, createState } from 'feature-state';
import { copyText, isoDay, tellError, toasts, tryOrTell } from '@/components';
import {
	addFileBytes,
	commands,
	isErrorKind,
	mediaUrl,
	onFilesChanged,
	SETTINGS_FILE,
	type Database,
	type Discarded,
	type FileChange,
	type FileEntry,
	type FilesChanged,
	type FileSize,
	type FromTemplate,
	type ImportSummary,
	type LastEdit,
	type LinkPreview,
	type LinkTarget,
	type NotionApiOutcome,
	type PreviewFor,
	type PropertyChanges,
	type Relocated,
	type RowPage,
	type RowQuery,
	type SchemaEdit,
	type SearchHit,
	type TrashItem,
	type TypeChange,
	type WorkspaceInfo,
	type Wrote
} from '@/environment';
import { blurActive, fileSize } from '@/lib';
import { DataHistory, type TDataStep } from './DataHistory';
import { readFavorites, readWorkspaceName } from './favorites';
import { KeyHold } from './key-hold';
import { assetFolder, imagePath, relativeImagePath } from './media-path';
import type { TOpenTarget } from './open-target';
import {
	appendBlocks,
	baseName,
	linkValue,
	pageTitle,
	parentPath,
	parsePageFile,
	setKnownTitles,
	titleOf
} from './page-file';
import { PageCx, type TPageOptions } from './PageCx';
import type { TPeekTarget } from './peek';
import { RepeatsCx } from './RepeatsCx';
import { SyncCx } from './SyncCx';
import { TabsCx } from './TabsCx';
import { hasViewOfThis, isTemplatePath, templateFolder } from './templates';
import { buildTree, findHolder, findNode, orderName, type TPageOrders } from './tree';
import { VersionsCx } from './VersionsCx';

// What an empty tab shows, as a place of `DataHistory`'s steps; no path is empty
const EMPTY_TAB = '';

/** An image to add to a workspace: a file picked in the app's dialog, or its bytes in the browser */
export type TAddedFile = { source: string } | { name: string; bytes: Uint8Array };

/** A file a page links: its size in bytes, and what that means for the workspace's backup */
export interface TFileInfo {
	size: number;
	note: FileSize;
}

/**
 * How a page just made opens, with the caret in its title: `true` in the current tab, a function opening it
 * elsewhere, such as in its view's peek, or `false` not at all
 */
export type TOpenMade = boolean | ((path: string) => void);

/**
 * A place in the sidebar: `folder`, `''` for the top level, at `index` among `others`, the names of the rest of the
 * folder as the sidebar shows them, or `null` after the pages the folder lists, as for a page dropped onto another
 */
export interface TPlace {
	folder: string;
	others: string[];
	index: number | null;
}

/** What a `[[link]]` names, and that page's icon, see `WorkspaceCx.watchLink` */
export interface TWatchedLink {
	target: LinkTarget;
	icon: string | null;
	/** Whose icon it is: the page, or the database it introduces */
	iconOwner: string | null;
	/** Whether the link names a database, by its folder or the page that introduces it */
	isDatabase: boolean;
}

/**
 * One open workspace folder: its files, its tabs, the page open in the current one and in the peek, and its versions.
 * Commands that change files go through here, see "Commands" under "Window" in docs/architecture.md.
 */
export class WorkspaceCx {
	readonly info: WorkspaceInfo;
	readonly versions: VersionsCx;
	readonly sync: SyncCx;
	readonly tabs: TabsCx;
	readonly repeats: RepeatsCx;
	readonly $files = createState<FileEntry[]>([]);
	/** The order the person put pages in, by folder, see `TPageOrders` */
	readonly $orders = createState<TPageOrders>({});
	/** Titles of pages and databases by path as Rust reads them, see `commands.pageTitles` and `titleOf` */
	readonly $fileTitles = createState<Readonly<Record<string, string>>>({});
	readonly $tree = createComputed(
		[this.$files, this.$orders, this.$fileTitles],
		([files, orders, titles]) => {
			setKnownTitles(titles);
			return buildTree(files, orders);
		}
	);

	/**
	 * The tree the sidebar shows. A database's templates are in its folder, whose pages the sidebar doesn't list:
	 * like Notion's, templates open from a database's New menu.
	 */
	readonly $pageTree = this.$tree;
	/** Every file and folder by path, see `entry` */
	private readonly $entries = createComputed(
		this.$files,
		(files) => new Map(files.map((file) => [file.path, file]))
	);
	/** The folders of the workspace's databases, those holding a database.yaml */
	readonly $databases = createComputed(
		this.$files,
		(files) => new Set(files.filter((f) => f.kind === 'database').map((f) => f.path))
	);
	/** Page and database icons by path, see `commands.pageIcons` */
	readonly $icons = createState<Record<string, string>>({});
	/** Pages and databases in the sidebar's Favorites, from `favorites:` in kioku.yaml */
	readonly $favorites = createState<string[]>([]);
	/** kioku.yaml's text as last read, `""` without one, for settings the window reads such as property types */
	readonly $settings = createState('');
	/** The workspace's name: `name:` in kioku.yaml, else its folder's name */
	readonly $name: ReturnType<typeof createState<string>>;
	/** Pages and databases opened lately, the latest first, kept per workspace on this device */
	readonly $recent: ReturnType<typeof createState<string[]>>;
	/** Bumped when pages or databases came, went or moved, so links resolve again, see `resolveLink` */
	readonly $linkRevision = createState(0);
	/** The page in the side or center peek, `null` while none is open. A page opening in the tab closes it. */
	readonly $peek = createState<TPeekTarget | null>(null);
	/**
	 * ⌘Z and ⌘⇧Z for changes to data outside the page editor, taking back only what is on screen (`isShown`), see
	 * `DataHistory`
	 */
	readonly history = new DataHistory(
		(place) => this.isShown(place),
		() => this.screen()
	);
	// The databases the views on screen show, by how many show each, see `showDatabase`
	private readonly shownDatabases = new Map<string, number>();
	/**
	 * Titles typed in a page's title but not yet its file's name, by path, so the tab, the sidebar and a database's
	 * rows show them as they are typed, as Notion does. See `showTitle`.
	 */
	readonly $titles = createState<Readonly<Record<string, string>>>({});
	/** The pages open in a tab or the peek, see `openPage` */
	readonly $pages = createState<readonly PageCx[]>([]);
	// Pages just closed, with the flush writing their last typing, see `addOpenPage`
	private readonly closing = new Map<PageCx, Promise<void>>();

	/*
	 * Pages opened but not written yet, by path: today's page that ⌘J opens before its repeat made it stays in
	 * memory until the first edit
	 */
	private readonly drafts = new Map<string, string>();
	// The last property change of each file, queued through `setProperties`
	private readonly updates = new Map<string, Promise<unknown>>();
	// Pages and folders being renamed or moved, whose tabs stay while a refresh meanwhile no longer finds them
	private readonly moving = new Set<string>();
	// Renames and moves on their way in Rust, by the path moved, which saves of typing meanwhile wait for
	private readonly relocating = new Map<string, Promise<Relocated | null>>();
	// Pages renamed or moved in this window, from their old path to their new one, until a page is made at the old one
	private readonly movedTo = new Map<string, string>();
	// Who a page is across its renames in this window, see `pageKey`
	private readonly pageKeys = new Map<string, string>();
	private pageKeyCount = 0;
	/*
	 * Paths pages were renamed or moved from, with the refresh of the file tree after the move: their typed title,
	 * `movedTo` and page key stay until the tree lists a file there again, see `forgetOldPaths`
	 */
	private readonly oldPaths = new Map<string, number>();
	// Pages just written and opened, which exist before the tree read after them lists them
	private readonly made = new Set<string>();
	// Keys typed since a new page was asked for, until its title takes them, see `holdTyping`
	private heldKeys: { path: string | null; hold: KeyHold } | null = null;
	private readonly fileListeners = new Set<(change: FilesChanged) => void>();
	private refreshingFiles: Promise<void> | null = null;
	private isFilesRefreshQueued = false;
	// Reads of the file tree asked for and the latest applied, so an answer older than one applied is dropped
	private filesAsked = 0;
	private filesApplied = 0;
	// What links name, by the linking page and the link, until pages or databases change, see `resolveLink`
	private readonly linkTargets = new Map<string, Promise<LinkTarget>>();
	private linkKey = '';
	// Links asked for in the same moment, resolved in one call per linking page
	private linkQueue: TLinkRequest[] = [];

	constructor(info: WorkspaceInfo) {
		this.info = info;
		this.$name = createState(info.name);
		this.tabs = new TabsCx(`kioku:tabs:${info.path}`);
		this.$recent = createState(readList(`kioku:recent:${info.path}`));
		this.versions = new VersionsCx(
			info.path,
			async (paths) => {
				await Promise.all(paths.map((path) => this.flushBelow(path)));
			},
			info.isWatched
		);
		this.sync = new SyncCx(info.path, this.versions);
		this.repeats = new RepeatsCx(this);
	}

	/** Opens the workspace at `path`. Rust sets up a folder without versions as it opens it. */
	static async open(path: string): Promise<WorkspaceCx> {
		const info = await commands.openWorkspace(path);
		const cx = new WorkspaceCx(info);
		// The pages due are made first, so the first open of a day reads the tree once, after them
		const made = await cx.repeats.run();
		if (made === 0) {
			await cx.refreshFiles();
		}
		// A workspace just set up opens on its first page, the example's welcome, rather than today's
		const today = info.isNew ? null : cx.repeats.$today.get();
		cx.tabs.load((p) => cx.exists(p), cx.firstPage(today));
		return cx;
	}

	mount(): () => void {
		const unmountVersions = this.versions.mount();
		const unmountSync = this.sync.mount();
		const stopFiles = onFilesChanged(this.root, (change) => this.filesChanged(change));
		const unlisten = this.info.isWatched ? () => {} : this.followPolledChanges();
		const unlistenPulls = this.versions.$pulls.listen(() => void this.refreshFiles());
		const unmountTabs = this.tabs.mount();
		const unmountRepeats = this.repeats.mount();
		// Tabs on a page deleted here, by an agent or by a pull close
		const unlistenFiles = this.$files.listen(() =>
			this.tabs.keepExisting((p) => this.exists(p) || this.isMoving(p))
		);
		const visit = (path: string | null): void => {
			if (path != null) {
				this.$recent.set((list) => [path, ...list.filter((p) => p !== path)].slice(0, 20));
				writeList(`kioku:recent:${this.root}`, this.$recent.get());
			}
		};
		visit(this.tabs.$path.get());
		const unlistenRecent = this.tabs.$path.listen(({ value }) => visit(value));
		const unlistenPeek = this.tabs.$path.listen(() => this.$peek.set(null));
		return () => {
			unlistenRecent();
			unlistenPeek();
			unmountVersions();
			unmountSync();
			unlisten();
			stopFiles();
			unlistenPulls();
			unmountTabs();
			unmountRepeats();
			unlistenFiles();
		};
	}

	get root(): string {
		return this.info.path;
	}

	/*
	 * Rust's watcher tells of changes made outside the app, a pull's included, which can add or remove files and change
	 * open pages. The app's own writes come from `pages::apply` too, but the tree and the open pages follow them where
	 * they are made, see `afterWrite`.
	 */
	private filesChanged(change: FilesChanged): void {
		if (change.external) {
			this.refreshFilesSoon();
			this.reloadPages(change.paths, null);
		}
		for (const listener of this.fileListeners) {
			listener(change);
		}
	}

	/*
	 * Without a watcher, changes made outside the app are those of the polled change list: the files whose entry moved
	 * count as changed outside, which also reads again what the app wrote itself
	 */
	private followPolledChanges(): () => void {
		let entries = new Map<string, string>();
		return this.versions.$changes.listen(({ value }) => {
			const next = new Map(
				value.map((change) => [change.path, `${change.origin}:${change.id ?? ''}`])
			);
			const paths = [...new Set([...entries.keys(), ...next.keys()])].filter(
				(path) => entries.get(path) !== next.get(path)
			);
			entries = next;
			if (paths.length > 0) {
				this.filesChanged({ root: this.root, paths, agent: null, external: true });
			}
		});
	}

	/**
	 * Calls `listener` when files of this workspace changed on disk: written by the app, or changed outside it with
	 * `external` set, such as an agent's write through `kioku mcp`, another editor or git, as Rust's watcher sees them,
	 * or the polled change list in a workspace without one. Paths are workspace-relative files and folders; a folder can
	 * mean anything below it, and `''` the whole workspace. See src-tauri/src/modules/files/watcher.rs.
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

	/**
	 * Reads the file tree, icons, orders and kioku.yaml again. Reads can overlap, such as one after a write and one
	 * after an outside change, and Rust answers them in any order, so an answer older than one applied is dropped
	 * rather than taking the tree back in time. A part that can't be read keeps what was read before.
	 */
	async refreshFiles(): Promise<void> {
		const asked = ++this.filesAsked;
		// `null` for a read that failed
		const readSettings = (): Promise<string | null> =>
			commands.readText(this.root, SETTINGS_FILE).catch((): null => null);
		// kioku.yaml is read beside the rest when the tree had it, and after the tree when it just came; a file that
		// isn't there is never asked for
		const wasListed = this.isOnDisk(SETTINGS_FILE);
		const [files, icons, titles, orders, settingsRead] = await Promise.all([
			commands.listFiles(this.root),
			commands.pageIcons(this.root).catch(logged(null)),
			commands.pageTitles(this.root).catch(logged(null)),
			commands.pageOrders(this.root).catch(logged(null)),
			wasListed ? readSettings() : undefined
		]);
		const isListed = files.some((f) => f.path === SETTINGS_FILE);
		const settings = !isListed
			? ''
			: settingsRead !== undefined
				? settingsRead
				: await readSettings();
		if (asked < this.filesApplied) {
			return;
		}
		this.filesApplied = asked;
		if (orders != null && JSON.stringify(orders) !== JSON.stringify(this.$orders.get())) {
			this.$orders.set(orders);
		}
		if (JSON.stringify(files) !== JSON.stringify(this.$files.get())) {
			this.$files.set(files);
		}
		// A page that waits in memory gives way to its file once one is made, by its repeat, `kioku mcp` or a pull
		for (const path of this.drafts.keys()) {
			if (this.isOnDisk(path)) {
				this.drafts.delete(path);
			}
		}
		this.forgetOldPaths(asked);
		// What links name changes only with pages and databases that come, go or move
		const linkKey = files
			.filter((f) => f.kind === 'page' || f.kind === 'database')
			.map((f) => f.path)
			.join('\n');
		if (linkKey !== this.linkKey) {
			this.linkKey = linkKey;
			this.linkTargets.clear();
			this.$linkRevision.set((n) => n + 1);
		}
		if (icons != null && JSON.stringify(icons) !== JSON.stringify(this.$icons.get())) {
			this.$icons.set(icons);
		}
		if (titles != null && JSON.stringify(titles) !== JSON.stringify(this.$fileTitles.get())) {
			setKnownTitles(titles);
			this.$fileTitles.set(titles);
		}

		if (settings == null) {
			console.error(`Couldn't read ${SETTINGS_FILE}, so its settings stay as they were`);
		}
		const settingsText = settings ?? this.$settings.get();
		const favorites = readFavorites(settingsText);
		if (JSON.stringify(favorites) !== JSON.stringify(this.$favorites.get())) {
			this.$favorites.set(favorites);
		}
		this.$name.set(readWorkspaceName(settingsText) ?? this.info.name);
		if (settingsText !== this.$settings.get()) {
			this.$settings.set(settingsText);
		}
	}

	/** Names the workspace in kioku.yaml; an empty name shows the folder's name again */
	async setName(name: string): Promise<void> {
		await commands.setWorkspaceName(this.root, name);
		await this.afterWrite([SETTINGS_FILE]);
		this.$name.set(name.trim() || this.info.name);
	}

	/**
	 * Sets the name versions are saved under, kept in git's settings on this device, never in the workspace. Answers
	 * the name versions now use, which `info.user` takes, so later versions count as the person's.
	 */
	async setAuthorName(name: string): Promise<string> {
		const user = await commands.setAuthorName(this.root, name);
		this.info.user = user;
		return user;
	}

	/** The pages and databases that are gone, newest first, see `commands.listTrash` */
	trash(): Promise<TrashItem[]> {
		return commands.listTrash(this.root);
	}

	/**
	 * Brings back a page or database from Trash and opens it, as Notion does. Answers where it went: the top level
	 * when the folder it was in is gone.
	 */
	async restoreFromTrash(item: TrashItem): Promise<{ path: string; isMoved: boolean }> {
		const restored = await commands.restoreFromTrash(this.root, item.path, item.version);
		await this.afterWrite([restored.path], { isTreeChanged: true });
		this.tabs.open(restored.path, this.tabs.$path.get() == null ? 'current-tab' : 'new-tab');
		return restored;
	}

	/** Takes a page or database off Trash on this device; history keeps its versions */
	deleteForever(item: TrashItem): Promise<null> {
		return commands.deleteForever(this.root, item.path, item.version);
	}

	/**
	 * Adds a page or database to Favorites, before the favorite `before` or at their end, or removes it, in
	 * kioku.yaml. A favorite added again moves there.
	 */
	async setFavorite(path: string, isFavorite: boolean, before?: string): Promise<void> {
		const favorites = await commands.setFavorite(this.root, path, isFavorite, before ?? null);
		await this.afterWrite([SETTINGS_FILE]);
		this.$favorites.set(favorites);
	}

	/**
	 * Changes the workspace's type of a property of pages outside a database, its entry in kioku.yaml's `properties:`,
	 * from the file as it is, so a change made since by another device or an agent stays (`commands.setPropertyType`).
	 * ⌘Z puts the entry back as it was.
	 */
	async setPropertyType(name: string, change: TypeChange): Promise<void> {
		const run = (async () => {
			const before = await commands.setPropertyType(this.root, name, change);
			await this.afterWrite([SETTINGS_FILE]);
			return before;
		})();
		this.recordWrite(
			run,
			{
				undo: async () => this.setPropertyType(name, { kind: 'entry', entry: await run }),
				redo: () => this.setPropertyType(name, change)
			},
			[]
		);
		await run;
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
				: await addFileBytes(this.root, folder, file.name, file.bytes);
		await this.afterWrite([path]);
		return relativeImagePath(base, path);
	}

	/**
	 * Adds a file pasted, dropped or uploaded into the page whose file is `base`, in the folder beside it, and returns
	 * how the page names it; `null` when it is refused, which a toast says. A large file is added with a note: over
	 * 50 MB it slows every sync, and over GitHub's 100 MB it stays on this Mac, or, while GitHub is the backup, isn't
	 * added at all, since it would stop the backup. See `sync::sizes`.
	 */
	async addFile(base: string, file: File): Promise<string | null> {
		const name = `“${file.name}”`;
		const size = fileSize(file.size);
		const note = await commands.fileSizeForBackup(this.root, file.size);
		if (note === 'tooLarge') {
			toasts.add({
				title: `Couldn't add ${name}`,
				description: `It's ${size}, and GitHub, where this workspace is backed up, takes files up to 100 MB. Keep it outside the workspace, or make it smaller.`,
				type: 'error'
			});
			return null;
		}
		const bytes = new Uint8Array(await file.arrayBuffer());
		const path = await addFileBytes(this.root, assetFolder(base), file.name, bytes);
		await this.afterWrite([path]);
		if (note === 'onlyHere') {
			toasts.add({
				title: `${name} stays only on this Mac`,
				description: `It's ${size}, and GitHub takes files up to 100 MB, so it can't go to a GitHub backup later.`,
				type: 'warning'
			});
		} else if (note === 'large') {
			toasts.add({
				title: `${name} is ${size}`,
				description: 'Large files make every sync slower.'
			});
		}
		return relativeImagePath(base, path);
	}

	/**
	 * What the page at `url` says about itself, for a bookmark, an embed or a mention on the page whose file is `base`,
	 * with its image and icon kept beside the page and named as the page links them, see `links::preview`
	 */
	async linkPreview(
		base: string,
		url: string,
		purpose: PreviewFor,
		replacing?: string
	): Promise<LinkPreview> {
		const old = replacing != null ? imagePath(base, replacing) : null;
		const preview = await commands.linkPreview(this.root, assetFolder(base), url, purpose, old);
		const kept = [preview.image, preview.icon, old].filter((path): path is string => path != null);
		if (kept.length > 0) {
			await this.afterWrite(kept);
		}
		return {
			...preview,
			image: preview.image != null ? relativeImagePath(base, preview.image) : null,
			icon: preview.icon != null ? relativeImagePath(base, preview.icon) : null
		};
	}

	/**
	 * The size of a file the page whose file is `base` links as `src`, and what it means for the backup; `null` for a
	 * file that isn't there
	 */
	async fileInfo(base: string, src: string): Promise<TFileInfo | null> {
		const path = imagePath(base, src);
		if (path == null) {
			return null;
		}
		try {
			const size = await commands.fileSize(this.root, path);
			return { size, note: await commands.fileSizeForBackup(this.root, size) };
		} catch (error) {
			if (isErrorKind(error, 'notFound')) {
				return null;
			}
			throw error;
		}
	}

	/** Opens a file the page whose file is `base` links as `src` in its default app, such as a PDF in Preview */
	async openFile(base: string, src: string): Promise<void> {
		const path = imagePath(base, src);
		if (path != null) {
			await commands.openFile(this.root, path);
		}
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

	/** Whether a file or folder is there, today's page waits unwritten, see `drafts`, or a page just made opens */
	exists(path: string): boolean {
		return this.drafts.has(path) || this.made.has(path) || this.isOnDisk(path);
	}

	private isOnDisk(path: string): boolean {
		return this.$entries.get().has(path);
	}

	/** The file or folder at `path` as Rust last listed it: what it is and what belongs with it */
	entry(path: string): FileEntry | null {
		return this.$entries.get().get(path) ?? null;
	}

	/**
	 * Counts the database at `folder` as on screen while a view of it shows, such as one embedded in the open page,
	 * so ⌘Z there takes back its changes. Answers how to stop counting it.
	 */
	showDatabase(folder: string): () => void {
		this.shownDatabases.set(folder, (this.shownDatabases.get(folder) ?? 0) + 1);
		return () => {
			const count = (this.shownDatabases.get(folder) ?? 1) - 1;
			if (count > 0) {
				this.shownDatabases.set(folder, count);
			} else {
				this.shownDatabases.delete(folder);
			}
		};
	}

	/**
	 * Whether `place`, a page, a database's folder or what a tab shows, is on screen: what the current tab shows, the
	 * page in the peek, or a database a view there shows. A page renamed or moved since counts at its new path.
	 */
	private isShown(place: string): boolean {
		const now = this.movedTo.get(place) ?? place;
		return (
			now === this.screen() ||
			now === this.$peek.get()?.path ||
			(this.shownDatabases.get(now) ?? 0) > 0
		);
	}

	// What the current tab shows: a page, a database, a folder, a mode or a review, or an empty tab
	private screen(): string {
		return this.tabs.$current.get().path ?? EMPTY_TAB;
	}

	/**
	 * Where a change to the pages and databases `targets` shows, for ⌘Z: those of them that are, and the place the
	 * person made it on
	 */
	private placesOf(targets: readonly (string | null)[]): string[] {
		return [
			...targets.filter((target): target is string => target != null && target !== ''),
			this.screen()
		];
	}

	// The place that shows the page at `path` among others: its database for a row, else the page it is inside
	private holderOf(path: string): string | null {
		return this.placeOf(parentPath(path));
	}

	// The place that shows what is in `folder`: the database, or the page of the folder's name; none at the top level
	private placeOf(folder: string): string | null {
		if (folder === '') {
			return null;
		}
		return this.$databases.get().has(folder) ? folder : `${folder}.md`;
	}

	// The database the page at `path` is a row of, else `null`
	private databaseOfRow(path: string): string | null {
		const folder = parentPath(path);
		return this.$databases.get().has(folder) ? folder : null;
	}

	/** Shows a page in the peek, such as a row a view opened or the row after it; `null` closes the peek */
	peek(target: TPeekTarget | null): void {
		this.$peek.set(target);
	}

	// The peek keeps showing a page renamed or moved, such as a new row named in it, and its rows follow
	private followRenameInPeek(from: string, to: string): void {
		const peek = this.$peek.get();
		if (peek == null) {
			return;
		}
		const rename = (path: string): string =>
			path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
		const path = rename(peek.path);
		const rows = peek.rows.map(rename);
		if (path !== peek.path || rows.some((row, i) => row !== peek.rows[i])) {
			this.$peek.set({ ...peek, path, rows });
		}
	}

	/** Opens any page in the side peek, as ⌥-click on a link does in Notion. It has no rows to move between. */
	peekPage(path: string): void {
		this.peek({ path, rows: [path], mode: 'side_peek' });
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
		const run = (async () => {
			await this.sendWrite(path, base, (from) =>
				commands.writeText(this.root, path, content, from)
			);
			await this.afterWrite([path]);
		})();
		// A database's or the workspace's settings, such as a view or a property; a page's text has the editor's undo
		if (base != null && /\.yaml$/i.test(path)) {
			this.recordWrite(
				run,
				{
					undo: () => this.write(path, base, content),
					redo: () => this.write(path, content, base)
				},
				[parentPath(path)]
			);
		}
		await run;
	}

	/**
	 * Records a write as it is asked for, so ⌘Z pressed while it is on its way takes it back once it lands; one that
	 * fails has nothing to take back. Its places are `targets` and the place it was asked on (`placesOf`), and with
	 * `isFollowed` also what the tab shows once it landed, for a change that opens or closes a page, such as a
	 * duplicate the tab opens.
	 */
	private recordWrite(
		run: Promise<unknown>,
		step: Omit<TDataStep, 'places'>,
		targets: readonly (string | null)[],
		isFollowed = false
	): void {
		const isWritten = run.then(
			() => true,
			() => false
		);
		const places = this.placesOf(targets);
		this.history.record({
			undo: async () => (await isWritten) && step.undo(),
			redo: () => step.redo(),
			places
		});
		if (isFollowed) {
			void isWritten.then(() => places.push(this.screen()));
		}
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
		const previous = this.updates.get(path) ?? Promise.resolve();
		const run = previous
			.catch(() => {})
			.then(async () => {
				await this.flushBelow(path);
				await this.writeDraft(path);
				const text = await commands.setProperties(this.root, path, changes, seen);
				await this.afterWrite([path], { by });
				return text;
			});
		this.updates.set(path, run);
		// A rename of a property on one page is taken back by renaming it there again, which this can't say
		if ((changes.rename ?? []).length === 0) {
			const after = Object.fromEntries(
				Object.keys(seen).map((name) => [name, changes.set?.[name] ?? null])
			);
			this.recordWrite(
				run,
				{
					undo: () => this.setProperties(path, { set: seen }, after),
					redo: () => this.setProperties(path, changes, shown)
				},
				[path, this.databaseOfRow(path)]
			);
		}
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
		const run = (async () => {
			// Its templates are renamed too
			await Promise.all([this.flushBelow(database), this.flushBelow(templateFolder(database))]);
			await commands.renameProperty(this.root, database, from, to, schema);
			await this.afterWrite([database]);
		})();
		this.recordWrite(
			run,
			{
				undo: () =>
					this.renameProperty(database, to, from, { text: schema.base, base: schema.text }),
				redo: () => this.renameProperty(database, from, to, schema)
			},
			[database]
		);
		await run;
	}

	/**
	 * Renames an option of a property in every row that has it, also inside lists, and writes `schema` in the same op,
	 * like `renameProperty`; `null` removes it
	 */
	async renameOption(
		database: string,
		property: string,
		from: string,
		to: string | null,
		schema: SchemaEdit
	): Promise<void> {
		const run = (async () => {
			await Promise.all([this.flushBelow(database), this.flushBelow(templateFolder(database))]);
			await commands.renameOption(this.root, database, property, from, to, schema);
			await this.afterWrite([database]);
		})();
		// A deleted option's values are gone from the rows, so only a rename is taken back
		if (to != null) {
			this.recordWrite(
				run,
				{
					undo: () =>
						this.renameOption(database, property, to, from, {
							text: schema.base,
							base: schema.text
						}),
					redo: () => this.renameOption(database, property, from, to, schema)
				},
				[database]
			);
		}
		await run;
	}

	/**
	 * Writes the typing of an open page from `base`, the text its editor started from. A write that landed since
	 * merges with it, and where both change the same lines the typing wins and the answer is `replaced`. See
	 * `commands::save_page`.
	 */
	async savePage(page: PageCx, content: string, base: string | null): Promise<Wrote> {
		// Typing during a rename of its page, such as right after Enter leaves a new page's title, goes to the new name
		const target = await this.pathAfterMoves(page.path);
		const wrote = await this.sendWrite(target, base, (from) =>
			commands.savePage(this.root, target, content, from)
		);
		await this.afterWrite([target], { isTyping: true, by: page });
		// Typing in Markdown mode can change the frontmatter, such as an icon or an order the sidebar shows
		if (
			base == null ||
			parsePageFile(content).rawFrontmatter !== parsePageFile(base).rawFrontmatter
		) {
			this.refreshFilesSoon();
		}
		return wrote;
	}

	/**
	 * The path the page at `path` has once the renames and moves on their way that take it along are done, also for
	 * a view that still names its old path a moment after one, so its reads and saves never ask for a file just moved
	 */
	async pathAfterMoves(path: string): Promise<string> {
		let current = path;
		for (const [moving, pending] of this.relocating) {
			if (isBelow(current, moving)) {
				const relocated = await pending;
				current = relocated == null ? current : movedPath(current, relocated.moves);
			}
		}
		return this.movedTo.get(current) ?? current;
	}

	/*
	 * Sends a write from `base`, or as a new file for a page that waits in memory. When its file was made meanwhile,
	 * by its repeat, `kioku mcp` or a pull, the file takes the draft's place, and the write goes again from the draft,
	 * the text the window read, so it merges with that file
	 */
	private async sendWrite(
		path: string,
		base: string | null,
		send: (base: string | null) => Promise<Wrote>
	): Promise<Wrote> {
		const draft = this.drafts.get(path);
		if (draft == null) {
			return send(base);
		}
		try {
			return await send(null);
		} catch (error) {
			if (!isErrorKind(error, 'createdMeanwhile')) {
				throw error;
			}
			this.drafts.delete(path);
			return send(draft);
		}
	}

	/*
	 * Every write of `WorkspaceCx` ends here, and only here is the change list asked for again after one. The
	 * written pages no longer wait in memory, the edit moves the next version's break, and open pages the write
	 * changed read their file again, but the one whose own write it was. The tree is read again before the write
	 * resolves when a path is new or `isTreeChanged`, such as after a delete or a revert, and after it otherwise, for
	 * icons, orders and kioku.yaml. The change list is read without waiting: Changes, the sidebar's marks and the views
	 * follow `versions.$changes`, and a write that waited for git's status would show its own result later, such as a
	 * property just set.
	 *
	 * A typing save reads neither: it adds no file, and leaves the change list to its `FilesChanged`, which
	 * `VersionsCx` follows
	 */
	private async afterWrite(paths: readonly string[], options: TAfterWrite = {}): Promise<void> {
		const {
			isTreeChanged = paths.some((path) => !this.isOnDisk(path)),
			isTyping = false,
			by = null,
			reload = paths
		} = options;
		for (const path of paths) {
			this.drafts.delete(path);
		}
		this.versions.noteEdit();
		this.reloadPages(reload, by);
		if (isTreeChanged) {
			await this.refreshFiles();
		} else if (!isTyping) {
			this.refreshFilesSoon();
		}
		if (!isTyping) {
			this.versions.refreshSoon();
		}
	}

	/**
	 * Has the open pages whose file one of `paths` names read it again, but `by`, whose own write it was; `''` names
	 * every file. For writes made outside `afterWrite`, such as the pages a run of repeats made.
	 */
	reloadPages(paths: readonly string[], by: PageCx | null = null): void {
		for (const page of this.$pages.get()) {
			const path = page.path;
			if (page !== by && paths.some((p) => p === '' || p === path || path.startsWith(`${p}/`))) {
				page.reload();
			}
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
	 * an outside change waiting is refused. Resolves to how to take them out again, which refuses when the page
	 * changed since, and add them again, for the editor's undo and redo of the move.
	 */
	async appendBlocks(
		path: string,
		markdown: string
	): Promise<{ undo: () => Promise<void>; redo: () => Promise<void> }> {
		const append = async (): Promise<() => Promise<void>> => {
			const target = await this.pathAfterMoves(path);
			await this.flushBelow(target);
			const before = await this.read(target);
			const after = appendBlocks(before, markdown);
			await this.write(target, after, before);
			return async () => {
				await this.flushBelow(target);
				if ((await this.read(target)) !== after) {
					throw new Error(`${pageTitle(target)} changed since, so the blocks stay there too.`);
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

	/** Imports a Notion export, saved as one version, and opens its report. See src-tauri/src/modules/import/mod.rs */
	async importNotion(sourcePath: string): Promise<ImportSummary> {
		const summary = await commands.importNotion(this.root, sourcePath);
		await this.afterWrite([summary.report], { isTreeChanged: true });
		this.tabs.open(summary.report);
		return summary;
	}

	/**
	 * Imports through Notion's API, resuming a stopped import, saved as one version, and opens its report. See
	 * src-tauri/src/modules/import/notion_api/mod.rs
	 */
	async importNotionApi(): Promise<NotionApiOutcome> {
		const outcome = await commands.notionApiImport(this.root);
		if (outcome.summary != null) {
			await this.afterWrite([outcome.summary.report], { isTreeChanged: true });
			this.tabs.open(outcome.summary.report);
		}
		return outcome;
	}

	/**
	 * Makes a row from one of a database's templates in Rust, the same as an agent's `create_from_template`, and
	 * resolves to its path. See `templates::create_from_template` in src-tauri. `open` opens it, see `TOpenMade`.
	 */
	async createFromTemplate(args: FromTemplate, open: TOpenMade = false): Promise<string> {
		if (open !== false) {
			this.holdTyping();
		}
		const { path } = await this.dropHoldOnError(commands.createFromTemplate(this.root, args));
		await this.afterMade(path, open);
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
		return commands.startFromTemplate(this.root, {
			database,
			template,
			path,
			text,
			at: isoDay(new Date())
		});
	}

	/**
	 * Makes a page in `folder` and resolves to its path, which Rust names for `title` as it names every page, with
	 * `-2` added when that is taken there; an empty title makes an untitled page, `untitled.md` with `title: ""`. It goes last among what the sidebar shows there, as in Notion, kept in the
	 * parent's `order:` (`commands.createPage`), so its title doesn't move it. `open` opens it, see `TOpenMade`.
	 */
	async createPage(
		folder: string,
		title = '',
		content = '',
		open: TOpenMade = true
	): Promise<string> {
		return this.makeIn(folder, title, open, (shown) =>
			commands.createPage(this.root, folder, title, content, shown)
		);
	}

	/**
	 * Makes a database in `folder` and resolves to its folder's path, named for `title` as a page is, holding a
	 * `database.yaml` with the title alone and one table view, as Notion starts one (`commands.createDatabase`). It
	 * goes last in the sidebar like `createPage`'s page, and `open` opens it with the caret in its title.
	 */
	async createDatabase(folder: string, title = '', open: TOpenMade = true): Promise<string> {
		return this.makeIn(folder, title, open, (shown) =>
			commands.createDatabase(this.root, folder, title, shown)
		);
	}

	/**
	 * Takes the title a page or database has at `path` now, as Kioku just wrote it, so it shows before the next read
	 * of the files' titles
	 */
	private knowTitle(path: string, title: string): void {
		const titles = { ...this.$fileTitles.get(), [path]: title };
		setKnownTitles(titles);
		this.$fileTitles.set(titles);
	}

	/**
	 * Runs `make` for a new page or database in `folder`, given what the sidebar shows there for it to go last
	 * among, then opens it as `open` says. The parent page keeps the order, so its typing is written first and it
	 * reloads after.
	 */
	private async makeIn(
		folder: string,
		title: string,
		open: TOpenMade,
		make: (shown: string[]) => Promise<string>
	): Promise<string> {
		if (open !== false) {
			this.holdTyping();
		}
		const tree = this.$pageTree.get();
		const parent = folder === '' ? null : findHolder(tree, folder);
		const shown = (folder === '' ? tree : (parent?.children ?? [])).map(orderName);
		const holder = parent?.kind === 'page' ? parent.path : null;
		if (holder != null) {
			await this.flushBelow(holder);
		}
		const path = await this.dropHoldOnError(make(shown));
		this.knowTitle(path, title);
		await this.afterMade(path, open, holder);
		return path;
	}

	/**
	 * Makes an untitled page, or a database, inside the page at `parent`, in the folder of its subpages, as `/page`
	 * and `/database` full page do in Notion, so
	 * the sidebar nests it. `place` puts the link to it, as `linkValue` writes one, in the parent's text, which is written
	 * before the new page opens with the caret in its title; the link follows the page when the title renames it.
	 */
	async createSubPage(
		parent: string,
		place: (link: string) => void,
		kind: 'page' | 'database' = 'page'
	): Promise<string> {
		const node = findNode(this.$pageTree.get(), parent);
		const folder = node != null ? node.folder : parent.replace(/\.md$/i, '');
		const open = (path: string): void => {
			place(this.linkTo(path));
			void this.flushBelow(parent).finally(() => this.tabs.open(path));
		};
		return kind === 'database'
			? this.createDatabase(folder, '', open)
			: this.createPage(folder, '', '', open);
	}

	/** How a page made in another one is linked from it, as `linkValue` writes a link among the workspace's pages */
	private linkTo(path: string): string {
		const pages = this.$files
			.get()
			.filter((file) => file.kind === 'page')
			.map((file) => file.path);
		return linkValue(path, pages);
	}

	/**
	 * Makes a page with `title` and `content` inside the page at `parent`, in the folder of its subpages, without
	 * opening it, as Notion's Turn into Page does. Resolves to the link to it, as `linkValue` writes one, and how to delete
	 * it again, wherever it went since, and bring it back, for the editor's undo and redo of the turn.
	 */
	async createPageFrom(
		parent: string,
		title: string,
		content: string
	): Promise<{ link: string; undo: () => Promise<void>; redo: () => Promise<void> }> {
		const node = findNode(this.$pageTree.get(), parent);
		const folder = node != null ? node.folder : parent.replace(/\.md$/i, '');
		const path = await this.createPage(folder, title, content, false);
		// The delete of the last undo, which a redo waits for, since the editor's ⌘⇧Z can come before it is done
		let removing: Promise<(() => Promise<void>) | null> = Promise.resolve(null);
		return {
			link: this.linkTo(path),
			undo: async () => {
				removing = this.pathAfterMoves(path).then((now) => this.removeWhole(now));
				await removing;
			},
			redo: async () => {
				const back = await removing;
				removing = Promise.resolve(null);
				await back?.();
			}
		};
	}

	/**
	 * Holds the keys typed from now until the new page about to open takes the caret in its title, which shows only
	 * once its file is written. The page left gives up the caret at once, so neither keys nor a paste reach it. Asked
	 * for by whatever makes a page to open, as early as it can.
	 */
	holdTyping(): void {
		const held = this.heldKeys;
		if (held?.path == null && held?.hold.isActive === true) {
			return;
		}
		// Those of a page whose title never took them, such as one opened in Markdown mode
		held?.hold.release();
		blurActive();
		this.heldKeys = { path: null, hold: new KeyHold() };
	}

	/**
	 * The keys held for the page or database just made at `path`, once, which its title takes with the caret; `null`
	 * for one opened any other way. The hold may have run out, and the title takes the caret all the same.
	 */
	takeHeldKeys(path: string): KeyHold | null {
		const held = this.heldKeys;
		if (held?.path !== path) {
			return null;
		}
		this.heldKeys = null;
		return held.hold;
	}

	/*
	 * A page just written opens at once, with the caret in its title taking the keys held since it was asked for. The
	 * tree is read again meanwhile, which takes longest in a big workspace, and the page counts as existing until then.
	 * `holder` is the parent page whose order Rust wrote, which reads its file again.
	 */
	private async afterMade(
		path: string,
		open: TOpenMade,
		holder: string | null = null
	): Promise<void> {
		// A page made where another was moved from is a page of its own
		this.forgetOldPath(path);
		if (open !== false) {
			if (this.heldKeys?.path === null) {
				this.heldKeys = { ...this.heldKeys, path };
			}
			this.made.add(path);
			if (open === true) {
				this.tabs.open(path);
			} else {
				open(path);
			}
		}
		try {
			// The new page reads its file as it opens
			await this.afterWrite([path], { reload: holder != null ? [holder] : [] });
		} finally {
			this.made.delete(path);
		}
	}

	/**
	 * `pending`, a step towards a page `holdTyping` holds keys for. When it fails no page opens, so the keys held for
	 * its title are dropped rather than sent to the page left.
	 */
	async dropHoldOnError<T>(pending: Promise<T>): Promise<T> {
		try {
			return await pending;
		} catch (error) {
			if (this.heldKeys?.path === null) {
				this.heldKeys.hold.release();
				this.heldKeys = null;
			}
			throw error;
		}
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
		await commands.linkRow(this.root, { database: folder, path, property, target, linked });
		await this.afterWrite([path, target]);
	}

	/**
	 * Opens today's page of the template that repeats daily. Like a page opened from search or the sidebar, and like
	 * Notion's, it opens without a caret, so keys typed before a click go nowhere rather than to a place out of sight.
	 * One its repeat hasn't made yet starts from the template and waits in memory until its first edit. A template
	 * whose frontmatter can't be read is told rather than starting the page without its properties.
	 */
	async openToday(target: TOpenTarget = 'current-tab'): Promise<void> {
		// The page left gives up the caret at once, so keys typed while today's page is read don't reach it
		const isShown = target === 'current-tab' && this.tabs.$path.get() === this.repeats.$today.get();
		if (!isShown && target !== 'background-tab') {
			blurActive();
		}
		const isStill = this.whileOnTab(target);
		await tryOrTell("Couldn't open today's page", async () => {
			const page = await this.repeats.todayPage();
			if (page == null) {
				toasts.add({
					title: 'No template repeats daily',
					description:
						"In a database, open the menu next to New, then a template's ⋯ › Repeat › Daily."
				});
				return;
			}
			const { path, text: content } = page;
			if (!this.exists(path)) {
				// A view of `this` page, such as a day's tracking, finds its rows only once the page is a file
				if (hasViewOfThis(content)) {
					await this.writeNew(path, content);
				} else {
					this.drafts.set(path, content);
				}
			}
			if (isStill()) {
				this.tabs.open(path, target);
			}
		});
	}

	/**
	 * For an open that waits on Rust: whether the person is still where they asked for it. One into the current tab
	 * that answers after they went elsewhere, such as a click in the sidebar during a slow ⌘J, would take them back.
	 */
	private whileOnTab(target: TOpenTarget): () => boolean {
		if (target !== 'current-tab') {
			return () => true;
		}
		const { id, path } = this.tabs.$current.get();
		return () => {
			const now = this.tabs.$current.get();
			return now.id === id && now.path === path;
		};
	}

	/**
	 * Opens the page a `[[link]]` in the page at `from` names, see `resolveLink`. A link to no page creates it at the
	 * top level, like Obsidian. A link more than one page fits opens none: its chip in the page asks which one.
	 */
	async openLink(value: string, openIn: TOpenTarget = 'current-tab', from = ''): Promise<void> {
		const target = linkTarget(value);
		if (target === '') {
			return;
		}
		const isStill = this.whileOnTab(openIn);
		const found = await this.resolveLink(from, value);
		if (found.kind === 'page') {
			if (isStill()) {
				this.tabs.open(found.path, openIn);
			}
			return;
		}
		if (found.kind === 'ambiguous') {
			toasts.add({
				title: `${found.paths.length} pages are called ${baseName(target)}`,
				description: 'Click the link to pick the one it means.'
			});
			return;
		}
		this.tabs.open(await this.createPage(parentPath(target), baseName(target), '', false), openIn);
	}

	/**
	 * What a `[[link]]` in the page at `from` names, through Rust's one resolver: by path, then by title among the
	 * rows of `from`'s database, then by title anywhere, without case or accents (`commands.resolveLinks`). Answers
	 * are kept until pages or databases come, go or move, and links asked for in the same moment go in one call.
	 */
	resolveLink(from: string, value: string): Promise<LinkTarget> {
		const key = `${from}\u0000${value}`;
		const known = this.linkTargets.get(key);
		if (known != null) {
			return known;
		}
		const answer = new Promise<LinkTarget>((resolve, reject) => {
			this.linkQueue.push({ from, value, resolve, reject });
			if (this.linkQueue.length === 1) {
				queueMicrotask(() => void this.resolveQueued());
			}
		});
		this.linkTargets.set(key, answer);
		answer.catch(() => this.linkTargets.delete(key));
		return answer;
	}

	private async resolveQueued(): Promise<void> {
		const queue = this.linkQueue;
		this.linkQueue = [];
		const byPage = new Map<string, TLinkRequest[]>();
		for (const request of queue) {
			byPage.set(request.from, [...(byPage.get(request.from) ?? []), request]);
		}
		await Promise.all(
			[...byPage].map(async ([from, requests]) => {
				try {
					const values = requests.map((request) => request.value);
					const targets = await commands.resolveLinks(this.root, from, values);
					requests.forEach((request, i) => request.resolve(targets[i] ?? { kind: 'missing' }));
				} catch (error) {
					requests.forEach((request) => request.reject(error));
				}
			})
		);
	}

	/**
	 * Calls `onLink` with what a `[[link]]` in the page at `from` names and that page's icon, now and whenever
	 * either changes, until the returned function is called
	 */
	watchLink(from: string, value: string, onLink: (link: TWatchedLink) => void): () => void {
		let isWatching = true;
		let last = '';
		const emit = async (): Promise<void> => {
			const target = await this.resolveLink(from, value).catch((): LinkTarget => ({
				kind: 'missing'
			}));
			const path = target.kind === 'page' ? target.path : null;
			// A database's page, such as `Daily.md` beside `Daily/`, takes the database's icon unless it has its own
			const database = path == null ? null : this.databaseOf(path);
			const icons = this.$icons.get();
			const owner = path == null ? null : icons[path] != null || database == null ? path : database;
			const icon = owner == null ? null : (icons[owner] ?? null);
			const link = { target, icon, iconOwner: owner, isDatabase: database != null };
			const key = JSON.stringify(link);
			if (isWatching && key !== last) {
				last = key;
				onLink(link);
			}
		};
		void emit();
		const unlistenIcons = this.$icons.listen(() => void emit());
		const unlistenLinks = this.$linkRevision.listen(() => void emit());
		const unlistenFiles = this.$files.listen(() => void emit());
		return () => {
			isWatching = false;
			unlistenIcons();
			unlistenLinks();
			unlistenFiles();
		};
	}

	/** The database a link's target is, by its folder or the page beside it of its name, else `null` */
	private databaseOf(path: string): string | null {
		const entry = this.entry(path);
		const folder = entry?.kind === 'page' ? entry.companion : path;
		return folder != null && this.$databases.get().has(folder) ? folder : null;
	}

	/**
	 * Points every link in the page at `path` whose target is `value`'s at the page at `target`, written with as much
	 * of its path as names only it, `[[ideas/garden-plan]]`, for an ambiguous link the person picked a page for. The
	 * open page reloads.
	 */
	async pointLink(path: string, value: string, target: string): Promise<void> {
		await this.flushBelow(path);
		const text = await this.read(path);
		const next = await commands.withLinkPointed(this.root, path, text, value, target);
		if (next !== text) {
			await this.write(path, next, text);
		}
	}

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
	 * Shows `title` as the page's title everywhere it is named while it is typed, before the rename to it is written;
	 * `null` shows the file's name again
	 */
	showTitle(path: string, title: string | null): void {
		const titles = this.$titles.get();
		if (titles[path] === (title ?? undefined)) {
			return;
		}
		const { [path]: _shown, ...rest } = titles;
		this.$titles.set(title == null ? rest : { ...rest, [path]: title });
	}

	/**
	 * A page to show in a tab or the peek. It joins the open pages while its view mounts it, so its typing is written
	 * before a command changes its file and it follows renames and other writes, see `PageCx`.
	 */
	openPage(path: string, options: TPageOptions): PageCx {
		return new PageCx(this, path, options);
	}

	/**
	 * Adds a page to the open pages until the returned function is called with the flush that writes its last typing,
	 * see `PageCx.mount`. Until that flush is done, a command that writes the typing of the open pages first waits for
	 * it too, see `flushBelow`.
	 */
	addOpenPage(page: PageCx): (flushing: Promise<void>) => void {
		this.$pages.set([...this.$pages.get(), page]);
		return (flushing) => {
			this.$pages.set(this.$pages.get().filter((p) => p !== page));
			this.closing.set(page, flushing);
			const done = (): void => {
				if (this.closing.get(page) === flushing) {
					this.closing.delete(page);
				}
			};
			void flushing.then(done, done);
		};
	}

	/**
	 * Gives a page or database a new title and returns its path then: Rust writes `title:` and renames the file to the
	 * title's slug, `untitled` for an empty one, with every link that named it (`commands.retitlePage`). The title
	 * keeps every character typed; only the file name drops what a slug can't hold.
	 */
	rename(path: string, title: string): Promise<string> {
		const before = titleOf(path);
		const run = this.relocate(path, async () => {
			const relocated = await commands.retitlePage(this.root, path, title);
			this.knowTitle(relocated.path, title);
			// Its file holds the new title now, so an open page reads it again, keeping what is typed
			return { ...relocated, rewritten: [...relocated.rewritten, relocated.path] };
		});
		// Where the page is now, followed through the undo and redo
		let current = run;
		this.recordWrite(
			run,
			{
				undo: async () => (current = Promise.resolve(await this.rename(await current, before))),
				redo: async () => (current = Promise.resolve(await this.rename(await current, title)))
			},
			[path, this.holderOf(path)],
			true
		);
		return run;
	}

	/**
	 * Moves a page or database into `folder`, `''` for the top level, and returns its new path: its own name, with
	 * `-2` added when that is taken there
	 */
	async move(path: string, folder: string): Promise<string> {
		if (parentPath(path) === folder) {
			return path;
		}
		const run = this.moveNow(path, folder);
		// Where the page is now, followed through the undo, which puts it back under its old name, and the redo
		let current = run;
		this.recordWrite(
			run,
			{
				undo: async () => (current = Promise.resolve(await this.renameTo(await current, path))),
				redo: async () => (current = Promise.resolve(await this.moveNow(await current, folder)))
			},
			[path, this.holderOf(path), this.placeOf(folder)],
			true
		);
		return run;
	}

	private moveNow(path: string, folder: string): Promise<string> {
		return this.relocate(path, () => commands.movePath(this.root, path, folder));
	}

	/**
	 * Puts a page, folder or database dragged in the sidebar at `to` and returns its new path, as one step for ⌘Z,
	 * which puts it back at `from`, where it was, under its old name. The folder's page keeps the order
	 * (`commands.placePath`), changing only the lines the place needs, so the undo leaves both parents as they were.
	 */
	place(path: string, to: TPlace, from: TPlace): Promise<string> {
		const run = this.placeNow(path, to);
		// Where the page is now, followed through the undo and redo
		let current = run;
		this.recordWrite(
			run,
			{
				undo: async () => {
					const back = await this.placeNow(await current, from);
					current = Promise.resolve(back === path ? back : await this.renameTo(back, path));
				},
				redo: async () => (current = Promise.resolve(await this.placeNow(await current, to)))
			},
			[path, this.holderOf(path), this.placeOf(to.folder)],
			true
		);
		return run;
	}

	private async placeNow(path: string, to: TPlace): Promise<string> {
		const holder = to.folder === '' ? null : `${to.folder}.md`;
		if (holder != null) {
			await this.flushBelow(holder);
		}
		return this.relocate(path, () =>
			commands.placePath(this.root, path, to.folder, to.others, to.index)
		);
	}

	/** Renames or moves a page or folder to the path `to`, such as back to where it was, and returns its new path */
	async renameTo(
		path: string,
		to: string,
		onRewritten?: (paths: string[]) => void
	): Promise<string> {
		return this.relocate(path, async () => {
			const relocated = await commands.renamePath(this.root, path, to);
			onRewritten?.(relocated.rewritten);
			return relocated;
		});
	}

	/**
	 * A copy of a page with its subpages and files, or of a database with its views, rows, files and templates, next
	 * to it, named like it with `-2`, in one op (`commands.duplicatePath`). It opens in the current tab unless
	 * `isOpened` is false, as for a row duplicated from its view, which shows it in place. ⌘Z moves the copy to Trash,
	 * and ⌘⇧Z brings it back.
	 */
	async duplicate(path: string, isOpened = true): Promise<string> {
		const run = (async () => {
			await this.flushBelow(path);
			const next = await commands.duplicatePath(this.root, path);
			await this.afterWrite([next], { isTreeChanged: true });
			if (isOpened) {
				this.tabs.open(next);
			}
			return next;
		})();
		let restore: (() => Promise<void>) | null = null;
		this.recordWrite(
			run,
			{
				undo: async () => {
					restore = await this.removeWhole(await this.pathAfterMoves(await run));
				},
				redo: async () => {
					const back = restore;
					restore = null;
					await back?.();
				}
			},
			[path, this.holderOf(path)],
			true
		);
		return run;
	}

	/** Copies the page's `file://` URL, which pastes back into a page as a link to it, see `copy-link-is-a-file-url` */
	copyLink(path: string): void {
		const url = `file://${`${this.root}/${path}`
			.split('/')
			.map((part) => encodeURIComponent(part))
			.join('/')}`;
		void copyText(url, 'link');
	}

	/**
	 * Renames or moves a page or folder through one Rust op, which takes along what belongs to it (a page's folder of
	 * subpages and images, a folder's page, a database's templates) and points links, images, database names,
	 * template settings and favorites at the new place, see `pages::rename`. Here the typing of every open page is
	 * written first, the tabs follow, and an open page whose links changed reloads.
	 */
	private async relocate(path: string, run: () => Promise<Relocated>): Promise<string> {
		const companion = this.entry(path)?.companion ?? path;
		let relocated: Relocated | null = null;
		let settle = (_done: Relocated | null): void => {};
		this.moving.add(path).add(companion);
		try {
			// Every open page's typing first, not only the moved pages': the move rewrites links and views in pages that
			// name it, as they are on disk, so a link just typed and not written yet would keep the old name
			await this.flushBelow('');
			// The open page keeps its editor while its file moves, so typing goes on there. Its saves meanwhile wait for
			// the move and go to the new path, see `savePage`.
			this.relocating.set(path, new Promise((resolve) => (settle = resolve)));
			relocated = await run();
		} finally {
			this.relocating.delete(path);
			settle(relocated);
			if (relocated == null) {
				this.moving.delete(path);
				this.moving.delete(companion);
			}
		}
		// Before the files refresh, which would close tabs on the old paths
		const old: string[] = [];
		for (const { from, to } of relocated.moves) {
			this.followMovedTo(from, to);
			old.push(from, ...this.followPageKeys(from, to));
			this.tabs.followRename(from, to);
			this.followRenameInPeek(from, to);
		}
		// Open pages keep their editor and go on saving and reading at their new path
		for (const page of this.$pages.get()) {
			const moved = movedPath(page.path, relocated.moves);
			if (moved !== page.path) {
				page.follow(moved);
			}
		}
		this.keepOldPaths(
			old,
			relocated.moves.map((move) => move.to)
		);
		this.moving.delete(path);
		this.moving.delete(companion);
		await this.afterWrite(
			relocated.moves.map((move) => move.to),
			{ isTreeChanged: true, reload: relocated.rewritten }
		);
		// A renamed template keeps repeating under its new name
		if (relocated.moves.some(({ from, to }) => isTemplatePath(from) || isTemplatePath(to))) {
			await this.repeats.run();
		}
		return relocated.path;
	}

	// Remembers where a page went, see `pathAfterMoves`; a page that takes its new path is no longer the one moved
	private followMovedTo(from: string, to: string): void {
		for (const [old, now] of this.movedTo) {
			if (now === from) {
				this.movedTo.set(old, to);
			}
		}
		this.movedTo.delete(to);
		this.movedTo.set(from, to);
	}

	/*
	 * The pages below `from` keep who they are at their new paths. The old paths keep it too until every list shows
	 * the new ones, such as the sidebar before its tree is read again, so their rows stay; answers those old paths.
	 */
	private followPageKeys(from: string, to: string): string[] {
		const old: string[] = [];
		for (const [path, key] of [...this.pageKeys]) {
			if (isBelow(path, from)) {
				this.pageKeys.set(movedPath(path, [{ from, to }]), key);
				old.push(path);
			}
		}
		return old;
	}

	/*
	 * A title typed stays shown for its old path after the rename, `movedTo` leads from it and its page key stays, since
	 * a list can still show the old path a while, such as a database's rows until they are read again. They go once a
	 * read of the tree asked after the move lists a file there again, such as a page made there by an agent, or a page
	 * is made there here (`afterMade`). A path moved back to is no longer old.
	 */
	private keepOldPaths(paths: readonly string[], movedTo: readonly string[]): void {
		for (const path of this.oldPaths.keys()) {
			if (movedTo.some((to) => path === to || path.startsWith(`${to}/`))) {
				this.oldPaths.delete(path);
				// Its file's name is its title again, such as after ⌘Z took a rename back, not what was typed before
				this.showTitle(path, null);
			}
		}
		for (const path of paths) {
			this.oldPaths.set(path, this.filesAsked);
		}
	}

	// See `keepOldPaths`; `asked` is the read of the tree just applied
	private forgetOldPaths(asked: number): void {
		for (const [path, since] of this.oldPaths) {
			if (asked > since && this.isOnDisk(path)) {
				this.forgetOldPath(path);
			}
		}
	}

	private forgetOldPath(path: string): void {
		this.oldPaths.delete(path);
		this.showTitle(path, null);
		this.movedTo.delete(path);
		this.pageKeys.delete(path);
	}

	private isMoving(path: string): boolean {
		for (const moving of this.moving) {
			if (path === moving || path.startsWith(`${moving}/`)) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Deletes a page or folder and returns a function that puts it back as it was, for an Undo right after.
	 * Until a version is saved, the delete can also be reverted in Changes.
	 */
	remove(path: string): Promise<() => Promise<void>> {
		const run = this.removeNow(path);
		// Recorded as asked for, so ⌘Z pressed while the delete is on its way brings the page back once it is gone
		let restore = run.catch(() => null);
		this.recordWrite(
			run,
			{
				undo: async () => {
					await (
						await restore
					)?.();
				},
				redo: async () => {
					restore = Promise.resolve(await this.removeNow(path));
				}
			},
			[path, this.holderOf(path)],
			true
		);
		return run;
	}

	/**
	 * Deletes a page with its folder of subpages and images, or a database with the page of its name, as Move to
	 * Trash does, and returns a function that puts them back
	 */
	private async removeWhole(path: string): Promise<() => Promise<void>> {
		const companion = this.entry(path)?.companion;
		const restores = [await this.removeNow(path)];
		if (companion != null && this.exists(companion)) {
			restores.push(await this.removeNow(companion));
		}
		return async () => {
			for (const restore of restores) {
				await restore();
			}
		};
	}

	private async removeNow(path: string): Promise<() => Promise<void>> {
		await this.flushBelow(path);
		const open = this.tabs.$path.get();
		const wasOpen = open != null && (open === path || open.startsWith(`${path}/`));
		// The files Undo brings back are those Rust deleted, also one an agent added since the tree was read
		let below: string[];
		try {
			below = await commands.removePath(this.root, path);
		} finally {
			// Closes the tabs on what is gone, whose pages have nothing to read, also after a delete that stopped
			// halfway, whose files gone are in Changes
			await this.afterWrite([path], { isTreeChanged: true, reload: [] });
		}

		const restore = async (): Promise<void> => {
			// Each file comes back byte for byte as it was deleted, from the trust record, with who made what. A file
			// made again meanwhile stays as it is, and the others still come back.
			const back = await commands.bringBack(this.root, below).catch((error: unknown) => {
				tellError("Couldn't undo the delete", error);
				return null;
			});
			await this.afterWrite(below, { isTreeChanged: true });
			const missing = below.filter((file) => !this.exists(file));
			if (back != null && missing.length > 0) {
				const names = missing.length === 1 ? baseName(missing[0] ?? '') : `${missing.length} files`;
				tellError(
					"Couldn't put back every file",
					`${names} didn't come back, since a version was saved after the delete.`
				);
			}
			// Back in the tab left empty, or in a new one
			if (wasOpen && open != null) {
				this.tabs.open(open, this.tabs.$path.get() == null ? 'current-tab' : 'new-tab');
			}
		};
		return restore;
	}

	/**
	 * Keeps outside changes as your own, each only while its file is still what was reviewed. Resolves to the paths
	 * that changed again since, which stay for review with their new diff. See `commands::keep_changes`.
	 */
	async keep(changes: FileChange[]): Promise<string[]> {
		const skipped = await commands.keepChanges(
			this.root,
			changes.map((c) => ({ path: c.path, id: c.id }))
		);
		// The files stay as they are, so open pages have nothing to read
		await this.afterWrite(
			changes.map((c) => c.path),
			{ reload: [] }
		);
		return skipped;
	}

	/** Undoes a file's outside change, back to your own last text. See `commands::undo_change`. */
	async undoOutsideChange(path: string): Promise<void> {
		await commands.undoChange(this.root, path);
		await this.afterWrite([path], { isTreeChanged: true });
	}

	/** Puts a changed file back to its last version, the person's edits and agents' alike */
	async revert(path: string): Promise<void> {
		// Typing still waiting to save would otherwise land after the revert
		await this.flushBelow(path);
		// Byte for byte, so images and PDFs come back intact too
		await commands.revertChange(this.root, path);
		await this.afterWrite([path], { isTreeChanged: true });
	}

	/**
	 * Discards a file's change: in a file agents wrote, only the agents' change, keeping the person's edits; in one
	 * only the person changed, all of it. See `commands::discard_change`.
	 */
	async discard(path: string): Promise<Discarded> {
		await this.flushBelow(path);
		const discarded = await commands.discardChange(this.root, path);
		await this.afterWrite([path], { isTreeChanged: true });
		return discarded;
	}

	/**
	 * Discards some of a file's parts by id, as `change_parts` split them from `seen`, the file's blob then. See
	 * `commands::discard_parts`.
	 */
	async discardParts(path: string, seen: string, ids: string[]): Promise<void> {
		await this.flushBelow(path);
		try {
			await commands.discardParts(this.root, path, seen, ids);
		} finally {
			// Also when refused, so the review shows the file as it is now
			await this.afterWrite([path], { isTreeChanged: true });
		}
	}

	/** Writes `content` as the person's edit, from `base`, the text the caller last saw, `null` for no file */
	async restore(path: string, content: string, base: string | null): Promise<void> {
		await this.flushBelow(path);
		await this.write(path, content, base);
	}

	/** Writes every open page's typing, such as before the window closes */
	flushAll(): Promise<void> {
		return this.flushBelow('');
	}

	// Writes the typing of the open pages at or below `path`, `''` the whole workspace, and of those just closed there
	private async flushBelow(path: string): Promise<void> {
		const isMatching = (page: PageCx): boolean =>
			path === '' || page.path === path || page.path.startsWith(`${path}/`);
		const open = this.$pages
			.get()
			.filter(isMatching)
			.map((page) => page.flush());
		const closing = [...this.closing]
			.filter(([page]) => isMatching(page))
			.map(([, flushing]) => flushing.catch(() => undefined));
		await Promise.all([...open, ...closing]);
	}
}

/** Whether `path` is `folder`, below it, or its page beside it, which moves with it */
function isBelow(path: string, folder: string): boolean {
	return path === folder || path.startsWith(`${folder}/`) || path === `${folder}.md`;
}

/** Where `path` is after `moves`, each moving a page or folder with what is below it */
function movedPath(path: string, moves: readonly { from: string; to: string }[]): string {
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

// For decoration a failed read can do without, such as icons: logs the error and answers `fallback`
function logged<T>(fallback: T): (error: unknown) => T {
	return (error) => {
		console.error(error);
		return fallback;
	};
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

interface TAfterWrite {
	/** Reads the tree again before the write resolves, by default when a written path is new to it */
	isTreeChanged?: boolean;
	/** A typing save, which leaves the tree and the change list to its `FilesChanged` */
	isTyping?: boolean;
	/** The open page whose own write it was, which has the text and doesn't read it again */
	by?: PageCx | null;
	/** The files whose open pages read them again, by default every written path */
	reload?: readonly string[];
}

interface TLinkRequest {
	from: string;
	value: string;
	resolve: (target: LinkTarget) => void;
	reject: (error: unknown) => void;
}

/** The page part of a `[[link]]`, without heading and label */
function linkTarget(value: string): string {
	return (value.split('|')[0] ?? '').split('#')[0]?.trim() ?? '';
}
