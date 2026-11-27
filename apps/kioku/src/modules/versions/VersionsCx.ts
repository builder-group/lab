import { createComputed, createState } from 'feature-state';
import { host, type TChange, type TSyncResult, type TSyncStatus } from '@/environment';
import { describeChanges } from './describe-changes';

export type TSyncState = { kind: 'idle' } | { kind: 'syncing' } | (TSyncResult & { at: number });

const POLL_MS = 1500;
// Your own edits become a version once you have paused typing this long
const AUTO_SAVE_IDLE_MS = 2 * 60_000;

/** Tracks what changed since the last version, saves versions and syncs them */
export class VersionsCx {
	readonly $changes = createState<TChange[]>([]);
	readonly $sync = createState<TSyncStatus>({ remote: null, ahead: 0, behind: 0 });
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

	private readonly root: string;
	private lastEditAt = 0;
	private isPolling = false;

	constructor(root: string) {
		this.root = root;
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
		const changes = await host.changes(this.root);
		if (JSON.stringify(changes) !== JSON.stringify(this.$changes.get())) {
			this.$changes.set(changes);
		}
	}

	async refreshSync(): Promise<void> {
		this.$sync.set(await host.syncStatus(this.root));
	}

	async keep(paths: string[]): Promise<void> {
		await host.keepChanges(this.root, paths);
		await this.refresh();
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
