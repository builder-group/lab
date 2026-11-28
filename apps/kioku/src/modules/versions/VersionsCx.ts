import { createComputed, createState } from 'feature-state';
import {
	host,
	type TChange,
	type TChangeSet,
	type TFileSuggestion,
	type TSyncResult,
	type TSyncStatus
} from '@/environment';
import { describeChanges } from './describe-changes';

/** A file an agent suggested changing, with the change set it belongs to */
export interface TPendingSuggestion {
	set: TChangeSet;
	file: TFileSuggestion;
}

/** A suggestion that couldn't be kept or undone, with the file it is for */
export class SuggestionError extends Error {
	readonly path: string;

	constructor(path: string, message: string) {
		super(message);
		this.path = path;
	}
}

export type TSyncState = { kind: 'idle' } | { kind: 'syncing' } | (TSyncResult & { at: number });

const POLL_MS = 1500;
// Your own edits become a version once you have paused typing this long
const AUTO_SAVE_IDLE_MS = 2 * 60_000;

/** Tracks what changed since the last version, saves versions and syncs them */
export class VersionsCx {
	readonly $changes = createState<TChange[]>([]);
	readonly $sync = createState<TSyncStatus>({ remote: null, ahead: 0, behind: 0, branch: null });
	readonly $syncState = createState<TSyncState>({ kind: 'idle' });
	/** Bumped when a sync brought in versions from another device, so open pages reload */
	readonly $pulls = createState(0);
	readonly $autoSave = createState(localStorage.getItem('kioku:auto-save') !== 'false');
	readonly $yours = createComputed(this.$changes, (changes) =>
		changes.filter((c) => c.origin === 'you')
	);
	readonly $outside = createComputed(this.$changes, (changes) =>
		changes.filter((c) => c.origin === 'outside')
	);
	/** Agent change sets with suggestions waiting for review, newest first */
	readonly $suggestions = createState<TChangeSet[]>([]);
	readonly $pendingSuggestions = createComputed(this.$suggestions, (sets) =>
		sets.flatMap((set) =>
			set.files.filter((file) => file.status === 'pending').map((file) => ({ set, file }))
		)
	);

	private readonly root: string;
	private readonly flush: (paths: string[]) => Promise<void>;
	private lastEditAt = 0;
	private isPolling = false;

	/** `flush` writes open pages' typing below `paths`, so keeping a suggestion merges with it */
	constructor(root: string, flush: (paths: string[]) => Promise<void> = async () => {}) {
		this.root = root;
		this.flush = flush;
	}

	mount(): () => void {
		void this.refresh();
		void this.refreshSync();
		const poll = window.setInterval(() => void this.poll(), POLL_MS);
		const onFocus = (): void => {
			void this.refresh();
			void this.refreshSync();
		};
		window.addEventListener('focus', onFocus);
		return () => {
			window.clearInterval(poll);
			window.removeEventListener('focus', onFocus);
		};
	}

	noteEdit(): void {
		this.lastEditAt = Date.now();
	}

	async refresh(): Promise<void> {
		const [changes, suggestions] = await Promise.all([
			host.changes(this.root),
			host.suggestions(this.root)
		]);
		if (JSON.stringify(changes) !== JSON.stringify(this.$changes.get())) {
			this.$changes.set(changes);
		}
		if (JSON.stringify(suggestions) !== JSON.stringify(this.$suggestions.get())) {
			this.$suggestions.set(suggestions);
		}
	}

	// MARK: - Agent suggestions

	/**
	 * Keeps suggested files as your own edits. Each is tried, and the first failure is thrown after. Typing on an
	 * open page is written first, so the suggestion merges with it instead of the save timer writing over it.
	 */
	async keepSuggestion(set: string, paths: string[]): Promise<void> {
		await this.flush(paths);
		await this.eachThenRefresh(paths, (path) => host.keepSuggestion(this.root, set, path));
	}

	/**
	 * Keeps a suggestion that conflicted with another kept one, merged again against the file as it is now.
	 * Returns `false` when it changes the same lines and now shows against the current file for review instead.
	 */
	async keepSuggestionOnTop(set: string, path: string): Promise<boolean> {
		await this.flush([path]);
		let isKept = false;
		await this.eachThenRefresh([path], async () => {
			isKept = await host.keepSuggestionOnTop(this.root, set, path);
		});
		return isKept;
	}

	async undoSuggestion(set: string, paths: string[]): Promise<void> {
		await this.eachThenRefresh(paths, (path) => host.undoSuggestion(this.root, set, path));
	}

	/** Keeps one part of an edit: `text` is the base with only that part applied */
	async keepSuggestionPart(set: string, path: string, text: string): Promise<void> {
		await this.flush([path]);
		await this.eachThenRefresh([path], () => host.keepSuggestionPart(this.root, set, path, text));
	}

	/** Undoes one part of an edit: `text` is the suggestion without that part */
	async undoSuggestionPart(set: string, path: string, text: string): Promise<void> {
		await this.eachThenRefresh([path], () => host.undoSuggestionPart(this.root, set, path, text));
	}

	private async eachThenRefresh(
		paths: string[],
		run: (path: string) => Promise<void>
	): Promise<void> {
		let failure: SuggestionError | null = null;
		for (const path of paths) {
			try {
				await run(path);
			} catch (error) {
				failure ??= new SuggestionError(
					path,
					error instanceof Error ? error.message : String(error)
				);
			}
		}
		await this.refresh();
		if (failure != null) {
			throw failure;
		}
	}

	async refreshSync(): Promise<void> {
		this.$sync.set(await host.syncStatus(this.root));
	}

	/**
	 * Keeps outside changes as your own, each only while its file is still what was reviewed. Returns the
	 * paths that changed again since, which stay for review with their new diff.
	 */
	async keep(changes: TChange[]): Promise<string[]> {
		const skipped = await host.keepChanges(
			this.root,
			changes.map((c) => ({ path: c.path, id: c.id }))
		);
		await this.refresh();
		return skipped;
	}

	async undo(path: string): Promise<void> {
		await host.undoChange(this.root, path);
		await this.refresh();
	}

	/** Saves your edits as a version. Outside changes stay out until you keep them. */
	async save(message?: string): Promise<void> {
		await this.refresh();
		const yours = this.$yours.get();
		if (!yours.length) {
			return;
		}
		const text = message?.trim() || describeChanges(yours);
		await host.saveVersion(
			this.root,
			yours.map((c) => c.path),
			text
		);
		await this.refresh();
		await this.refreshSync();
		if (this.$sync.get().remote != null) {
			void this.sync();
		}
	}

	async sync(): Promise<void> {
		if (this.$syncState.get().kind === 'syncing' || this.$sync.get().remote == null) {
			return;
		}
		this.$syncState.set({ kind: 'syncing' });
		try {
			const result = await host.sync(this.root);
			this.$syncState.set({ ...result, at: Date.now() });
			if (result.kind === 'synced' && result.pulled) {
				this.$pulls.set((n) => n + 1);
			}
		} catch (error) {
			this.$syncState.set({ kind: 'failed', message: String(error), at: Date.now() });
		}
		await this.refreshSync();
		await this.refresh();
	}

	async connect(url: string): Promise<void> {
		await host.setRemote(this.root, url);
		await this.refreshSync();
		await this.sync();
	}

	setAutoSave(value: boolean): void {
		localStorage.setItem('kioku:auto-save', String(value));
		this.$autoSave.set(value);
	}

	private async poll(): Promise<void> {
		if (this.isPolling) {
			return;
		}
		this.isPolling = true;
		try {
			await this.refresh();
			const isIdle = this.lastEditAt > 0 && Date.now() - this.lastEditAt > AUTO_SAVE_IDLE_MS;
			if (this.$autoSave.get() && isIdle && this.$yours.get().length > 0) {
				this.lastEditAt = 0;
				await this.save();
			}
		} finally {
			this.isPolling = false;
		}
	}
}
