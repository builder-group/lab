import { tellError, toasts, toastWithUndo } from '@/components';

/**
 * Undo and redo of the window's changes to data, as Notion's ⌘Z and ⌘⇧Z: cells and page properties, property and
 * option renames, `database.yaml` and `kioku.yaml` edits such as a view's, and pages renamed, moved, duplicated or
 * moved to Trash. Each write through `WorkspaceCx` records how to take it back and do it again, written through the
 * same ops, so an undo merges with what changed since like any write and is refused where it would overwrite another
 * change. The page editor keeps its own history for its text. `docs/decisions/data-undo.md` says which history takes
 * what.
 *
 * ⌘Z only takes back what the person sees: each step names its places, the pages and databases it changed and the
 * page it was made on, and `undo` and `redo` take the latest step with a place on screen (`isShown`). The others wait
 * until one of their places is shown again, so ⌘Z on one page never quietly changes another. Where an undo or redo
 * leaves the person (`screen`) becomes a place of its step too, so ⌘⇧Z after an undo that closed the page does it
 * again there.
 *
 * A toast's Undo takes back the step its action recorded (`toast`), never a way of its own, so the toast and ⌘Z
 * never both take an action back.
 */
export class DataHistory {
	constructor(
		private readonly isShown: (place: string) => boolean = () => true,
		private readonly screen: () => string | null = () => null
	) {}

	// Where each step was undone or redone, beside its own places
	private readonly replayedAt = new WeakMap<TDataStep, string[]>();
	// The steps being undone or redone, by how many of their replays are queued or running
	private readonly replaying = new Map<TDataStep, number>();
	// The toast showing each step, which closes once the step is undone, so its Undo never stays with nothing to do
	private readonly toastIds = new WeakMap<TDataStep, string>();

	private readonly done: TDataStep[] = [];
	private readonly undone: TDataStep[] = [];
	// While a step is undone or redone, or an action records a step of its own (`recordAction`), its writes record
	// nothing
	private quiet = 0;
	private queue: Promise<unknown> = Promise.resolve();
	// Steps recorded until then join the one started after `joinNext`
	private join: { until: number; isStarted: boolean } | null = null;

	/** Records a change just written, dropping what was undone before it */
	record(step: TDataStep): void {
		if (this.quiet > 0) {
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

	/**
	 * Runs an action whose writes make one step, as `joined` does, and answers that step for its toast (`toast`),
	 * `null` when it recorded none
	 */
	async action(run: () => Promise<unknown>): Promise<TDataStep | null> {
		const before = this.done.at(-1);
		await this.joined(run);
		const step = this.done.at(-1);
		return step != null && step !== before ? step : null;
	}

	/**
	 * Runs an action taken back as a whole rather than write by write, such as Discard in Changes: its writes record
	 * nothing, and `run` answers its step once it is done, `null` when there is nothing to take back. Answers the step
	 * recorded, for its toast.
	 */
	async recordAction(run: () => Promise<TDataStep | null>): Promise<TDataStep | null> {
		let step: TDataStep | null;
		this.quiet += 1;
		try {
			step = await run();
		} finally {
			this.quiet -= 1;
		}
		if (step != null) {
			this.record(step);
		}
		return step;
	}

	/**
	 * Shows what was just done in a toast whose Undo, or `label`, such as Trash's Restore, takes `step` back
	 * (`undoStep`), so a later ⌘Z doesn't take it back again. Without a step, the toast has no Undo.
	 */
	toast(step: TDataStep | null, toast: TStepToast): void {
		const { title, description, type, label, failure } = toast;
		if (step == null) {
			toasts.add({ title, description, type });
			return;
		}
		this.toastIds.set(
			step,
			toastWithUndo({
				title,
				description,
				type,
				label,
				failure,
				undo: () => this.undoStep(step, failure)
			})
		);
	}

	/**
	 * Takes back `step` from wherever it is in the history, as a toast's Undo does, so a later ⌘Z doesn't take it
	 * back again, and ⌘⇧Z does it again. A step already undone stays as it is. A refusal is told as `failure`.
	 */
	undoStep(step: TDataStep, failure = "Couldn't undo"): Promise<void> {
		const at = this.done.lastIndexOf(step);
		if (at < 0) {
			return Promise.resolve();
		}
		this.done.splice(at, 1);
		return this.replayStep(step, this.undone, 'undo', failure);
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

	// The latest step with a place on screen, `-1` for none. A step with places on its way back or forth counts as
	// shown, since an undo that closes its page knows where it left the person only once it is done, and a ⌘⇧Z pressed
	// meanwhile is meant for it.
	private lastShown(steps: readonly TDataStep[]): number {
		return steps.findLastIndex(
			(step) =>
				(step.places.length > 0 && this.replaying.has(step)) ||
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
		this.replaying.set(step, (this.replaying.get(step) ?? 0) + 1);
		const toast = this.toastIds.get(step);
		if (run === 'undo' && toast != null) {
			this.toastIds.delete(step);
			toasts.close(toast);
		}
		const next = this.queue.then(async () => {
			this.quiet += 1;
			try {
				await step[run]();
				const screen = this.screen();
				// A step without places is its toast's alone, which ⌘⇧Z doesn't reach after the toast's Undo either
				if (screen != null && step.places.length > 0) {
					this.replayedAt.set(step, [...(this.replayedAt.get(step) ?? []), screen]);
				}
			} catch (error) {
				const at = to.indexOf(step);
				if (at >= 0) {
					to.splice(at, 1);
				}
				tellError(failure, error);
			} finally {
				this.quiet -= 1;
				const left = (this.replaying.get(step) ?? 1) - 1;
				if (left > 0) {
					this.replaying.set(step, left);
				} else {
					this.replaying.delete(step);
				}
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
	 * None for a step only its toast takes back, such as Discard's.
	 */
	readonly places: readonly string[];
}

/** What a step's toast says, see `DataHistory.toast` */
export interface TStepToast {
	title: string;
	/** What else the person should know, such as what an action left broken */
	description?: string;
	type?: 'success' | 'warning';
	/** The action's name, Undo unless it says otherwise, such as Trash's Restore */
	label?: string;
	/** Told when the step can't be taken back, such as "Couldn't undo the move" */
	failure: string;
}

// Notion keeps a long history; this many steps cover a session's edits
const LIMIT = 100;

function joined(first: TDataStep, second: TDataStep): TDataStep {
	return {
		get places() {
			return [...first.places, ...second.places];
		},
		// Whole or not at all: when a later part is refused, the one already taken back or done again is put back
		undo: () => inTurn(second.undo, first.undo, second.redo),
		redo: () => inTurn(first.redo, second.redo, first.undo)
	};
}

/** Runs `run` and then `then`, putting `run` back with `putBack` when `then` fails, and failing as `then` did */
async function inTurn(
	run: () => Promise<unknown>,
	then: () => Promise<unknown>,
	putBack: () => Promise<unknown>
): Promise<void> {
	await run();
	try {
		await then();
	} catch (error) {
		await putBack().catch(() => undefined);
		throw error;
	}
}
