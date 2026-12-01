import { createComputed, createState } from 'feature-state';
import { commands } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import { isImportReport, setupState, type TSetupState } from './setup-steps';

/**
 * "Finish setting up": which steps the workspace has done, read from its pages, backup, agents and favorites, and
 * whether the person put the card away. Putting it away and an agent connected from this window are this device's,
 * kept by the window per workspace like other personal state.
 */
export class SetupCx {
	/** Whether the card was put away with ×; the workspace menu's "Finish setting up" brings it back */
	readonly $isDismissed: ReturnType<typeof createState<boolean>>;
	/** Agents that have used the workspace through `kioku mcp`, from this device's records */
	readonly $agents = createState<string[]>([]);
	/** Whether Connect an agent added Kioku to Claude Code from this window, before the agent's first call */
	readonly $hasConnected: ReturnType<typeof createState<boolean>>;
	/** Whether an import's report was seen here, so the step stays done once the report is moved or deleted */
	readonly $hasImported: ReturnType<typeof createState<boolean>>;
	readonly $state: ReturnType<typeof computeState>;

	private readonly workspace: WorkspaceCx;
	private readonly key: string;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
		this.key = `kioku:setup:${workspace.info.path}`;
		const stored = readRecord(this.key);
		this.$isDismissed = createState(stored.isDismissed === true);
		this.$hasConnected = createState(stored.hasConnected === true);
		this.$hasImported = createState(stored.hasImported === true);
		this.$state = computeState(workspace, this.$agents, this.$hasConnected, this.$hasImported);
	}

	/**
	 * Reads which agents have used the workspace now and when the window comes back to the front. An agent's edit
	 * names it in the change list as it lands, which counts at once.
	 */
	mount(): () => void {
		void this.readAgents();
		const read = (): void => {
			if (!this.$agents.get().length) {
				void this.readAgents();
			}
		};
		window.addEventListener('focus', read);
		const unlisten = this.workspace.versions.$changes.listen(({ value }) => {
			const agent = value.flatMap((change) => change.agents)[0]?.agent;
			if (agent != null && !this.$agents.get().length) {
				this.$agents.set([agent]);
			}
		});
		const noteImport = (tree: readonly { title: string }[]): void => {
			if (!this.$hasImported.get() && tree.some((node) => isImportReport(node.title))) {
				this.$hasImported.set(true);
				this.save();
			}
		};
		noteImport(this.workspace.$pageTree.get());
		const unlistenTree = this.workspace.$pageTree.listen(({ value }) => noteImport(value));
		return () => {
			window.removeEventListener('focus', read);
			unlisten();
			unlistenTree();
		};
	}

	/** Whether the card shows: there is a step left and it wasn't put away */
	isShown(state: TSetupState, isDismissed: boolean): boolean {
		return !isDismissed && state.open.length > 0;
	}

	dismiss(): void {
		this.$isDismissed.set(true);
		this.save();
	}

	restore(): void {
		this.$isDismissed.set(false);
		this.save();
	}

	/** Connect an agent added Kioku to Claude Code */
	noteConnected(): void {
		this.$hasConnected.set(true);
		this.save();
	}

	async readAgents(): Promise<void> {
		try {
			const agents = await commands.agentsSeen(this.workspace.root);
			if (JSON.stringify(agents) !== JSON.stringify(this.$agents.get())) {
				this.$agents.set(agents);
			}
		} catch {
			// Unread records leave the step open, which a later read can tick
		}
	}

	private save(): void {
		const record: TSetupRecord = {
			isDismissed: this.$isDismissed.get(),
			hasConnected: this.$hasConnected.get(),
			hasImported: this.$hasImported.get()
		};
		try {
			localStorage.setItem(this.key, JSON.stringify(record));
		} catch {
			// Storage can be full or blocked; the card's state then lasts until the window closes
		}
	}
}

function computeState(
	workspace: WorkspaceCx,
	$agents: SetupCx['$agents'],
	$hasConnected: SetupCx['$hasConnected'],
	$hasImported: SetupCx['$hasImported']
) {
	return createComputed(
		[
			workspace.$pageTree,
			workspace.versions.$sync,
			workspace.$favorites,
			$agents,
			$hasConnected,
			$hasImported
		],
		([tree, sync, favorites, agents, hasConnected, hasImported]): TSetupState =>
			setupState({
				topTitles: tree.map((node) => node.title),
				hasImported,
				hasRemote: sync.remote != null,
				agents: hasConnected ? [...agents, 'Claude Code'] : agents,
				favorites
			})
	);
}

interface TSetupRecord {
	isDismissed?: boolean;
	hasConnected?: boolean;
	hasImported?: boolean;
}

function readRecord(key: string): TSetupRecord {
	try {
		const record: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
		return typeof record === 'object' && record != null ? (record as TSetupRecord) : {};
	} catch {
		return {};
	}
}
