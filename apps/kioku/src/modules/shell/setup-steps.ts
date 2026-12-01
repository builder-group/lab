/**
 * The steps of "Finish setting up", the card above the sidebar's bottom bar, in Notion's words. Each
 * is done by what the workspace holds, never ticked by hand.
 */
export type TSetupStep = 'import' | 'backup' | 'agent' | 'favorites';

export interface TSetupFacts {
	/** The titles of the pages and databases at the workspace's top */
	topTitles: readonly string[];
	/** Whether this device saw an import's report in the workspace before, see `SetupCx` */
	hasImported: boolean;
	/** Whether versions are backed up to a remote */
	hasRemote: boolean;
	/** Agents that have used the workspace through `kioku mcp`, or connected from this device */
	agents: readonly string[];
	favorites: readonly string[];
}

export interface TSetupState {
	/** Every step in order, with whether it is done */
	steps: { step: TSetupStep; isDone: boolean }[];
	/** The open steps, the most the card lists */
	open: TSetupStep[];
	done: number;
}

export const SETUP_STEPS: readonly TSetupStep[] = ['import', 'backup', 'agent', 'favorites'];

export const SETUP_LABELS: Record<TSetupStep, string> = {
	import: 'Import from Notion',
	backup: 'Back up',
	agent: 'Connect an agent',
	favorites: 'Add a favorite'
};

/**
 * Which steps are done, each by what the person did. The import is done by an import only, which leaves its report
 * page, "Imported from Notion", at the workspace's top; a page made by hand doesn't count.
 */
export function setupState(facts: TSetupFacts): TSetupState {
	const isDone: Record<TSetupStep, boolean> = {
		import: facts.hasImported || facts.topTitles.some(isImportReport),
		backup: facts.hasRemote,
		agent: facts.agents.length > 0,
		favorites: facts.favorites.length > 0
	};
	const steps = SETUP_STEPS.map((step) => ({ step, isDone: isDone[step] }));
	return {
		steps,
		open: steps.filter((s) => !s.isDone).map((s) => s.step),
		done: steps.filter((s) => s.isDone).length
	};
}

/** An import's report page, `REPORT_TITLE` in `import/mod.rs`, with the number a second import's gets */
export function isImportReport(title: string): boolean {
	return /^Imported from Notion( \d+)?$/.test(title);
}
