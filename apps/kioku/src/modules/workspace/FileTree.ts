import { createComputed, createState } from 'feature-state';
import { commands, SETTINGS_FILE, type DatabaseProperty, type FileEntry } from '@/environment';
import { readFavorites, readWorkspaceName } from './favorites';
import { shownTitle } from './page-file';
import { buildTree, type TPageOrders } from './tree';

/**
 * The workspace's files as Rust last listed them, and what is read beside them: the sidebar's orders, the titles and
 * icons of pages and databases, and kioku.yaml's favorites and name. Reads can overlap, such as one after a write and
 * one after an outside change, and Rust answers them in any order, so an answer older than one applied is dropped
 * rather than taking the tree back in time. A part that can't be read keeps what was read before.
 *
 * The window's titles are the ones read here: every page and database has one from Rust, a plain folder is called by
 * its name, and a path gone since keeps the title it had, see `titleOf`.
 */
export class FileTree {
	readonly $files = createState<FileEntry[]>([]);
	/** The order the person put pages in, by folder, see `TPageOrders` */
	readonly $orders = createState<TPageOrders>({});
	/** Titles of pages and databases by path as Rust reads them, see `commands.pageTitles` and `titleOf` */
	readonly $fileTitles = createState<Readonly<Record<string, string>>>({});
	/**
	 * The sidebar's tree. A database's rows and templates are in its folder, whose pages the sidebar doesn't list: like
	 * Notion's, rows show in its views and templates open from its New menu.
	 */
	readonly $tree = createComputed(
		[this.$files, this.$orders, this.$fileTitles],
		([files, orders]) => buildTree(files, orders, (path) => this.pageTitle(path))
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
	/** kioku.yaml's text as last read, `""` without one */
	readonly $settings = createState('');
	/** The workspace's types of the properties of pages outside a database, from kioku.yaml, as Rust reads them */
	readonly $plainTypes = createState<DatabaseProperty[]>([]);
	/** The workspace's name: `name:` in kioku.yaml, else its folder's name */
	readonly $name: ReturnType<typeof createState<string>>;

	// Every file and folder by path, see `entry`
	private readonly $entries = createComputed(
		this.$files,
		(files) => new Map(files.map((file) => [file.path, file]))
	);
	// The titles of paths gone since, as they were last read, so what names a page just moved or deleted, such as its
	// toast, its row in Changes or its review, names it by its title; the oldest go first past `FORMER_TITLES`
	private readonly formerTitles = new Map<string, string>();
	private refreshing: Promise<void> | null = null;
	private isRefreshQueued = false;
	// Reads asked for and the latest applied, so an answer older than one applied is dropped
	private asked = 0;
	private applied = 0;

	/**
	 * `onListed` runs once a read's file list is applied, before its icons, titles and settings, with the read's
	 * number, see `lastAsked`
	 */
	constructor(
		private readonly root: string,
		private readonly folderName: string,
		private readonly onListed: (read: number) => void
	) {
		this.$name = createState(folderName);
	}

	/** The number of the read asked for last; a later read's answer is newer than anything known now */
	get lastAsked(): number {
		return this.asked;
	}

	/** Whether Rust last listed a file or folder at `path` */
	has(path: string): boolean {
		return this.$entries.get().has(path);
	}

	/** The file or folder at `path` as Rust last listed it: what it is and what belongs with it */
	entry(path: string): FileEntry | null {
		return this.$entries.get().get(path) ?? null;
	}

	/**
	 * A page's or database's title as written, `""` for an untitled one, as Rust reads it (`commands.pageTitles`); for a
	 * path gone since, the title it had. A plain folder, and a path Rust never read, such as one only an old version
	 * had, is called by its name.
	 */
	titleOf(path: string): string {
		return (
			this.$fileTitles.get()[path] ?? this.formerTitles.get(path) ?? path.split('/').pop() ?? path
		);
	}

	/** A page's title as it shows, see `shownTitle`. The workspace's `kioku.yaml` is its settings. */
	pageTitle(path: string): string {
		return path === SETTINGS_FILE ? 'Workspace settings' : shownTitle(this.titleOf(path));
	}

	/** Reads the files and what goes with them again, see the class */
	async refresh(): Promise<void> {
		const asked = ++this.asked;
		// `null` for a read that failed
		const readSettings = (): Promise<string | null> =>
			commands.readText(this.root, SETTINGS_FILE).catch((): null => null);
		// kioku.yaml is read beside the rest when the tree had it, and after the tree when it just came; a file that
		// isn't there is never asked for
		const wasListed = this.has(SETTINGS_FILE);
		const [files, icons, titles, orders, plainTypes, settingsRead] = await Promise.all([
			commands.listFiles(this.root),
			commands.pageIcons(this.root).catch(logged(null)),
			commands.pageTitles(this.root).catch(logged(null)),
			commands.pageOrders(this.root).catch(logged(null)),
			commands.plainPropertyTypes(this.root).catch(logged(null)),
			wasListed ? readSettings() : undefined
		]);
		const isListed = files.some((f) => f.path === SETTINGS_FILE);
		const settings = !isListed
			? ''
			: settingsRead !== undefined
				? settingsRead
				: await readSettings();
		if (asked < this.applied) {
			return;
		}
		this.applied = asked;
		if (orders != null && JSON.stringify(orders) !== JSON.stringify(this.$orders.get())) {
			this.$orders.set(orders);
		}
		if (!isSameList(files, this.$files.get())) {
			this.$files.set(files);
		}
		this.onListed(asked);
		if (icons != null && JSON.stringify(icons) !== JSON.stringify(this.$icons.get())) {
			this.$icons.set(icons);
		}
		if (titles != null && JSON.stringify(titles) !== JSON.stringify(this.$fileTitles.get())) {
			this.takeTitles(titles);
		}
		if (
			plainTypes != null &&
			JSON.stringify(plainTypes) !== JSON.stringify(this.$plainTypes.get())
		) {
			this.$plainTypes.set(plainTypes);
		}

		if (settings == null) {
			console.error(`Couldn't read ${SETTINGS_FILE}, so its settings stay as they were`);
		}
		const settingsText = settings ?? this.$settings.get();
		const favorites = readFavorites(settingsText);
		if (JSON.stringify(favorites) !== JSON.stringify(this.$favorites.get())) {
			this.$favorites.set(favorites);
		}
		this.$name.set(readWorkspaceName(settingsText) ?? this.folderName);
		if (settingsText !== this.$settings.get()) {
			this.$settings.set(settingsText);
		}
	}

	/** Reads again once more after a read in progress, so a burst of changes costs at most two */
	refreshSoon(): void {
		if (this.refreshing != null) {
			this.isRefreshQueued = true;
			return;
		}
		this.refreshing = this.refresh()
			.catch((error: unknown) => console.error(error))
			.finally(() => {
				this.refreshing = null;
				if (this.isRefreshQueued) {
					this.isRefreshQueued = false;
					this.refreshSoon();
				}
			});
	}

	/** Shows a new icon right away; the next read takes it from the file */
	showIcon(path: string, icon: string | null): void {
		const { [path]: _previous, ...rest } = this.$icons.get();
		this.$icons.set(icon == null ? rest : { ...rest, [path]: icon });
	}

	/**
	 * Takes the title a page or database has at `path` now, as Kioku just wrote it or Rust answered it, before the next
	 * read of titles
	 */
	knowTitle(path: string, title: string): void {
		this.takeTitles({ ...this.$fileTitles.get(), [path]: title });
	}

	// The titles of the paths read now; those of paths no longer there are kept as former titles
	private takeTitles(titles: Readonly<Record<string, string>>): void {
		for (const [path, title] of Object.entries(this.$fileTitles.get())) {
			if (!Object.hasOwn(titles, path)) {
				this.formerTitles.delete(path);
				this.formerTitles.set(path, title);
			}
		}
		for (const path of Object.keys(titles)) {
			this.formerTitles.delete(path);
		}
		for (const path of this.formerTitles.keys()) {
			if (this.formerTitles.size <= FORMER_TITLES) {
				break;
			}
			this.formerTitles.delete(path);
		}
		this.$fileTitles.set(titles);
	}
}

// Titles of paths gone kept at most, more than a session renames or deletes
const FORMER_TITLES = 2000;

// Every field of a `FileEntry`; the type below fails to compile when Rust adds one that isn't listed here
const ENTRY_FIELDS = ['path', 'isDir', 'kind', 'companion', 'isHidden'] as const;
const _everyField: [Exclude<keyof FileEntry, (typeof ENTRY_FIELDS)[number]>] extends [never]
	? true
	: never = true;

// Whether two file lists hold the same entries in the same order, without serializing thousands of them
function isSameList(a: readonly FileEntry[], b: readonly FileEntry[]): boolean {
	if (a.length !== b.length) {
		return false;
	}
	return a.every((entry, i) => {
		const other = b[i];
		return other != null && ENTRY_FIELDS.every((field) => entry[field] === other[field]);
	});
}

// For decoration a failed read can do without, such as icons: logs the error and answers `fallback`
function logged<T>(fallback: T): (error: unknown) => T {
	return (error) => {
		console.error(error);
		return fallback;
	};
}
