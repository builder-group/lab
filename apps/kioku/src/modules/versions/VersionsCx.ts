import { createComputed, createState } from 'feature-state';
import {
	host,
	type TChange,
	type TChangeSet,
	type TFileSuggestion,
	type TSyncResult,
	type TSyncStatus
} from '@/environment';
import { tellError } from '../workspace/tell';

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

/** How versions are made, a personal preference kept per workspace on this device */
export interface TVersionSettings {
	/** Versions are made at natural breaks, or only when the person saves one */
	isAutomatic: boolean;
	/** Minutes without edits that make a break */
	idleMinutes: TIdleMinutes;
	/** Sync after each version while a remote is set */
	isBackupAfterVersion: boolean;
}

export type TIdleMinutes = 5 | 15 | 30;
export const IDLE_MINUTES: TIdleMinutes[] = [5, 15, 30];

const POLL_MS = 1500;
// One version never spans more than about an hour of continuous editing, such as a whole afternoon
const LONGEST_MS = 60 * 60_000;
const DEFAULT_SETTINGS: TVersionSettings = {
	isAutomatic: true,
	idleMinutes: 15,
	isBackupAfterVersion: true
};

/**
 * Tracks what changed since the last version, saves versions and syncs them. Every edit is on disk at once; a
 * version is made at the first natural break: some minutes without edits, about an hour of editing, midnight,
 * before a sync, and closing the workspace or the app (see `commands::close_version` in Rust). A kept agent change
 * set is a version of its own, after the person's edits before it.
 */
export class VersionsCx {
	readonly $changes = createState<TChange[]>([]);
	readonly $sync = createState<TSyncStatus>({
		remote: null,
		ahead: 0,
		behind: 0,
		branch: null,
		isDefaultBranch: true
	});
	readonly $syncState = createState<TSyncState>({ kind: 'idle' });
	/** Bumped when a sync or a branch switch changed files here, so open pages reload */
	readonly $pulls = createState(0);
	readonly $settings: ReturnType<typeof createState<TVersionSettings>>;
	/** The name typed for the next version in Changes, used by ⌘S too */
	readonly $draftName = createState('');
	/** The message your edits not in a version yet would get, `null` without any */
	readonly $message = createState<string | null>(null);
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
	// Since when some edits of yours aren't in a version, and when the last one was made
	private pendingSince: number | null = null;
	private lastEditAt = 0;
	private isPolling = false;
	private isVersioning = false;
	private isSyncQueued = false;

	/**
	 * `flush` writes open pages' typing below `paths`, `['']` for all of them, so keeping a suggestion merges with it
	 * and a version has every keystroke
	 */
	constructor(root: string, flush: (paths: string[]) => Promise<void> = async () => {}) {
		this.root = root;
		this.flush = flush;
		this.$settings = createState(readSettings(root));
	}

	mount(): () => void {
		void this.refresh();
		void this.refreshSync();
		void this.watchClose();
		const poll = window.setInterval(() => void this.poll(), POLL_MS);
		const onFocus = (): void => {
			void this.refresh();
			void this.refreshSync();
		};
		window.addEventListener('focus', onFocus);
		return () => {
			window.clearInterval(poll);
			window.removeEventListener('focus', onFocus);
			void host.versionOnClose(null);
		};
	}

	noteEdit(): void {
		this.lastEditAt = Date.now();
		this.pendingSince ??= this.lastEditAt;
	}

	async refresh(): Promise<void> {
		const [changes, suggestions] = await Promise.all([
			host.changes(this.root),
			host.suggestions(this.root)
		]);
		if (JSON.stringify(changes) !== JSON.stringify(this.$changes.get())) {
			const yoursBefore = JSON.stringify(this.$yours.get());
			this.$changes.set(changes);
			if (JSON.stringify(this.$yours.get()) !== yoursBefore) {
				await this.followYours();
			}
		}
		if (JSON.stringify(suggestions) !== JSON.stringify(this.$suggestions.get())) {
			this.$suggestions.set(suggestions);
		}
	}

	// Any change to your edits counts as an edit, also those the app makes for you, such as a kept outside change
	private async followYours(): Promise<void> {
		if (!this.$yours.get().length) {
			this.pendingSince = null;
			this.$message.set(null);
			return;
		}
		this.noteEdit();
		this.$message.set(await host.versionMessage(this.root).catch(() => null));
	}

	// MARK: - Versions

	/** Makes a version now, as ⌘S does, named `name` or the name typed in Changes, in either setting */
	async save(name?: string): Promise<void> {
		await this.flush(['']);
		const typed = (name ?? this.$draftName.get()).trim();
		if (await this.makeVersion(typed || null)) {
			this.$draftName.set('');
		}
	}

	/** Closing the workspace is a natural break */
	async close(): Promise<void> {
		if (this.$settings.get().isAutomatic) {
			await this.flush(['']);
			await this.makeVersion(null);
		}
	}

	setSettings(change: Partial<TVersionSettings>): void {
		const next = { ...this.$settings.get(), ...change };
		writeSettings(this.root, next);
		this.$settings.set(next);
		void this.watchClose();
	}

	// So closing the window or quitting makes a version even when the page can't run anything any more
	private async watchClose(): Promise<void> {
		await host.versionOnClose(this.$settings.get().isAutomatic ? this.root : null);
	}

	/** Resolves to whether it saved anything. Failures are told, and tried again at the next break. */
	private async makeVersion(
		name: string | null,
		options: { isBackup?: boolean; isOwnOnly?: boolean } = {}
	): Promise<boolean> {
		if (this.isVersioning) {
			return false;
		}
		this.isVersioning = true;
		let saved = 0;
		try {
			saved = await host.makeVersion(this.root, name, options.isOwnOnly ?? false);
		} catch (error) {
			this.lastEditAt = Date.now();
			tellError("Couldn't save a version", error);
		} finally {
			this.isVersioning = false;
		}
		if (saved === 0) {
			return false;
		}
		await this.refresh();
		await this.refreshSync();
		const shouldBackUp =
			this.$settings.get().isBackupAfterVersion && this.$sync.get().remote != null;
		if ((options.isBackup ?? true) && shouldBackUp) {
			void this.sync();
		}
		return true;
	}

	private isBreak(now: number): boolean {
		if (this.pendingSince == null) {
			return false;
		}
		const { idleMs, longestMs } = timers(this.$settings.get());
		const isIdle = now - this.lastEditAt >= idleMs;
		const isLong = now - this.pendingSince >= longestMs;
		const isNewDay = new Date(this.pendingSince).toDateString() !== new Date(now).toDateString();
		return isIdle || isLong || isNewDay;
	}

	private async poll(): Promise<void> {
		if (this.isPolling) {
			return;
		}
		this.isPolling = true;
		try {
			await this.refresh();
			const hasYours = this.$yours.get().length > 0;
			if (this.$settings.get().isAutomatic && hasYours && this.isBreak(Date.now())) {
				await this.makeVersion(null);
			}
		} finally {
			this.isPolling = false;
		}
	}

	// MARK: - Agent suggestions

	/**
	 * Keeps suggested files as your own edits. Each is tried, and the first failure is thrown after. Typing on an
	 * open page is written first, so the suggestion merges with it instead of the save timer writing over it.
	 */
	async keepSuggestion(set: string, paths: string[]): Promise<void> {
		await this.keeping(set, paths, (path) => host.keepSuggestion(this.root, set, path));
	}

	/**
	 * Keeps a suggestion that conflicted with another kept one, merged again against the file as it is now.
	 * Returns `false` when it changes the same lines and now shows against the current file for review instead.
	 */
	async keepSuggestionOnTop(set: string, path: string): Promise<boolean> {
		let isKept = false;
		await this.keeping(set, [path], async () => {
			isKept = await host.keepSuggestionOnTop(this.root, set, path);
		});
		return isKept;
	}

	async undoSuggestion(set: string, paths: string[]): Promise<void> {
		await this.eachThenRefresh(paths, (path) => host.undoSuggestion(this.root, set, path));
		this.versionKeptSet(set);
	}

	/** Keeps one part of an edit: `text` is the base with only that part applied */
	async keepSuggestionPart(set: string, path: string, text: string): Promise<void> {
		await this.keeping(set, [path], () => host.keepSuggestionPart(this.root, set, path, text));
	}

	/** Undoes one part of an edit: `text` is the suggestion without that part */
	async undoSuggestionPart(set: string, path: string, text: string): Promise<void> {
		await this.eachThenRefresh([path], () => host.undoSuggestionPart(this.root, set, path, text));
		this.versionKeptSet(set);
	}

	/**
	 * While versions are automatic, your edits so far become a version first and the agent's kept change set one of
	 * its own once nothing of it waits any more, so the two never mix
	 */
	private async keeping(
		set: string,
		paths: string[],
		keep: (path: string) => Promise<void>
	): Promise<void> {
		await this.flush(this.$settings.get().isAutomatic ? [''] : paths);
		if (this.$settings.get().isAutomatic) {
			await this.makeVersion(null, { isOwnOnly: true });
		}
		try {
			await this.eachThenRefresh(paths, keep);
		} finally {
			this.versionKeptSet(set);
		}
	}

	// In the background, so the review moves on at once
	private versionKeptSet(set: string): void {
		const isSetDone = !this.$suggestions.get().some((s) => s.id === set);
		if (this.$settings.get().isAutomatic && isSetDone) {
			void this.makeVersion(null);
		}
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

	// MARK: - Outside changes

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

	// MARK: - Sync and branches

	async refreshSync(): Promise<void> {
		this.$sync.set(await host.syncStatus(this.root));
	}

	/** Makes a version of your edits first while versions are automatic, so a pull merges onto a clean state */
	async sync(): Promise<void> {
		if (this.$sync.get().remote == null) {
			return;
		}
		// A version made while syncing is pushed by another sync right after
		if (this.$syncState.get().kind === 'syncing') {
			this.isSyncQueued = true;
			return;
		}
		if (this.$settings.get().isAutomatic && this.$yours.get().length > 0) {
			await this.flush(['']);
			await this.makeVersion(null, { isBackup: false });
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
		if (this.isSyncQueued) {
			this.isSyncQueued = false;
			await this.sync();
		}
	}

	async connect(url: string): Promise<void> {
		await host.setRemote(this.root, url);
		await this.refreshSync();
		await this.sync();
	}

	branches(): Promise<string[]> {
		return host.branches(this.root);
	}

	/** Switches branch, after making a version of your edits when `isSavingFirst`, since only versions move */
	async switchBranch(branch: string, isSavingFirst = false): Promise<void> {
		if (isSavingFirst) {
			await this.flush(['']);
			await this.makeVersion(null, { isBackup: false });
		}
		await host.switchBranch(this.root, branch);
		await this.refreshSync();
		await this.refresh();
		this.$pulls.set((n) => n + 1);
	}
}

// MARK: - Settings

function settingsKey(root: string): string {
	return `kioku:versions:${root}`;
}

function readSettings(root: string): TVersionSettings {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(settingsKey(root)) ?? '{}');
		const value = typeof stored === 'object' && stored != null ? stored : {};
		const settings = { ...DEFAULT_SETTINGS, ...value };
		if (!IDLE_MINUTES.includes(settings.idleMinutes)) {
			settings.idleMinutes = DEFAULT_SETTINGS.idleMinutes;
		}
		return settings;
	} catch {
		return DEFAULT_SETTINGS;
	}
}

function writeSettings(root: string, settings: TVersionSettings): void {
	localStorage.setItem(settingsKey(root), JSON.stringify(settings));
}

/** Breaks in milliseconds. The e2e tests shorten them with `window.kiokuVersionTimers` in a development build. */
function timers(settings: TVersionSettings): { idleMs: number; longestMs: number } {
	const shortened = import.meta.env.DEV
		? (window as { kiokuVersionTimers?: Partial<{ idleMs: number; longestMs: number }> })
				.kiokuVersionTimers
		: undefined;
	return {
		idleMs: shortened?.idleMs ?? settings.idleMinutes * 60_000,
		longestMs: shortened?.longestMs ?? LONGEST_MS
	};
}
