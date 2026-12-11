import { createState } from 'feature-state';
import { tellError, toasts } from '@/components';
import {
	commands,
	deviceSetting,
	isBoolean,
	isObject,
	onFilesChanged,
	onVersionsChanged,
	type FileChange,
	type SyncStatus
} from '@/environment';
import { watchBusy } from '@/lib';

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
// A change list that couldn't be read is read again after this
const RETRY_MS = 5000;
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
 * Tracks what changed since the last version and saves versions, which `SyncCx` backs up. Every edit is on disk at
 * once; a version is made at the first natural break: some minutes without edits, about an hour of editing,
 * midnight, a sync that brings changes to files with edits, and closing the workspace or the app (see
 * `commands::close_version` in Rust). Files agents wrote become a version of their own, after the person's edits.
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
	/** Bumped when a sync or a branch switch changed files here, so open pages reload */
	readonly $pulls = createState(0);
	/** Bumped when a version or branch moved, here or outside the app, so lists of versions load again */
	readonly $history = createState(0);
	readonly $settings: ReturnType<typeof createState<TVersionSettings>>;
	/** Since when some of your edits haven't been in a version, `null` while every edit is in one */
	readonly $unversionedSince = createState<number | null>(null);
	/** The message your edits not in a version yet would get, `null` without any */
	readonly $message = createState<string | null>(null);
	/** A version the person asked for is being made, see `saveByHand` */
	readonly $isSaving = createState(false);

	private readonly root: string;
	private readonly flush: (paths: string[]) => Promise<void>;
	private readonly isWatched: boolean;
	private readonly isReadOnly: () => boolean;
	// When the last edit was made
	private lastEditAt = 0;
	private isMounted = false;
	private breakTimer: number | undefined;
	private retryTimer: number | undefined;
	private refreshing: Promise<void> | null = null;
	private isRefreshQueued = false;
	private isVersioning = false;
	// What the next version's name was last read for, see `followYours`
	private messageKey = '';
	private readonly versionListeners = new Set<() => void>();

	/**
	 * `flush` writes open pages' typing below `paths`, `['']` for all of them, so a version has every keystroke.
	 * `isWatched` says a watcher in Rust tells of changes, see `WorkspaceInfo`; without one this polls. No version is
	 * made while `isReadOnly`, see `useIsReadOnly`.
	 */
	constructor(
		root: string,
		flush: (paths: string[]) => Promise<void> = async () => {},
		isWatched = true,
		isReadOnly = () => false
	) {
		this.root = root;
		this.flush = flush;
		this.isWatched = isWatched;
		this.isReadOnly = isReadOnly;
		this.$settings = createState(readSettings(root));
	}

	/** Calls `listener` after each version saved, for `SyncCx` to back it up; returns the stop */
	onVersion(listener: () => void): () => void {
		this.versionListeners.add(listener);
		return () => void this.versionListeners.delete(listener);
	}

	mount(): () => void {
		this.isMounted = true;
		const stopBusy = watchBusy('versions', () => this.refreshing != null || this.isVersioning);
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
		// Settings changed in another window
		const stopSettings = VERSION_SETTINGS.at(this.root).listen((settings) => {
			this.$settings.set(settings);
			this.scheduleBreak();
		});
		return () => {
			stopBusy();
			stopSettings();
			this.isMounted = false;
			window.clearTimeout(this.breakTimer);
			window.clearTimeout(this.retryTimer);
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

	/**
	 * Reads the changes again, once more after a read in progress, so a burst of events costs at most two reads. A read
	 * that fails, such as git timing out on a busy Mac, is tried again a moment later.
	 */
	refreshSoon(): void {
		if (this.refreshing != null) {
			this.isRefreshQueued = true;
			return;
		}
		window.clearTimeout(this.retryTimer);
		this.refreshing = this.refresh()
			.catch((error: unknown) => {
				console.error(error);
				if (this.isMounted) {
					this.retryTimer = window.setTimeout(() => this.refreshSoon(), RETRY_MS);
				}
			})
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
			const yoursBefore = JSON.stringify(this.$changes.get());
			this.$changes.set(changes);
			if (JSON.stringify(this.$changes.get()) !== yoursBefore) {
				await this.followYours();
			}
		}
	}

	/*
	 * Any change counts as an edit, also an agent's write and an outside change. The next version's
	 * name is read again only when the files it names could change it, not on each save of a file already in it.
	 */
	private async followYours(): Promise<void> {
		const yours = this.$changes.get();
		if (!yours.length) {
			this.$unversionedSince.set(null);
			window.clearTimeout(this.breakTimer);
			this.$message.set(null);
			this.messageKey = '';
			return;
		}
		if (this.$unversionedSince.get() == null) {
			this.$unversionedSince.set(Date.now());
		}
		this.noteEdit();
		const key = JSON.stringify(
			yours.map((c) => [c.path, c.state, c.renamedFrom, c.renamedTo, c.agents.length > 0])
		);
		if (key === this.messageKey) {
			return;
		}
		this.messageKey = key;
		const message = await commands.versionMessage(this.root).catch(() => null);
		if (message == null) {
			// Read again on the next change
			this.messageKey = '';
		}
		this.$message.set(message);
	}

	// MARK: - Versions

	/** Makes a version now, as ⌘S and Save version do, named `name` or the name Kioku gives it, in either setting */
	async save(name?: string): Promise<TVersionMade> {
		await this.flush(['']);
		return this.makeVersion(name?.trim() || null);
	}

	/**
	 * Makes a version the person asked for, with ⌘S, Save version or its "Save with a name…", and says how it went in a
	 * toast, since Changes, where the files go, is often not shown. A second ask while one is being made does nothing;
	 * a failure is told as `save`'s.
	 */
	async saveByHand(name?: string): Promise<void> {
		if (this.$isSaving.get()) {
			return;
		}
		this.$isSaving.set(true);
		let made: TVersionMade;
		try {
			made = await this.save(name);
		} catch (error) {
			// Writing the open pages' typing first failed
			tellError("Couldn't save a version", error);
			return;
		} finally {
			this.$isSaving.set(false);
		}
		if (made === 'saved') {
			toasts.add({ title: 'Version saved', type: 'success' });
		} else if (made === 'nothing') {
			toasts.add({ title: 'No changes since the last version' });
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

	/** Failures are told, and tried again at the next break */
	private async makeVersion(
		name: string | null,
		options: { isBackup?: boolean } = {}
	): Promise<TVersionMade> {
		if (this.isVersioning || this.isReadOnly()) {
			return 'refused';
		}
		this.isVersioning = true;
		let saved: number;
		try {
			saved = await commands.makeVersion(this.root, name);
		} catch (error) {
			this.lastEditAt = Date.now();
			tellError("Couldn't save a version", error);
			return 'refused';
		} finally {
			this.isVersioning = false;
		}
		if (saved === 0) {
			return 'nothing';
		}
		await this.refresh();
		await this.refreshSync();
		if (options.isBackup ?? true) {
			this.versionListeners.forEach((listener) => listener());
		}
		return 'saved';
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
		try {
			await this.refresh();
			const hasYours = this.$changes.get().length > 0;
			if (this.$settings.get().isAutomatic && hasYours && this.isBreak(Date.now())) {
				await this.makeVersion(null);
			}
		} catch (error) {
			// A change list that couldn't be read is read again at the next check
			console.error(error);
		} finally {
			// Edits still waiting, such as new ones meanwhile, or ones a version in progress or a failed one left
			this.scheduleBreak(POLL_MS);
		}
	}

	// MARK: - Sync and branches

	async refreshSync(): Promise<void> {
		this.$sync.set(await commands.syncStatus(this.root));
	}

	/** Makes a version of your edits for a sync while versions are automatic, so a pull merges onto what is saved */
	async saveForSync(): Promise<void> {
		if (this.$settings.get().isAutomatic && this.$changes.get().length > 0) {
			await this.flush(['']);
			await this.makeVersion(null, { isBackup: false });
		}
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

// A setting of the person's per workspace
const VERSION_SETTINGS = deviceSetting<TVersionSettings>({
	name: 'versions',
	is: (value): value is TVersionSettings =>
		isObject(value) &&
		isBoolean(value['isAutomatic']) &&
		IDLE_MINUTES.some((minutes) => minutes === value['idleMinutes']) &&
		isBoolean(value['isBackupAfterVersion']),
	fallback: DEFAULT_SETTINGS
});

function readSettings(root: string): TVersionSettings {
	return VERSION_SETTINGS.at(root).read();
}

function writeSettings(root: string, settings: TVersionSettings): void {
	VERSION_SETTINGS.at(root).write(settings);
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

/** What became of a version to make: it was made, or nothing had changed, or it couldn't be made now */
export type TVersionMade = 'saved' | 'nothing' | 'refused';
