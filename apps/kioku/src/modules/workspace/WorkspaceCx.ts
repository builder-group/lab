import { createState } from 'feature-state';
import { copyText, toasts } from '@/components';
import {
	commands,
	onFilesChanged,
	type FilesChanged,
	type PageRead,
	type WorkspaceInfo,
	type WorkspaceStart
} from '@/environment';
import { isoDay } from '@/lib';
import type { TLine } from '../editor';
import { pageAncestors } from './ancestors';
import { BlockReferences } from './BlockReferences';
import { ChangeWrites } from './ChangeWrites';
import { DatabaseWrites } from './DatabaseWrites';
import { DataHistory } from './DataHistory';
import { FileContent } from './FileContent';
import { FileTree } from './FileTree';
import { LinkResolver, splitBlockLink } from './LinkResolver';
import { NewPageHold } from './NewPageHold';
import { OpenPages } from './OpenPages';
import { baseName, parentPath } from './page-file';
import { PageCx, type TPageOptions } from './PageCx';
import { PageFiles } from './PageFiles';
import { PageMaker } from './PageMaker';
import { PathFollower } from './PathFollower';
import { PropertyTexts } from './PropertyTexts';
import { recentPagesIn, visitPage } from './recent-pages';
import { RepeatsCx } from './RepeatsCx';
import { ScreenPlaces } from './ScreenPlaces';
import { SyncCx } from './SyncCx';
import type { TOpenTarget } from './tabs/open-target';
import { movedPeek, type TPeekTarget } from './tabs/peek';
import { TabsCx } from './tabs/TabsCx';
import { titleInput, type TTypedTitle } from './typed-title';
import { VersionsCx } from './VersionsCx';
import { WorkspaceMedia } from './WorkspaceMedia';
import { WorkspaceSettings } from './WorkspaceSettings';
import { WriteGateway } from './WriteGateway';

/**
 * One open workspace folder. It coordinates the parts that each keep one concept of it: the files as Rust lists them
 * (`FileTree`, `tree`), what links name (`LinkResolver`), pages followed through renames (`PathFollower`), the open
 * pages and their typing (`OpenPages`), what is on screen for ⌘Z (`ScreenPlaces`), the keys held for a new page
 * (`NewPageHold`) and the files pages link (`WorkspaceMedia`), beside its tabs, versions, backup and repeats. Every
 * write goes through one of its write groups, grouped by what they write (`settings`, `maker`, `content`,
 * `databases`, `pages`, `changes`, `references`), and each through its `WriteGateway`; see "Calling Rust" in
 * docs/architecture/window.md. It also opens the pages links name, and the peek.
 */
export class WorkspaceCx {
	readonly info: WorkspaceInfo;
	readonly versions: VersionsCx;
	readonly sync: SyncCx;
	readonly tabs: TabsCx;
	readonly repeats: RepeatsCx;

	/**
	 * The files as Rust last listed them, with the sidebar's tree, the titles and icons of pages and databases and what
	 * kioku.yaml says, see `FileTree`
	 */
	readonly tree: FileTree;

	/** What `[[links]]` name, kept until pages or databases come, go or move, see `LinkResolver` */
	readonly links: LinkResolver;
	/** Text properties' values with the mentions and links in them, see `PropertyTexts` */
	readonly texts = new PropertyTexts();
	/** Follows pages through renames and moves in this window: who each page is and where it went, see `PathFollower` */
	readonly paths = new PathFollower(
		(path) => this.tree.has(path),
		(folder) => this.pageOfFolder(folder),
		(path) => this.showTitle(path, null)
	);
	/** The pages open in a tab or the peek, and their typing on its way to disk, see `openPage` and `OpenPages` */
	readonly openPages = new OpenPages();
	/** The places a data change shows in, and which are on screen, see `ScreenPlaces` */
	readonly places = new ScreenPlaces(
		() => this.tabs.$current.get().path,
		() => this.$peek.get()?.path ?? null,
		() => this.tree.$databases.get(),
		(folder) => this.pageOfFolder(folder),
		(path) => this.paths.latestPath(path)
	);
	/**
	 * ⌘Z and ⌘⇧Z for changes to data outside the page editor, taking back only what is on screen
	 * (`ScreenPlaces.isShown`), see `DataHistory`
	 */
	readonly history = new DataHistory(
		(place) => this.places.isShown(place),
		() => this.places.screen()
	);
	/** Keys typed since a new page was asked for, until its title takes them, see `NewPageHold` */
	readonly newPageHold = new NewPageHold();
	/** The files pages link, such as images and PDFs, see `WorkspaceMedia` */
	readonly media: WorkspaceMedia;

	/** Pages and databases opened lately in this workspace, the latest first, kept on this device, see `recent-pages` */
	readonly $recent: ReturnType<typeof createState<string[]>>;
	/**
	 * The page in the side or center peek, `null` while none is open. It belongs to the page in the tab, see
	 * `TabsCx.keptPeek`.
	 */
	readonly $peek = createState<TPeekTarget | null>(null);
	/**
	 * The pages or databases "Move to…" is choosing a place for, asked from any of their menus, a page's ⋯, a database
	 * row's or selected rows'; the shell's Move to dialog shows while it is set
	 */
	readonly $moving = createState<readonly string[] | null>(null);
	/**
	 * A block a link to it or a copy's original opens its page at, by its anchor: the page selects and shows it once
	 * its text is in, then sets this back to `null`
	 */
	readonly $reveal = createState<{ path: string; anchor: string } | null>(null);
	/**
	 * Titles typed in a page's title but not yet its file's name, by path, so the tab, the sidebar and a database's
	 * rows show them as they are typed, as Notion does. See `showTitle`.
	 */
	readonly $titles = createState<Readonly<Record<string, string>>>({});
	// Those titles with their mentions and links, as their fields hold them
	private readonly typedTitles = new Map<string, TTypedTitle>();

	/** The one way writes reach Rust, which also keeps the pages that wait in memory, see `WriteGateway` */
	private readonly writes = new WriteGateway(this);

	/** kioku.yaml's name, Favorites and property types, and the author name, see `WorkspaceSettings` */
	readonly settings = new WorkspaceSettings(this, this.writes);
	/** New pages and databases, made one at a time or imported, see `PageMaker` */
	readonly maker = new PageMaker(this, this.writes);
	/** What is inside a file: a page's typing, properties and links, and a file's text, see `FileContent` */
	readonly content = new FileContent(this, this.writes);
	/** A database's database.yaml and the renames of its properties and options, see `DatabaseWrites` */
	readonly databases = new DatabaseWrites(this, this.writes);
	/** Pages and databases renamed, moved, placed, duplicated, deleted and restored, see `PageFiles` */
	readonly pages = new PageFiles(this, this.writes);
	/** Changes taken back from Changes, review and history: reverts, discards and their undo, see `ChangeWrites` */
	readonly changes = new ChangeWrites(this, this.writes);
	/** Anchors, synced blocks, embeds and blocks moved with them, see `BlockReferences` */
	readonly references = new BlockReferences(this, this.writes);

	private readonly fileListeners = new Set<(change: FilesChanged) => void>();

	constructor(info: WorkspaceInfo) {
		this.info = info;
		this.tree = new FileTree(info.path, info.name, (read) => this.afterListed(read));
		this.links = new LinkResolver(info.path, this.tree);
		this.media = new WorkspaceMedia(info.path, (paths) => this.writes.refresh(paths));
		this.tabs = new TabsCx(info.path);
		this.$recent = createState(recentPagesIn(info.path));
		this.versions = new VersionsCx(
			info.path,
			async (paths) => {
				await Promise.all(paths.map((path) => this.openPages.flushBelow(path)));
			},
			info.isWatched,
			() => this.tree.$isReadOnly.get()
		);
		this.sync = new SyncCx(info.path, this.versions);
		this.repeats = new RepeatsCx(this);
	}

	/**
	 * Opens the workspace at `path`. Rust sets up a folder without versions as it opens it, an empty one as `start`
	 * says: the sample, or bare for an import.
	 */
	static async open(path: string, start: WorkspaceStart = 'sample'): Promise<WorkspaceCx> {
		const info = await commands.openWorkspace(path, start);
		const cx = new WorkspaceCx(info);
		// The pages due are made first, so the first open of a day reads the tree once, after them
		const made = await cx.repeats.run();
		if (made === 0) {
			await cx.refreshFiles();
		}
		cx.tabs.load((p) => cx.tree.has(p), cx.firstPage());
		return cx;
	}

	mount(): () => void {
		const unmountVersions = this.versions.mount();
		const unmountSync = this.sync.mount();
		const stopFiles = onFilesChanged(this.root, (change) => this.filesChanged(change));
		const unlisten = this.info.isWatched ? () => {} : this.followPolledChanges();
		// A sync or branch switch changed files, which the open pages read again at once rather than when the watcher
		// tells of them, or never while the window polls, since a pulled file isn't a change
		const unlistenPulls = this.versions.$pulls.listen(() => {
			void this.refreshFiles();
			this.openPages.reload(['']);
		});
		const unmountTabs = this.tabs.mount();
		const unmountRepeats = this.repeats.mount();
		// Tabs on a page deleted here, by an agent or by a pull show its parent, go back or close
		const unlistenFiles = this.tree.$files.listen(() =>
			this.tabs.keepExisting(
				(p) => this.tree.has(p) || this.paths.isMoving(p),
				(p) =>
					pageAncestors(p, this.tree)
						.reverse()
						.find((ancestor) => ancestor.target != null)?.target ?? null
			)
		);
		const visit = (path: string | null): void => {
			if (path != null) {
				this.$recent.set(visitPage(this.root, path));
			}
		};
		visit(this.tabs.$path.get());
		const unlistenRecent = this.tabs.$path.listen(({ value }) => visit(value));
		const unlistenPeek = this.tabs.$path.listen(() => {
			const peek = this.tabs.keptPeek();
			// Not one of a page deleted since
			this.$peek.set(peek != null && this.tree.has(peek.path) ? peek : null);
		});
		// Titles say a mention's day in words, Today while it is one, so they are read again when the day changes
		let day = isoDay(new Date());
		const dayTimer = window.setInterval(() => {
			if (isoDay(new Date()) !== day) {
				day = isoDay(new Date());
				this.tree.refreshSoon();
			}
		}, 60_000);
		return () => {
			window.clearInterval(dayTimer);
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
	 * they are made, see `WriteGateway.refresh`.
	 */
	private filesChanged(change: FilesChanged): void {
		if (change.external) {
			this.tree.refreshSoon();
			this.openPages.reload(change.paths, null, true);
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
			const next = new Map(value.map((change) => [change.path, change.id ?? '']));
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

	/** Reads the file tree, icons, orders and kioku.yaml again, see `FileTree` */
	refreshFiles(): Promise<void> {
		return this.tree.refresh();
	}

	// Once a read's file list is applied, before its icons, titles and settings
	private afterListed(read: number): void {
		this.paths.forgetListed(read);
		this.links.filesListed();
	}

	/**
	 * The page to show when no saved tab is left: the first page in the sidebar. Never a page that isn't there, which
	 * would show as an empty editor.
	 */
	private firstPage(): string | null {
		const first = this.tree.$tree.get().find((node) => node.kind !== 'folder');
		return first?.path ?? null;
	}

	// A folder's page beside it, as Rust names it; `null` for a path that is no folder the tree lists
	private pageOfFolder(folder: string): string | null {
		const entry = this.tree.entry(folder);
		return entry?.isDir === true ? entry.companion : null;
	}

	/** Shows a page in the peek, such as a row a view opened or the row after it; `null` closes the peek */
	peek(target: TPeekTarget | null): void {
		this.tabs.keepPeek(target);
		this.$peek.set(target);
	}

	/** The peek keeps showing a page renamed or moved, such as a new row named in it, and its rows follow */
	followRenameInPeek(from: string, to: string): void {
		const peek = this.$peek.get();
		if (peek != null) {
			this.$peek.set(movedPeek(peek, { from, to }));
		}
	}

	/**
	 * Opens any page in the side peek, as ⌥-click on a link does in Notion, at its block anchored `anchor` when given.
	 * It has no rows to move between.
	 */
	peekPage(path: string, anchor: string | null = null): void {
		this.$reveal.set(anchor != null ? { path, anchor } : null);
		this.peek({ path, rows: [path], mode: 'side_peek' });
	}

	read(path: string): Promise<string> {
		return commands.readText(this.root, path);
	}

	/** A page's text, split as `read_page_file` splits it and its body parsed, in one call, for showing the page */
	readPage(path: string): Promise<PageRead> {
		return commands.readPage(this.root, path);
	}

	/**
	 * Reads the page at `path` before it opens, such as as the pointer goes down on its row, so it shows at once when it
	 * does, see `OpenPages.readAhead`
	 */
	readAhead(path: string): void {
		if (this.tree.isPage(path)) {
			this.openPages.readAhead(path, () => this.readPage(path));
		}
	}

	/**
	 * For an open that waits on Rust: whether the person is still where they asked for it. One into the current tab
	 * that answers after they went elsewhere, such as a click in the sidebar during a slow link, would take them back.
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
	 * Opens the page a `[[link]]` in the page at `from` names, see `LinkResolver`, and a link to a block, `page#^id`, at
	 * that block. A link to no page creates it at the top level, like Obsidian. A link more than one page fits opens
	 * none: its chip in the page asks which one.
	 */
	async openLink(link: string, openIn: TOpenTarget = 'current-tab', from = ''): Promise<void> {
		const { target: value, anchor } = splitBlockLink(link);
		if (value.trim() === '') {
			return;
		}
		const isStill = this.whileOnTab(openIn);
		const found = await this.links.resolve(from, value);
		if (found.kind === 'page') {
			if (isStill()) {
				this.$reveal.set(anchor != null ? { path: found.path, anchor } : null);
				this.tabs.open(found.path, openIn);
			}
			return;
		}
		if (found.kind === 'ambiguous') {
			toasts.add({
				title: `${found.paths.length} pages are called ${baseName(found.paths[0] ?? value)}`,
				description: 'Click the link to pick the one it means.',
				type: 'warning'
			});
			return;
		}
		this.tabs.open(
			await this.maker.createPage(parentPath(found.target), baseName(found.target), '', false),
			openIn
		);
	}

	/**
	 * Renames the page at `path` to `title`, which shows at once, before the rename writes it, as Notion's does. A page
	 * that moved keeps the title at its old path until the list names its new one, see `PathFollower`.
	 */
	async renameAsTyped(path: string, title: TTypedTitle): Promise<void> {
		this.showTitle(path, title);
		const at = await this.paths.pathAfterMoves(path);
		this.showTitle(at, title);
		let renamed = at;
		try {
			renamed = await this.pages.rename(at, titleInput(title));
		} finally {
			if (renamed === at) {
				this.showTitle(at, null);
			}
		}
	}

	/**
	 * Shows `title` as the page's title everywhere it is named while it is typed, before the rename to it is written:
	 * its text as it is, or its words as Rust reads them while it holds a mention or a link. `null` shows the file's
	 * title again.
	 */
	showTitle(path: string, title: TTypedTitle | null): void {
		if (title == null) {
			this.typedTitles.delete(path);
			this.showWords(path, null);
			return;
		}
		this.typedTitles.set(path, title);
		if (title.text != null) {
			this.showWords(path, title.text);
			return;
		}
		void commands.shownTitle(this.root, path, titleInput(title), isoDay(new Date())).then(
			// Unless the title was typed on meanwhile
			(words) => this.typedTitles.get(path) === title && this.showWords(path, words),
			(error: unknown) => console.error(error)
		);
	}

	/** A page's title where it is typed: the one typed last while the rename to it is on its way, see `showTitle` */
	titleLine(path: string): TLine {
		const typed = this.typedTitles.get(path);
		if (typed == null) {
			return this.tree.titleLine(path);
		}
		return typed.text != null ? { text: typed.text } : { content: typed.content ?? '[]' };
	}

	private showWords(path: string, words: string | null): void {
		const titles = this.$titles.get();
		if (titles[path] === (words ?? undefined)) {
			return;
		}
		const { [path]: _shown, ...rest } = titles;
		this.$titles.set(words == null ? rest : { ...rest, [path]: words });
	}

	/**
	 * A page to show in a tab or the peek. It joins the open pages while its view mounts it, so its typing is written
	 * before a command changes its file and it follows renames and other writes, see `PageCx`.
	 */
	openPage(path: string, options: TPageOptions): PageCx {
		return new PageCx(this, path, options);
	}

	/** Copies the page's `file://` URL, which pastes back into a page as a link to it, see `copy-link-is-a-file-url` */
	copyLink(path: string): void {
		void copyText(this.fileUrl(path), 'link');
	}

	/** Copies the links of several pages, one per line, as `copyLink` copies one */
	copyLinks(paths: readonly string[]): void {
		void copyText(paths.map((path) => this.fileUrl(path)).join('\n'), 'links');
	}

	private fileUrl(path: string): string {
		return `file://${`${this.root}/${path}`
			.split('/')
			.map((part) => encodeURIComponent(part))
			.join('/')}`;
	}
}
