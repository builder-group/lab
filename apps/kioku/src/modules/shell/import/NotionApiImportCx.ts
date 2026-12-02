import { createState } from 'feature-state';
import { commands, onImportProgress, type ImportSummary } from '@/environment';
import { errorMessage } from '@/lib';
import type { WorkspaceCx } from '../../workspace';

/**
 * An import through Notion's API, which keeps running while its dialog is closed, its phase and count shown by the
 * sidebar's background-work line. A stopped import resumes from what it read. See
 * src-tauri/src/modules/import/notion_api/mod.rs
 */
export class NotionApiImportCx {
	readonly $state = createState<TNotionApiState>({ kind: 'loading' });

	private readonly workspace: WorkspaceCx;
	private readonly onFinished: (summary: ImportSummary) => void;
	private pollTimer: number | undefined;

	/** `onFinished` hears each import that ends with everything imported, once, also one followed after a reload */
	constructor(workspace: WorkspaceCx, onFinished: (summary: ImportSummary) => void = () => {}) {
		this.workspace = workspace;
		this.onFinished = onFinished;
	}

	/** Follows the import's progress, and finds one that runs already, such as after a reload */
	mount(): () => void {
		const stop = onImportProgress((progress) => {
			const state = this.$state.get();
			if (state.kind === 'running') {
				this.$state.set({ ...state, ...progress });
			}
		});
		void this.refresh();
		return () => {
			stop();
			window.clearTimeout(this.pollTimer);
		};
	}

	/**
	 * Reads whether a secret is kept and an import runs or was stopped, unless one runs from this window. `isPolling`
	 * reads an import started elsewhere again while it runs.
	 */
	async refresh(isPolling = false): Promise<void> {
		if (this.$state.get().kind === 'running' && !isPolling) {
			return;
		}
		try {
			const status = await commands.notionApiStatus(this.workspace.root);
			if (status.isRunning) {
				// Started before the window reloaded, so its end only shows in its status, read again until it ends
				const state = this.$state.get();
				this.$state.set({
					kind: 'running',
					phase: status.progress?.phase ?? 'Importing',
					done: status.progress?.done ?? 0,
					total: status.progress?.total ?? 0,
					requests: status.progress?.requests ?? 0,
					isStopping: state.kind === 'running' && state.isStopping
				});
				window.clearTimeout(this.pollTimer);
				this.pollTimer = window.setTimeout(() => void this.refresh(true), 2000);
				return;
			}
			// An import followed by polling ended: done unless it was stopped
			const wasFollowed = isPolling && this.$state.get().kind === 'running';
			if (wasFollowed && status.stoppedAt == null && status.finished != null) {
				this.$state.set({ kind: 'done', summary: status.finished });
				this.onFinished(status.finished);
				return;
			}
			this.$state.set({ kind: 'ready', hasSecret: status.hasSecret, stoppedAt: status.stoppedAt });
		} catch (e) {
			this.$state.set({
				kind: 'failed',
				message: errorMessage(e),
				hasSecret: false,
				stoppedAt: null
			});
		}
	}

	/** Keeps the secret in the Keychain, then imports */
	async importWith(secret: string): Promise<void> {
		try {
			await commands.notionApiSaveSecret(secret);
		} catch (e) {
			this.$state.set({
				kind: 'failed',
				message: errorMessage(e),
				hasSecret: false,
				stoppedAt: null
			});
			return;
		}
		await this.import();
	}

	/** Imports everything shared with the integration, or resumes a stopped import */
	async import(): Promise<void> {
		window.clearTimeout(this.pollTimer);
		this.$state.set({
			kind: 'running',
			phase: 'Reading pages',
			done: 0,
			total: 0,
			requests: 0,
			isStopping: false
		});
		try {
			const outcome = await this.workspace.maker.importNotionApi();
			if (outcome.summary != null) {
				this.$state.set({ kind: 'done', summary: outcome.summary });
				this.onFinished(outcome.summary);
			} else {
				await this.ready();
			}
		} catch (e) {
			const status = await commands.notionApiStatus(this.workspace.root).catch(() => null);
			this.$state.set({
				kind: 'failed',
				message: errorMessage(e),
				hasSecret: status?.hasSecret ?? false,
				stoppedAt: status?.stoppedAt ?? null
			});
		}
	}

	/** Stops after the requests on their way; what was read stays for resuming */
	async stop(): Promise<void> {
		const state = this.$state.get();
		if (state.kind === 'running') {
			this.$state.set({ ...state, isStopping: true });
		}
		await commands.notionApiStop(this.workspace.root);
	}

	/** Forgets a stopped import, so the next one reads everything again */
	async startOver(): Promise<void> {
		await commands.notionApiStartOver(this.workspace.root);
		await this.ready();
	}

	private async ready(): Promise<void> {
		this.$state.set({ kind: 'loading' });
		await this.refresh();
	}
}

export type TNotionApiState =
	| { kind: 'loading' }
	| { kind: 'ready'; hasSecret: boolean; stoppedAt: number | null }
	| {
			kind: 'running';
			phase: string;
			done: number;
			total: number;
			/** Requests sent to Notion and files downloaded so far */
			requests: number;
			isStopping: boolean;
	  }
	| { kind: 'done'; summary: ImportSummary }
	| { kind: 'failed'; message: string; hasSecret: boolean; stoppedAt: number | null };
