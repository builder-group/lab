import { createComputed, createState } from 'feature-state';
import { tellError } from '@/components';
import {
	commands,
	onFilesChanged,
	onVersionsChanged,
	type FileChange,
	type SyncResult,
	type SyncStatus
} from '@/environment';
import { errorMessage } from '@/lib';

export type TSyncState = { kind: 'idle' } | { kind: 'syncing' } | (SyncResult & { at: number });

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

// Only without a watcher, see `isWatched`, and between checks for a break that left edits waiting
const POLL_MS = 1500;
// One version never spans more than about an hour of continuous editing, such as a whole afternoon
const LONGEST_MS = 60 * 60_000;
// With versions only when the person saves, edits older than this are mentioned in the footer and top bar.
// Automatic versions need no warning while things are fine.
const OVERDUE_MS = 10 * 60_000;
const DEFAULT_SETTINGS: TVersionSettings = {
	isAutomatic: true,
	idleMinutes: 15,
	isBackupAfterVersion: true
};

/**
 * Tracks what changed since the last version, saves versions and syncs them. Every edit is on disk at once; a
 * version is made at the first natural break: some minutes without edits, about an hour of editing, midnight,
 * before a sync, and closing the workspace or the app (see `commands::close_version` in Rust). Files agents wrote
 * become a version of their own, after the person's edits.
 *
 * Changes are read again when Rust says files changed, by the app or outside it, and versions when a ref moved, so
 * nothing polls while nothing changes. Only a workspace without a watcher polls, every 1.5 s. Acting on a change,
 * such as keeping or discarding it, changes files, so that goes through `WorkspaceCx`.
 */
export class VersionsCx {
	readonly $changes = createState<FileChange[]>([]);
	readonly $sync = createState<SyncStatus>({
		remote: null,
		ahead: 0,
		behind: 0,
		branch: null,
		isDefaultBranch: true
	});
	readonly $syncState = createState<TSyncState>({ kind: 'idle' });
	/** Bumped when a sync or a branch switch changed files here, so open pages reload */
	readonly $pulls = createState(0);
	/** Bumped when a version or branch moved, here or outside the app, so lists of versions load again */
	readonly $history = createState(0);
	readonly $settings: ReturnType<typeof createState<TVersionSettings>>;
	/** Since when some of your edits haven't been in a version, `null` while every edit is in one */
	readonly $unversionedSince = createState<number | null>(null);
	/** The name typed for the next version in Changes, used by ⌘S too */
	readonly $draftName = createState('');
	/** The message your edits not in a version yet would get, `null` without any */
	readonly $message = createState<string | null>(null);
	/** Changes made in Kioku or by agents through `kioku mcp`, all not in a version yet */
	readonly $yours = createComputed(this.$changes, (changes) =>
		changes.filter((c) => c.origin === 'you')
	);
	readonly $outside = createComputed(this.$changes, (changes) =>
		changes.filter((c) => c.origin === 'outside')
	);

	private readonly root: string;
	private readonly flush: (paths: string[]) => Promise<void>;
	private readonly isWatched: boolean;
	// When the last edit was made
	private lastEditAt = 0;
	private isMounted = false;
	private breakTimer: number | undefined;
	private refreshing: Promise<void> | null = null;
	private isRefreshQueued = false;
	private isVersioning = false;
	private isSyncQueued = false;

	/**
	 * `flush` writes open pages' typing below `paths`, `['']` for all of them, so a version has every keystroke.
	 * `isWatched` says a watcher in Rust tells of changes, see `WorkspaceInfo`; without one this polls.
	 */
	constructor(
		root: string,
		flush: (paths: string[]) => Promise<void> = async () => {},
		isWatched = true
	) {
		this.root = root;
		this.flush = flush;
		this.isWatched = isWatched;
		this.$settings = createState(readSettings(root));
	}

	mount(): () => void {
		this.isMounted = true;
		void this.refresh();
		void this.refreshSync();
		void this.watchClose();
		const stopFiles = onFilesChanged(this.root, () => this.refreshSoon());
		const stopVersions = onVersionsChanged(this.root, () => {
			this.$history.set((n) => n + 1);
			void this.refreshSync();
			this.refreshSoon();
		});
		const poll = this.isWatched ? undefined : window.setInterval(() => this.refreshSoon(), POLL_MS);
		// Also checks for a break again, as timers wait longer while the Mac sleeps
		const onFocus = (): void => {
			this.refreshSoon();
			void this.refreshSync();
			this.scheduleBreak();
		};
		window.addEventListener('focus', onFocus);
		return () => {
			this.isMounted = false;
			window.clearTimeout(this.breakTimer);
			window.clearInterval(poll);
			stopFiles();
			stopVersions();
			window.removeEventListener('focus', onFocus);
			void commands.versionOnClose(null);
		};
	}

	/** A write of the window's: the break for the next version waits from now */
	noteEdit(): void {
		this.lastEditAt = Date.now();
		this.scheduleBreak();
	}

	/** Whether some of your edits have waited for a version long enough to mention, at `now` */
	isOverdue(now: number): boolean {
		if (this.$settings.get().isAutomatic) {
			return false;
		}
		const since = this.$unversionedSince.get();
		return since != null && now - since >= OVERDUE_MS;
	}

	/** Reads the changes again, once more after a read in progress, so a burst of events costs at most two reads */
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

	async refresh(): Promise<void> {
		const changes = await commands.changes(this.root);
		if (JSON.stringify(changes) !== JSON.stringify(this.$changes.get())) {
			const yoursBefore = JSON.stringify(this.$yours.get());
			this.$changes.set(changes);
			if (JSON.stringify(this.$yours.get()) !== yoursBefore) {
				await this.followYours();
			}
		}
	}

	// Any change to your edits counts as an edit, also an agent's write and a kept outside change
	private async followYours(): Promise<void> {
		if (!this.$yours.get().length) {
			this.$unversionedSince.set(null);
			window.clearTimeout(this.breakTimer);
			this.$message.set(null);
			return;
		}
		if (this.$unversionedSince.get() == null) {
			this.$unversionedSince.set(Date.now());
		}
		this.noteEdit();
		this.$message.set(await commands.versionMessage(this.root).catch(() => null));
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
		this.scheduleBreak();
		void this.watchClose();
	}

	// So closing the window or quitting makes a version even when the page can't run anything any more
	private async watchClose(): Promise<void> {
		await commands.versionOnClose(this.$settings.get().isAutomatic ? this.root : null);
	}

	/** Resolves to whether it saved anything. Failures are told, and tried again at the next break. */
	private async makeVersion(
		name: string | null,
		options: { isBackup?: boolean } = {}
	): Promise<boolean> {
		if (this.isVersioning) {
			return false;
		}
		this.isVersioning = true;
		let saved = 0;
		try {
			saved = await commands.makeVersion(this.root, name);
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
		const since = this.$unversionedSince.get();
		if (since == null) {
			return false;
		}
		const { idleMs, longestMs } = timers(this.$settings.get());
		const isIdle = now - this.lastEditAt >= idleMs;
		const isLong = now - since >= longestMs;
		const isNewDay = new Date(since).toDateString() !== new Date(now).toDateString();
		return isIdle || isLong || isNewDay;
	}

	// Wakes up when the next break is due: the idle time after the last edit, the longest run or midnight
	private scheduleBreak(atLeastMs = 0): void {
		window.clearTimeout(this.breakTimer);
		const since = this.$unversionedSince.get();
		if (!this.isMounted || since == null || !this.$settings.get().isAutomatic) {
			return;
		}
		const { idleMs, longestMs } = timers(this.$settings.get());
		const midnight = new Date(since);
		midnight.setHours(24, 0, 0, 0);
		const due = Math.min(this.lastEditAt + idleMs, since + longestMs, midnight.getTime());
		this.breakTimer = window.setTimeout(
			() => void this.checkBreak(),
			Math.max(atLeastMs, due - Date.now())
		);
	}

	private async checkBreak(): Promise<void> {
		await this.refresh();
		const hasYours = this.$yours.get().length > 0;
		if (this.$settings.get().isAutomatic && hasYours && this.isBreak(Date.now())) {
			await this.makeVersion(null);
		}
		// Edits still waiting, such as new ones meanwhile, or ones a version in progress or a failed one left
		this.scheduleBreak(POLL_MS);
	}

	// MARK: - Sync and branches

	async refreshSync(): Promise<void> {
		this.$sync.set(await commands.syncStatus(this.root));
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
			const result = await commands.sync(this.root);
			this.$syncState.set({ ...result, at: Date.now() });
			if (result.kind === 'synced' && result.pulled) {
				this.$pulls.set((n) => n + 1);
			}
		} catch (error) {
			this.$syncState.set({ kind: 'failed', message: errorMessage(error), at: Date.now() });
		}
		await this.refreshSync();
		await this.refresh();
		if (this.isSyncQueued) {
			this.isSyncQueued = false;
			await this.sync();
		}
	}

	async connect(url: string): Promise<void> {
		await commands.setRemote(this.root, url);
		await this.refreshSync();
		await this.sync();
	}

	branches(): Promise<string[]> {
		return commands.branches(this.root);
	}

	/** Switches branch, after making a version of your edits when `isSavingFirst`, since only versions move */
	async switchBranch(branch: string, isSavingFirst = false): Promise<void> {
		if (isSavingFirst) {
			await this.flush(['']);
			await this.makeVersion(null, { isBackup: false });
		}
		await commands.switchBranch(this.root, branch);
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
