import { createState } from 'feature-state';
import { tellError } from '@/components';
import {
	commands,
	onBackupProgress,
	type ConflictKeep,
	type SyncConflicts,
	type SyncResult
} from '@/environment';
import { errorMessage } from '@/lib';
import type { VersionsCx } from './VersionsCx';

export type TSyncState = { kind: 'idle' } | { kind: 'syncing' } | (SyncResult & { at: number });

/** An upload in progress: the size of what goes up, and how much of it is sent, `null` while it gets ready */
export interface TUpload {
	bytes: number;
	percent: number | null;
}

// Pulls this often while the window is open, and on focus once this long has passed since the last sync
const PULL_EVERY_MS = 5 * 60_000;
const FOCUS_AFTER_MS = 30_000;
// Offline, the next try waits twice as long each time, from 15 seconds up to 5 minutes
const FIRST_RETRY_MS = 15_000;
const LONGEST_RETRY_MS = 5 * 60_000;

/**
 * Backing the workspace up to its remote and bringing the other device's versions in. A sync runs on open, on
 * focus, every few minutes and after each version, all in the background; offline, it tries again on its own. A
 * pull merges only what is saved: when the other device changed files with your edits not in a version yet, a sync
 * makes a version of them first while versions are automatic, and otherwise waits for the person.
 *
 * Files both devices changed in ways that don't merge wait in `$conflicts` for the person to choose on, one file at a
 * time, and the merge is saved once each has a choice, see `choose`.
 */
export class SyncCx {
	readonly $state = createState<TSyncState>({ kind: 'idle' });
	/** When a sync last ended with this Mac's versions on the remote and the remote's here */
	readonly $backedUpAt = createState<number | null>(null);
	/** The files changed on both devices that wait for the person, `null` while there are none */
	readonly $conflicts = createState<SyncConflicts | null>(null);
	/** What the person chose for each file in `$conflicts`, by path */
	readonly $choices = createState<Record<string, ConflictKeep>>({});
	/**
	 * The last time every file in `$conflicts` had a choice and the merge was saved, with where Keep both put the
	 * other device's copies, so the screen can say so. `null` once new conflicts come.
	 */
	readonly $resolved = createState<{ copies: string[]; at: number } | null>(null);
	/** How far the versions going up are while a sync uploads, `null` otherwise */
	readonly $upload = createState<TUpload | null>(null);
	/**
	 * The repository address typed into Settings › Versions and backup and not connected yet. It lives here rather than in the
	 * field, so Settings drawn again, closed or opened another way keeps what was typed.
	 */
	readonly $address = createState('');

	private readonly root: string;
	private readonly versions: VersionsCx;
	private isQueued = false;
	private lastStartedAt = 0;
	private retryMs = FIRST_RETRY_MS;
	private retryTimer: number | undefined;

	constructor(root: string, versions: VersionsCx) {
		this.root = root;
		this.versions = versions;
	}

	mount(): () => void {
		let isMounted = true;
		const stopBackup = this.versions.onVersion(() => {
			if (this.versions.$settings.get().isBackupAfterVersion) {
				void this.sync();
			}
		});
		void this.versions.refreshSync().then(() => {
			if (isMounted) {
				void this.sync();
			}
		});
		const onFocus = (): void => {
			if (Date.now() - this.lastStartedAt >= FOCUS_AFTER_MS) {
				void this.sync();
			}
		};
		const onOnline = (): void => void this.sync();
		const interval = window.setInterval(() => void this.sync(), PULL_EVERY_MS);
		window.addEventListener('focus', onFocus);
		window.addEventListener('online', onOnline);
		const stopProgress = onBackupProgress((progress) => {
			if (progress.root === this.root && this.$state.get().kind === 'syncing') {
				this.$upload.set({ bytes: progress.bytes, percent: progress.percent });
			}
		});
		return () => {
			isMounted = false;
			stopProgress();
			stopBackup();
			window.clearInterval(interval);
			window.clearTimeout(this.retryTimer);
			window.removeEventListener('focus', onFocus);
			window.removeEventListener('online', onOnline);
		};
	}

	get hasRemote(): boolean {
		return this.versions.$sync.get().remote != null;
	}

	/** Syncs now, or right after the sync in progress */
	async sync(): Promise<void> {
		if (!this.hasRemote) {
			return;
		}
		if (this.$state.get().kind === 'syncing') {
			this.isQueued = true;
			return;
		}
		window.clearTimeout(this.retryTimer);
		this.lastStartedAt = Date.now();
		this.$state.set({ kind: 'syncing' });
		await this.settle(() => commands.sync(this.root), { canSaveFirst: true });
		if (this.isQueued) {
			this.isQueued = false;
			await this.sync();
		}
	}

	/**
	 * Connects the repository at `url` and syncs, with `$upload` saying how far a long first upload is. Throws, with
	 * what happened in words, when this Mac can't reach it, it holds something else, the upload fails or the person
	 * stops it; the address is then not kept.
	 */
	async connect(url: string): Promise<void> {
		this.$state.set({ kind: 'syncing' });
		try {
			await this.versions.saveForSync();
			await this.settle(() => commands.connectBackup(this.root, url), { isThrown: true });
		} finally {
			this.$upload.set(null);
			if (this.$state.get().kind === 'syncing') {
				this.$state.set({ kind: 'idle' });
			}
		}
	}

	/** Stops a `connect` in progress, which then throws and keeps nothing */
	async stopConnecting(): Promise<void> {
		await commands.stopConnecting(this.root);
	}

	/** Stops backing up; versions stay on this Mac and the repository keeps what it has */
	async stop(): Promise<void> {
		await commands.stopBackup(this.root);
		window.clearTimeout(this.retryTimer);
		this.$state.set({ kind: 'idle' });
		this.$backedUpAt.set(null);
		this.$conflicts.set(null);
		this.$choices.set({});
		this.$resolved.set(null);
		await this.versions.refreshSync();
	}

	/** Saves your edits as a version and syncs, for edits the other device's versions wait on */
	async saveAndSync(): Promise<void> {
		await this.versions.save();
		await this.sync();
	}

	// MARK: - Conflicts

	/**
	 * Records the person's choice for a file in conflict. Once every file has one, the merge is saved with them and
	 * synced, and `$resolved` says so with where Keep both put the other device's copies.
	 */
	async choose(path: string, keep: ConflictKeep): Promise<void> {
		const conflicts = this.$conflicts.get();
		if (conflicts == null) {
			return;
		}
		const choices = { ...this.$choices.get(), [path]: keep };
		this.$choices.set(choices);
		const list = conflicts.files.flatMap((file) => {
			const chosen = choices[file.path];
			return chosen == null ? [] : [{ path: file.path, keep: chosen }];
		});
		if (list.length < conflicts.files.length) {
			return;
		}
		this.$state.set({ kind: 'syncing' });
		try {
			await this.settle(
				async () => {
					const resolved = await commands.resolveConflicts(
						this.root,
						conflicts.ours,
						conflicts.theirs,
						list
					);
					// The merge is saved here, also when the backup after it waits for the network
					if (resolved.result.kind !== 'conflict') {
						this.$conflicts.set(null);
						this.$choices.set({});
						this.$resolved.set({ copies: resolved.copies, at: Date.now() });
					}
					return resolved.result;
				},
				{ isThrown: true }
			);
		} catch (error) {
			// Such as a version saved here meanwhile: the files are looked at again
			tellError("Couldn't finish syncing", error);
			this.$choices.set({});
			await this.loadConflicts();
		}
	}

	/** Takes a choice back, before the last one finishes the merge */
	unchoose(path: string): void {
		const { [path]: _, ...rest } = this.$choices.get();
		this.$choices.set(rest);
	}

	draft(path: string): Promise<string> {
		const conflicts = this.$conflicts.get();
		if (conflicts == null) {
			return Promise.resolve('');
		}
		return commands.conflictDraft(this.root, conflicts.ours, conflicts.theirs, path);
	}

	private async loadConflicts(): Promise<void> {
		const conflicts = await commands.syncConflicts(this.root).catch(() => null);
		this.$conflicts.set(conflicts);
		if (conflicts == null) {
			this.$choices.set({});
		} else {
			this.$resolved.set(null);
		}
	}

	// MARK: - Results

	/**
	 * Runs a sync step and takes its result. With `canSaveFirst`, edits not in a version yet that the other device's
	 * versions wait on are saved as a version and the step runs again, while versions are automatic.
	 */
	private async settle(
		run: () => Promise<SyncResult>,
		options: { isThrown?: boolean; canSaveFirst?: boolean } = {}
	): Promise<void> {
		let result: SyncResult;
		try {
			result = await run();
			const canSave = options.canSaveFirst === true && this.versions.$settings.get().isAutomatic;
			if (result.kind === 'unsaved' && canSave) {
				await this.versions.saveForSync();
				result = await run();
			}
		} catch (error) {
			if (options.isThrown === true) {
				throw error;
			}
			result = { kind: 'failed', message: errorMessage(error) };
		}
		const at = Date.now();
		this.$upload.set(null);
		this.$state.set({ ...result, at });
		if (result.kind === 'synced') {
			this.$backedUpAt.set(at);
			this.retryMs = FIRST_RETRY_MS;
			if (result.pulled) {
				this.versions.$pulls.set((n) => n + 1);
			}
		}
		if (result.kind === 'offline') {
			this.retryLater();
		}
		if (result.kind === 'conflict') {
			await this.loadConflicts();
		} else if (result.kind === 'synced') {
			this.$conflicts.set(null);
			this.$choices.set({});
		}
		await this.versions.refreshSync();
		await this.versions.refresh();
	}

	private retryLater(): void {
		window.clearTimeout(this.retryTimer);
		const wait = retryOverride() ?? this.retryMs;
		this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
		this.retryTimer = window.setTimeout(() => void this.sync(), wait);
	}
}

/** The e2e tests shorten the wait before trying again with `window.kiokuSyncRetryMs` in a development build */
function retryOverride(): number | undefined {
	return import.meta.env.DEV
		? (window as { kiokuSyncRetryMs?: number }).kiokuSyncRetryMs
		: undefined;
}
