/**
 * The steps of "Finish setting up", the card above the sidebar's bottom bar, in Capy's way with Notion's words. Each
 * is done by what the workspace holds, never ticked by hand.
 */
export type TSetupStep = 'import' | 'backup' | 'agent' | 'favorites';

export interface TSetupFacts {
	/** The titles of the pages and databases at the workspace's top */
	topTitles: readonly string[];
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
	favorites: 'Star your favourites'
};

/**
 * Which steps are done. The import is done once the workspace has pages of its own beside the example's, from an
 * import or from a folder that wasn't empty: a workspace that has them has nothing to bring over.
 */
export function setupState(facts: TSetupFacts): TSetupState {
	const isDone: Record<TSetupStep, boolean> = {
		import: facts.topTitles.some((title) => !EXAMPLE_TITLES.has(title)),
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

// The example workspace's pages and databases at its top, see `set_up.rs`
const EXAMPLE_TITLES = new Set([
	'Welcome to Kioku',
	'Journal',
	'Reviews',
	'Templates',
	'Reading list'
]);
