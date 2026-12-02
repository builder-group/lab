import { closeHistory, undo, undoDepth } from 'prosemirror-history';
import { PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { toasts, toastWithUndo, tryOrTell } from '@/components';
import type { TBlockRange } from '../../ops/blocks';
import type { TChangeElsewhere } from '../chrome-host';
import type { TAttached } from './attached';
import { blockSelection, setBlockSelection } from './BlockSelection';

/**
 * What the block chrome adds to each step of the editor's history: the blocks selected before and after it, so ⌘Z
 * and ⌘⇧Z select them again as Notion does and the next key acts on all of them, and for a step tied to a change
 * outside the page, such as Move to's, that change, which the step's undo takes back and its redo does again.
 */
export class BlockHistory {
	// Each step of the editor's history, by its depth
	private readonly steps: TStep[] = [];
	// The tied steps whose toast shows, closed once the step is no longer the editor's latest
	private readonly toasted = new Set<TTie>();
	// The ties' undos and redos, one after another, so a quick ⌘Z and ⌘⇧Z land in order
	private tieQueue: Promise<unknown> = Promise.resolve();

	constructor(private readonly attached: TAttached) {}

	/**
	 * Dispatches `tr` as a step of the editor's history of its own, tied to `tie.change`, what the action changed
	 * outside the page, so the step's undo, by ⌘Z or the toast, takes both back, and its redo does both again, as one
	 * step, as Notion's Move to and Turn into Page are. The toast's Undo is that step's ⌘Z, so it shows only while the
	 * step is the editor's latest. The caret stays in the editor, so ⌘Z reaches it.
	 */
	dispatchTied(view: EditorView, tr: Transaction, tie: TTie): void {
		closeHistory(tr);
		view.dispatch(tr.setMeta(TIED, tie));
		view.focus();
		tie.toast = toastWithUndo({
			title: tie.title,
			type: 'success',
			undo: () => Promise.resolve(this.undoTied(tie)),
			failure: `Couldn't undo ${tie.what}`
		});
		this.toasted.add(tie);
	}

	/**
	 * Follows each step of the editor's history, as the plugin's `appendTransaction`: a new step remembers what was
	 * selected before and after it, and its undo or redo selects that again, and takes back or does again what the
	 * step changed outside the page
	 */
	follow(
		trs: readonly Transaction[],
		previous: EditorState,
		next: EditorState
	): Transaction | null {
		const depth = undoDepth(next);
		const before = undoDepth(previous);
		const isHistory = trs.some((tr) => tr.getMeta('history$') != null);
		if (isHistory) {
			// An undo takes the step at the new depth back; a redo does the one below it again
			const isUndo = depth < before;
			const step = this.steps[isUndo ? depth : depth - 1];
			if (step?.tie != null) {
				this.runTie(step.tie, isUndo ? 'undo' : 'redo');
			}
			this.closeToasts(depth);
			const runs = isUndo ? step?.before : step?.after;
			return runs != null ? setBlockSelection(next.tr, runs) : null;
		}
		if (!trs.some((tr) => tr.docChanged)) {
			return null;
		}
		const after = blockSelection(next);
		if (depth !== before) {
			// A new step. Past its depth the history drops its oldest steps, so the depth falls; they go here too.
			if (depth < before) {
				this.steps.splice(0, before + 1 - depth);
			}
			this.steps.length = depth - 1;
			const tie = trs.map((tr) => tr.getMeta(TIED) as TTie | undefined).find((t) => t != null);
			this.steps.push({ before: blockSelection(previous), after, tie: tie ?? null });
		} else if (depth > 0 && this.steps[depth - 1] != null) {
			// Joined to the last step, such as typing that goes on
			this.steps.length = depth;
			(this.steps[depth - 1] as TStep).after = after;
		}
		this.closeToasts(depth);
		return null;
	}

	/** Closes the tied steps' toasts once the editor goes, since their steps go with its history */
	detach(): void {
		this.closeToasts(0);
	}

	// A tied step's toast's Undo: the editor's undo, while the step is its latest
	private undoTied(tie: TTie): void {
		const view = this.attached.view;
		if (view != null && this.steps[undoDepth(view.state) - 1]?.tie === tie) {
			undo(view.state, view.dispatch);
			view.focus();
		}
	}

	// Takes back or does again what a tied step changed outside the page, once the step is applied
	private runTie(tie: TTie, run: 'undo' | 'redo'): void {
		this.tieQueue = this.tieQueue.then(() =>
			tryOrTell(`Couldn't ${run} ${tie.what}`, tie.change[run])
		);
	}

	// Closes the toasts of tied steps no longer the editor's latest at `depth`, whose Undo would take back another
	private closeToasts(depth: number): void {
		const latest = this.steps[depth - 1]?.tie;
		for (const tie of this.toasted) {
			if (tie !== latest) {
				this.toasted.delete(tie);
				if (tie.toast != null) {
					toasts.close(tie.toast);
				}
			}
		}
	}
}

/** What an action of the editor changed outside its page, which its step takes back and does again */
export interface TTie {
	change: TChangeElsewhere;
	/** The toast's title, such as "Moved to Garden plan" */
	title: string;
	/** The action, as "Couldn't undo …" names it */
	what: string;
	/** The toast's id, while it shows */
	toast?: string;
}

/** The meta of a transaction whose step of the history is tied to a change outside the page, see `dispatchTied` */
const TIED = new PluginKey('tied');

/** A step of the editor's history, see `BlockHistory.steps` */
interface TStep {
	before: TBlockRange[] | null;
	after: TBlockRange[] | null;
	tie: TTie | null;
}
