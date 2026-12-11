import { createComputed, createState } from 'feature-state';
import {
	commands,
	SETTINGS_FILE,
	type DatabaseProperty,
	type FileEntry,
	type Icon,
	type Moved,
	type PageTitles,
	type TreeChange,
	type WorkspaceSettings,
	type WrittenTitle
} from '@/environment';
import { isoDay } from '@/lib';
import type { TLine, TMdInline } from '../editor';
import { pageName } from './page-file';
import { movedPath } from './PathFollower';
import { buildTree, withChange, withMoves, type TShownMove } from './tree';

/**
 * The workspace's files as Rust last listed them, in the sidebar's order, and what is read beside them: the titles and
 * icons of pages and databases, and kioku.yaml's favorites and name. Reads can overlap, such as one after a write and
 * one after an outside change, and Rust answers them in any order, so an answer older than one applied is dropped
 * rather than taking the tree back in time. A part that can't be read keeps what was read before.
 *
 * A write that makes, moves or deletes pages and folders answers how it changed the list, with the titles and icons
 * of what it lists, which is taken at once (`take`) and needs no read of the whole list after it. A write that changes
 * no files but what is in them reads only the titles, icons and kioku.yaml again (`refreshNamesSoon`). A move the
 * window asks for shows in the tree where it goes before that answer (`showMove`), as Notion shows a move at once;
 * the list itself changes only with Rust's answer.
 *
 * The window's titles are the ones read here: every page and database has one from Rust, a plain folder is called by
 * its name, and a path gone since keeps the title it had, see `titleOf`.
 */
export class FileTree {
	// Moves on their way, by the path moved, shown in the tree where they go, see `showMove`
	private readonly $shownMoves = createState<ReadonlyMap<string, TShownMove>>(new Map());
	readonly $files = createState<FileEntry[]>([]);
	/** Titles of pages and databases by path, in words as they show today, see `commands.pageTitles` and `titleOf` */
	readonly $fileTitles = createState<Readonly<Record<string, string>>>({});
	/** Titles as their pages write them, by path, where they aren't their words, see `writtenTitleOf` and `titleLine` */
	private written: Readonly<Record<string, WrittenTitle>> = {};
	/**
	 * The sidebar's tree. A database's rows and templates are in its folder, whose pages the sidebar doesn't list: like
	 * Notion's, the sidebar shows a database's views under it (`Sidebar`), rows show in those views and templates open
	 * from its New menu.
	 */
	readonly $tree = createComputed(
		[this.$files, this.$fileTitles, this.$shownMoves],
		([files, , moves]) =>
			withMoves(
				buildTree(files, (path) => this.pageTitle(path)),
				moves
			)
	);
	/** The folders of the workspace's databases, those holding a database.yaml */
	readonly $databases = createComputed(
		this.$files,
		(files) => new Set(files.filter((f) => f.kind === 'database').map((f) => f.path))
	);
	/** Page and database icons by path, see `commands.pageIcons` */
	readonly $icons = createState<Record<string, Icon>>({});
	/** Pages and databases in the sidebar's Favorites, from `favorites:` in kioku.yaml, as Rust reads them */
	readonly $favorites = createState<string[]>([]);
	/** The workspace's types of the properties of pages outside a database, from kioku.yaml, as Rust reads them */
	readonly $plainTypes = createState<DatabaseProperty[]>([]);
	/**
	 * Whether the workspace's files are in a newer format than this Kioku's, as kioku.yaml says, so nothing here
	 * changes them, see `useIsReadOnly`
	 */
	readonly $isReadOnly = createState(false);
	/** The workspace's name: `name:` in kioku.yaml, else its folder's name */
	readonly $name: ReturnType<typeof createState<string>>;

	// Every file and folder by path, see `entry`
	private readonly $entries = createComputed(
		this.$files,
		(files) => new Map(files.map((file) => [file.path, file]))
	);
	// The titles of paths gone since, as they were last read, so what names a page just moved or deleted, such as its
	// toast, its row in Changes or its review, names it by its title; the oldest go first past `FORMER_TITLES`. They
	// say only what a path was called, never whether it is there, which the file list alone answers.
	private readonly formerTitles = new Map<string, string>();
	private refreshing: Promise<void> | null = null;
	private isRefreshQueued = false;
	private namesRefreshing: Promise<void> | null = null;
	private isNamesRefreshQueued = false;
	// Reads asked for and the latest applied, so an answer older than one applied is dropped
	private asked = 0;
	private applied = 0;
	// The same for the titles, icons and kioku.yaml, which every read and `take` brings
	private namesAsked = 0;
	private namesApplied = 0;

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
	 * Whether `path` is a page as Rust listed it: what opens in the editor with a page panel, rather than a database, a
	 * folder or another file
	 */
	isPage(path: string | null | undefined): boolean {
		return path != null && this.entry(path)?.kind === 'page';
	}

	/**
	 * The page or database folder whose icon `path` shows, `null` when it shows none: its own, else that of what is one
	 * with it, the database a page introduces (`Daily.md` beside `Daily/`) or the page that introduces a database
	 */
	iconOwner(path: string): string | null {
		const icons = this.$icons.get();
		const companion = this.entry(path)?.companion;
		return icons[path] != null
			? path
			: companion != null && icons[companion] != null
				? companion
				: null;
	}

	/** What `path` shows as: a database also for the page that introduces it, and a page for anything not listed */
	shownKind(path: string): 'page' | 'database' | 'folder' {
		const entry = this.entry(path);
		if (entry?.kind === 'database' || entry?.kind === 'folder') {
			return entry.kind;
		}
		const isDatabase = entry?.companion != null && this.entry(entry.companion)?.kind === 'database';
		return isDatabase ? 'database' : 'page';
	}

	/**
	 * A page's or database's title in words as it shows today, `""` for an untitled one, as Rust reads it
	 * (`commands.pageTitles`): a date mention as Today or "Dec 3, 2026", a page link as its page's title. For a path
	 * gone since, the title it had. A plain folder, and a path Rust never read, such as one only an old version had, is
	 * called by its name.
	 */
	titleOf(path: string): string {
		return (
			this.$fileTitles.get()[path] ?? this.formerTitles.get(path) ?? path.split('/').pop() ?? path
		);
	}

	/** A page's title as it shows, "New page" for an untitled one. The workspace's `kioku.yaml` is its settings. */
	pageTitle(path: string): string {
		return path === SETTINGS_FILE ? 'Workspace settings' : pageName(this.titleOf(path));
	}

	/** A page's title as `title:` holds it, its mentions and links included, which a rename's Undo gives back */
	writtenTitleOf(path: string): string {
		return this.written[path]?.title ?? this.titleOf(path);
	}

	/** A page's title where it is typed, with its mentions and links */
	titleLine(path: string): TLine {
		const written = this.written[path];
		return written != null
			? { parts: JSON.parse(written.parts) as TMdInline[] }
			: { text: this.titleOf(path) };
	}

	/** Reads the files and what goes with them again, see the class */
	async refresh(): Promise<void> {
		const asked = ++this.asked;
		const [files, names] = await Promise.all([commands.fileEntries(this.root), this.readNames()]);
		if (asked < this.applied) {
			return;
		}
		this.applied = asked;
		if (!isSameList(files, this.$files.get())) {
			this.$files.set(files);
		}
		this.onListed(asked);
		names();
	}

	/**
	 * Reads the titles, icons and kioku.yaml again, but not the list, after a write that changed what is in files but
	 * no file's place, such as a property, an icon or a database.yaml. Once more after a read in progress, as
	 * `refreshSoon`.
	 */
	refreshNamesSoon(): void {
		if (this.namesRefreshing != null) {
			this.isNamesRefreshQueued = true;
			return;
		}
		this.namesRefreshing = this.readNames()
			.then((names) => names())
			.catch((error: unknown) => console.error(error))
			.finally(() => {
				this.namesRefreshing = null;
				if (this.isNamesRefreshQueued) {
					this.isNamesRefreshQueued = false;
					this.refreshNamesSoon();
				}
			});
	}

	// Reads the titles, icons and kioku.yaml, answering how to apply them, which does nothing once a later read or
	// `take` was applied
	private async readNames(): Promise<() => void> {
		const asked = ++this.namesAsked;
		const [icons, titles, settings] = await Promise.all([
			commands.pageIcons(this.root).catch(logged(null)),
			commands.pageTitles(this.root, isoDay(new Date())).catch(logged(null)),
			commands.readSettings(this.root).catch(logged(null))
		]);
		return () => {
			if (asked < this.namesApplied) {
				return;
			}
			this.namesApplied = asked;
			this.applyNames(icons, titles, settings);
		};
	}

	private applyNames(
		icons: Record<string, Icon> | null,
		titles: PageTitles | null,
		settings: WorkspaceSettings | null
	): void {
		if (icons != null && JSON.stringify(icons) !== JSON.stringify(this.$icons.get())) {
			this.$icons.set(icons);
		}
		if (titles != null) {
			this.written = titles.written;
			if (JSON.stringify(titles.shown) !== JSON.stringify(this.$fileTitles.get())) {
				this.takeTitles(titles.shown);
			}
		}
		// A read of kioku.yaml that failed keeps its settings as they were
		if (settings == null) {
			return;
		}
		const { favorites, propertyTypes, name, isNewer } = settings;
		this.$isReadOnly.set(isNewer);
		if (JSON.stringify(propertyTypes) !== JSON.stringify(this.$plainTypes.get())) {
			this.$plainTypes.set(propertyTypes);
		}
		if (JSON.stringify(favorites) !== JSON.stringify(this.$favorites.get())) {
			this.$favorites.set(favorites);
		}
		this.$name.set(name ?? this.folderName);
	}

	/**
	 * Takes how a write changed the files, from its answer, at once, with the titles and icons of what it lists: a read
	 * asked before it is dropped, as an older answer. `moves` are what the write moved, whose titles, icons and places
	 * in Favorites go with them, unless the answer names them at the new path.
	 */
	take(change: TreeChange, moves: readonly Moved[] = []): void {
		const read = ++this.asked;
		this.applied = read;
		this.namesApplied = ++this.namesAsked;
		const { titles, icons } = change.names;
		// Gone with the paths they were at, a moved path's following it, and what the answer names replacing them
		const isGone = (path: string): boolean =>
			change.gone.some((gone) => path === gone || path.startsWith(`${gone}/`));
		const kept = <T>(byPath: Readonly<Record<string, T>>): Record<string, T> =>
			Object.fromEntries(Object.entries(followed(byPath, moves)).filter(([path]) => !isGone(path)));
		// A title the answer names without how it is written is its words
		const written = Object.entries(kept(this.written)).filter(
			([path]) => titles.shown[path] == null
		);
		this.written = { ...Object.fromEntries(written), ...titles.written };
		this.$icons.set({ ...kept(this.$icons.get()), ...icons });
		// A path gone keeps its title as a former one, see `takeTitles`
		this.takeTitles({ ...kept(this.$fileTitles.get()), ...titles.shown });
		// Rust's op named the favorites at their new paths in kioku.yaml; until it is read again they would show as
		// gone, and the rows below Favorites would move under the pointer
		const favorites = this.$favorites.get();
		if (favorites.some((path) => movedPath(path, moves) !== path)) {
			this.$favorites.set(favorites.map((path) => movedPath(path, moves)));
		}
		const files = withChange(this.$files.get(), change);
		if (!isSameList(files, this.$files.get())) {
			this.$files.set(files);
		}
		this.onListed(read);
	}

	/**
	 * Shows the page or folder at `path` in the tree where a move on its way puts it, marked as moving, until the
	 * returned function is called. The move calls it as it takes Rust's answer, so the tree goes on to show the files,
	 * or as it fails, which shows it back where it is.
	 */
	showMove(path: string, to: TShownMove): () => void {
		const shown = { ...to };
		this.$shownMoves.set(new Map([...this.$shownMoves.get(), [path, shown]]));
		return () => {
			const moves = this.$shownMoves.get();
			if (moves.get(path) === shown) {
				const rest = new Map(moves);
				rest.delete(path);
				this.$shownMoves.set(rest);
			}
		};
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
	showIcon(path: string, icon: Icon | null): void {
		const { [path]: _previous, ...rest } = this.$icons.get();
		this.$icons.set(icon == null ? rest : { ...rest, [path]: icon });
	}

	/**
	 * Takes the title a page or database has at `path` now, in words as it shows, as Kioku just wrote it or Rust
	 * answered it, before the next read of titles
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

// `byPath` with each path at or below a move's `from` at its `to`, where nothing is known at `to` yet
function followed<T>(
	byPath: Readonly<Record<string, T>>,
	moves: readonly Moved[]
): Record<string, T> {
	const kept: [string, T][] = [];
	const moved: [string, T][] = [];
	for (const [path, value] of Object.entries(byPath)) {
		const to = movedPath(path, moves);
		if (to === path) {
			kept.push([path, value]);
		} else if (!Object.hasOwn(byPath, to)) {
			moved.push([to, value]);
		}
	}
	return Object.fromEntries([...kept, ...moved]);
}

// Every field of a `FileEntry`; the type below fails to compile when Rust adds one that isn't listed here
const ENTRY_FIELDS = [
	'path',
	'isDir',
	'kind',
	'companion',
	'isHidden',
	'link',
	'templateOf'
] as const;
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
