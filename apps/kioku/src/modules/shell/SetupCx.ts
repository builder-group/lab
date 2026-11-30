import { createComputed, createState } from 'feature-state';
import { commands } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import { setupState, type TSetupState } from './setup-steps';

/**
 * "Finish setting up": which steps the workspace has done, read from its pages, backup, agents and favourites, and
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
	readonly $state: ReturnType<typeof computeState>;

	private readonly workspace: WorkspaceCx;
	private readonly key: string;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
		this.key = `kioku:setup:${workspace.info.path}`;
		const stored = readRecord(this.key);
		this.$isDismissed = createState(stored.isDismissed === true);
		this.$hasConnected = createState(stored.hasConnected === true);
		this.$state = computeState(workspace, this.$agents, this.$hasConnected);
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
		return () => {
			window.removeEventListener('focus', read);
			unlisten();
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
			hasConnected: this.$hasConnected.get()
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
	$hasConnected: SetupCx['$hasConnected']
) {
	return createComputed(
		[workspace.$pageTree, workspace.versions.$sync, workspace.$favorites, $agents, $hasConnected],
		([tree, sync, favorites, agents, hasConnected]): TSetupState =>
			setupState({
				topTitles: tree.map((node) => node.title),
				hasRemote: sync.remote != null,
				agents: hasConnected ? [...agents, 'Claude Code'] : agents,
				favorites
			})
	);
}

interface TSetupRecord {
	isDismissed?: boolean;
	hasConnected?: boolean;
}

function readRecord(key: string): TSetupRecord {
	try {
		const record: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
		return typeof record === 'object' && record != null ? (record as TSetupRecord) : {};
	} catch {
		return {};
	}
}
