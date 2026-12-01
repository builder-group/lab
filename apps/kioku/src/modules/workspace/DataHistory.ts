import { tellError } from '@/components';

/**
 * Undo and redo of the window's changes to data, as Notion's ⌘Z and ⌘⇧Z: cells and page properties, property and
 * option renames, `database.yaml` and `kioku.yaml` edits such as a view's, and pages renamed, moved, duplicated or
 * moved to Trash. Each write through `WorkspaceCx` records how to take it back and do it again, written through the
 * same ops, so an undo merges with what changed since like any write and is refused where it would overwrite another
 * change. The page editor keeps its own history for its text. See `docs/decisions/data-undo.md`.
 *
 * ⌘Z only takes back what the person sees: each step names its places, the pages and databases it changed and the
 * page it was made on, and `undo` and `redo` take the latest step with a place on screen (`isShown`). The others wait
 * until one of their places is shown again, so ⌘Z on one page never quietly changes another. Where an undo or redo
 * leaves the person (`screen`) becomes a place of its step too, so ⌘⇧Z after an undo that closed the page does it
 * again there.
 */
export class DataHistory {
	constructor(
		private readonly isShown: (place: string) => boolean = () => true,
		private readonly screen: () => string | null = () => null
	) {}

	// Where each step was undone or redone, beside its own places
	private readonly replayedAt = new WeakMap<TDataStep, string[]>();

	private readonly done: TDataStep[] = [];
	private readonly undone: TDataStep[] = [];
	// While a step is undone or redone, its own writes record nothing
	private replaying = 0;
	private queue: Promise<unknown> = Promise.resolve();
	// Steps recorded until then join the one started after `joinNext`
	private join: { until: number; isStarted: boolean } | null = null;

	/** Records a change just written, dropping what was undone before it */
	record(step: TDataStep): void {
		if (this.replaying > 0) {
			return;
		}
		const now = Date.now();
		const join = this.join != null && now <= this.join.until ? this.join : null;
		const last = this.done.at(-1);
		if (join?.isStarted === true && last != null) {
			this.done[this.done.length - 1] = joined(last, step);
		} else {
			this.done.push(step);
			if (this.done.length > LIMIT) {
				this.done.shift();
			}
		}
		if (join != null) {
			join.isStarted = true;
		}
		this.undone.length = 0;
	}

	/**
	 * Makes the changes recorded in the next `ms` one step, for an action whose writes land apart, such as a card's
	 * new value and its column's order, which a view saves a moment later
	 */
	joinNext(ms = 1500): void {
		this.join = { until: Date.now() + ms, isStarted: false };
	}

	/** Makes the changes `run` records one step, such as moving several rows to Trash */
	async joined<T>(run: () => Promise<T>): Promise<T> {
		this.joinNext(Number.POSITIVE_INFINITY);
		try {
			return await run();
		} finally {
			this.join = null;
		}
	}

	/** The step recorded last, such as the one `joined` just made, for a toast's Undo of it (`undoStep`) */
	get latest(): TDataStep | null {
		return this.done.at(-1) ?? null;
	}

	/**
	 * Takes back `step` from wherever it is in the history, as a toast's Undo does, so a later ⌘Z doesn't take it
	 * back again, and ⌘⇧Z does it again. A step already undone stays as it is.
	 */
	undoStep(step: TDataStep): Promise<void> {
		const at = this.done.lastIndexOf(step);
		if (at < 0) {
			return Promise.resolve();
		}
		this.done.splice(at, 1);
		return this.replayStep(step, this.undone, 'undo', "Couldn't undo");
	}

	/** Whether ⌘Z has a step on screen to take back */
	get canUndo(): boolean {
		return this.lastShown(this.done) >= 0;
	}

	get canRedo(): boolean {
		return this.lastShown(this.undone) >= 0;
	}

	/**
	 * Takes back the last change on screen; one that can't be, such as after an agent changed the same value, is told
	 * and dropped
	 */
	undo(): Promise<void> {
		return this.replay(this.done, this.undone, 'undo', "Couldn't undo");
	}

	redo(): Promise<void> {
		return this.replay(this.undone, this.done, 'redo', "Couldn't redo");
	}

	// The latest step with a place on screen, `-1` for none
	private lastShown(steps: readonly TDataStep[]): number {
		return steps.findLastIndex((step) =>
			[...step.places, ...(this.replayedAt.get(step) ?? [])].some((place) => this.isShown(place))
		);
	}

	private replay(
		from: TDataStep[],
		to: TDataStep[],
		run: 'undo' | 'redo',
		failure: string
	): Promise<void> {
		const at = this.lastShown(from);
		const step = from[at];
		if (step == null) {
			return Promise.resolve();
		}
		from.splice(at, 1);
		return this.replayStep(step, to, run, failure);
	}

	private replayStep(
		step: TDataStep,
		to: TDataStep[],
		run: 'undo' | 'redo',
		failure: string
	): Promise<void> {
		this.join = null;
		// At once, so a ⌘⇧Z pressed while the undo is on its way finds it
		to.push(step);
		const next = this.queue.then(async () => {
			this.replaying += 1;
			try {
				await step[run]();
				const screen = this.screen();
				if (screen != null) {
					this.replayedAt.set(step, [...(this.replayedAt.get(step) ?? []), screen]);
				}
			} catch (error) {
				const at = to.indexOf(step);
				if (at >= 0) {
					to.splice(at, 1);
				}
				tellError(failure, error);
			} finally {
				this.replaying -= 1;
			}
		});
		this.queue = next;
		return next;
	}
}

/** One change, by how to take it back and how to do it again, and where it shows */
export interface TDataStep {
	undo: () => Promise<unknown>;
	redo: () => Promise<unknown>;
	/**
	 * Where the change shows: the pages and database folders it changed, and the place the person made it on, as
	 * `WorkspaceCx` names what a tab shows. Read when ⌘Z is pressed, so a place added once the change landed counts.
	 */
	readonly places: readonly string[];
}

// Notion keeps a long history; this many steps cover a session's edits
const LIMIT = 100;

function joined(first: TDataStep, second: TDataStep): TDataStep {
	return {
		get places() {
			return [...first.places, ...second.places];
		},
		undo: async () => {
			await second.undo();
			await first.undo();
		},
		redo: async () => {
			await first.redo();
			await second.redo();
		}
	};
}
