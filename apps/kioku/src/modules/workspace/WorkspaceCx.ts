import { createComputed, createState } from 'feature-state';
import {
	host,
	type TFileEntry,
	type TImportSummary,
	type TRowPage,
	type TRowQuery,
	type TSearchHit,
	type TWorkspaceInfo
} from '@/environment';
// Note: imported directly because the versions module's panels use this module's provider
import { VersionsCx } from '../versions/VersionsCx';
import { fileNameFromTitle, joinPath, pageTitle, parentPath } from './page-file';
import { seedFiles } from './seed';
import { dailyPath, renderTemplate, TEMPLATE_FOLDER, weeklyReviewPath } from './templates';
import { buildTree } from './tree';

export type TSidePanel = 'changes' | 'history' | null;

/** One open workspace folder: its files, the open page and its versions */
export class WorkspaceCx {
	readonly info: TWorkspaceInfo;
	readonly versions: VersionsCx;
	readonly $files = createState<TFileEntry[]>([]);
	readonly $tree = createComputed(this.$files, buildTree);
	readonly $openPath = createState<string | null>(null);
	readonly $panel = createState<TSidePanel>(null);
	/** Bumped when the app itself changes files on disk, such as an undo, so open views reload */
	readonly $diskRevision = createState(0);

	// Open pages register how to write their unsaved typing, so a rename or delete never races it
	private readonly flushers = new Map<string, () => Promise<void>>();

	constructor(info: TWorkspaceInfo) {
		this.info = info;
		this.versions = new VersionsCx(info.path);
	}

	static async open(path: string): Promise<WorkspaceCx> {
		const info = await host.openWorkspace(path);
		const cx = new WorkspaceCx(info);
		if (info.isNew) {
			await cx.seed();
		}
		await cx.refreshFiles();
		cx.$openPath.set(cx.firstPage(localStorage.getItem(`kioku:open:${info.path}`)));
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
		const unlistenOpen = this.$openPath.listen(({ value }) => {
			if (value != null) {
				localStorage.setItem(`kioku:open:${this.info.path}`, value);
			}
		});
		return () => {
			unmountVersions();
			unlisten();
			unlistenPulls();
			unlistenOpen();
		};
	}

	get root(): string {
		return this.info.path;
	}

	async refreshFiles(): Promise<void> {
		const files = await host.listFiles(this.root);
		if (JSON.stringify(files) !== JSON.stringify(this.$files.get())) {
			this.$files.set(files);
		}
	}

	/**
	 * The page to show on opening: the last one when it still exists, then today's journal page, then the first
	 * page in the sidebar. Never a page that isn't there, which would show as an empty editor.
	 */
	private firstPage(last: string | null): string | null {
		const today = dailyPath(new Date());
		const candidates = [last, today].filter((p): p is string => p != null);
		const existing = candidates.find((p) => this.exists(p) || this.isDir(p));
		if (existing != null) {
			return existing;
		}
		const first = this.$tree.get().find((node) => node.kind !== 'folder');
		return first?.path ?? null;
	}

	private isDir(path: string): boolean {
		return this.$files.get().some((f) => f.isDir && f.path === path);
	}

	exists(path: string): boolean {
		return this.$files.get().some((f) => f.path === path);
	}

	open(path: string): void {
		this.$openPath.set(path);
	}

	queryRows(query: TRowQuery): Promise<TRowPage> {
		return host.queryRows(this.root, query);
	}

	search(text: string, limit = 20): Promise<TSearchHit[]> {
		return host.search(this.root, text, limit);
	}

	read(path: string): Promise<string> {
		return host.readText(this.root, path);
	}

	async write(path: string, content: string): Promise<void> {
		await host.writeText(this.root, path, content);
		this.versions.noteEdit();
		if (!this.exists(path)) {
			await this.refreshFiles();
		}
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
		await this.flushBelow(target);
		await host.linkRow(this.root, folder, path, property, target, linked);
		this.versions.noteEdit();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	async openToday(): Promise<void> {
		await this.openFromTemplate(dailyPath(new Date()), 'Daily.md');
	}

	async openWeeklyReview(): Promise<void> {
		await this.openFromTemplate(weeklyReviewPath(new Date()), 'Weekly review.md');
	}

	/** Renames a page from a new title and returns its new path */
	registerFlush(path: string, flush: () => Promise<void>): () => void {
		this.flushers.set(path, flush);
		return () => {
			if (this.flushers.get(path) === flush) {
				this.flushers.delete(path);
			}
		};
	}

	async rename(path: string, title: string): Promise<string> {
		const next = this.freePath(parentPath(path), fileNameFromTitle(title), path);
		if (next === path) {
			return path;
		}
		await this.flushBelow(path);
		await host.renamePath(this.root, path, next);
		// A page's subpages live in the folder of the same name, which moves with it
		const folder = path.replace(/\.md$/i, '');
		const nextFolder = next.replace(/\.md$/i, '');
		if (folder !== path && this.isDir(folder) && !this.isDir(nextFolder)) {
			await this.flushBelow(folder);
			await host.renamePath(this.root, folder, nextFolder);
		}
		await this.refreshFiles();
		if (this.$openPath.get() === path) {
			this.open(next);
		}
		return next;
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
		const contents = await Promise.all(
			below.map(async (f) => [f.path, await this.read(f.path)] as const)
		);
		await host.removePath(this.root, path);
		await this.refreshFiles();
		await this.versions.refresh();
		const open = this.$openPath.get();
		const wasOpen = open != null && (open === path || open.startsWith(`${path}/`));
		if (wasOpen) {
			this.$openPath.set(null);
		}

		return async () => {
			for (const [file, content] of contents) {
				await host.writeText(this.root, file, content);
			}
			await this.refreshFiles();
			await this.versions.refresh();
			this.$diskRevision.set((n) => n + 1);
			if (wasOpen && open != null && this.$openPath.get() == null) {
				this.open(open);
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
		const content = await host.readBlob(this.root, `HEAD:${path}`);
		if (content == null) {
			await host.removePath(this.root, path);
		} else {
			await host.writeText(this.root, path, content);
		}
		await this.refreshFiles();
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	async restore(path: string, content: string): Promise<void> {
		await this.write(path, content);
		await this.versions.refresh();
		this.$diskRevision.set((n) => n + 1);
	}

	togglePanel(panel: Exclude<TSidePanel, null>): void {
		this.$panel.set((current) => (current === panel ? null : panel));
	}

	private async openFromTemplate(path: string, template: string): Promise<void> {
		if (!this.exists(path)) {
			const source = await this.read(joinPath(TEMPLATE_FOLDER, template)).catch(() => '');
			await this.write(path, renderTemplate(source, new Date(), pageTitle(path)));
		}
		this.open(path);
	}

	private async flushBelow(path: string): Promise<void> {
		const matching = [...this.flushers].filter(([p]) => p === path || p.startsWith(`${path}/`));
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

	private async seed(): Promise<void> {
		const files = seedFiles(new Date());
		for (const [path, content] of Object.entries(files)) {
			await host.writeText(this.root, path, content);
		}
		await host.saveVersion(this.root, Object.keys(files), 'Create workspace');
	}
}
