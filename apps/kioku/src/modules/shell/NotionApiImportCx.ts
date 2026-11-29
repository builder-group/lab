import { createState } from 'feature-state';
import { commands, onImportProgress, type ImportSummary } from '@/environment';
import { errorMessage } from '@/lib';
import type { WorkspaceCx } from '../workspace';

/**
 * An import through Notion's API, which keeps running while its dialog is closed. A stopped import resumes from what
 * it read. See src-tauri/src/modules/import/notion_api/mod.rs
 */
export class NotionApiImportCx {
	readonly $state = createState<TNotionApiState>({ kind: 'loading' });

	private readonly workspace: WorkspaceCx;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
	}

	/** Reads whether a secret is kept and an import was stopped, unless one runs from this window */
	async refresh(): Promise<void> {
		if (this.$state.get().kind === 'running') {
			return;
		}
		try {
			const status = await commands.notionApiStatus(this.workspace.root);
			if (status.isRunning) {
				// Started before the window reloaded, so its end only shows in its status
				this.$state.set({
					kind: 'running',
					phase: 'Importing',
					done: 0,
					total: 0,
					requests: 0,
					isStopping: false
				});
				const shown = this.$state.get();
				setTimeout(() => {
					if (this.$state.get() === shown) {
						void this.ready();
					}
				}, 2000);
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
		this.$state.set({
			kind: 'running',
			phase: 'Reading pages',
			done: 0,
			total: 0,
			requests: 0,
			isStopping: false
		});
		const stop = onImportProgress((progress) => {
			const state = this.$state.get();
			if (state.kind === 'running') {
				this.$state.set({ ...state, ...progress });
			}
		});
		try {
			const outcome = await this.workspace.importNotionApi();
			if (outcome.summary != null) {
				this.$state.set({ kind: 'done', summary: outcome.summary });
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
		} finally {
			stop();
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
