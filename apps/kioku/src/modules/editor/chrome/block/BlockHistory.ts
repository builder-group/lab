import { closeHistory, redo, undo, undoDepth } from 'prosemirror-history';
import { PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { tellError, toasts, toastWithUndo, tryOrTell } from '@/components';
import type { TBlockRange } from '../../ops/blocks';
import { isKeys } from '../../spec/actions';
import type { TChangeElsewhere, TPageChange } from '../../spec/host';
import type { TBlockChromeEnv } from '../chrome-host';
import type { TAttached } from './attached';
import { isMac } from './BlockKeys';
import { blockSelection, setBlockSelection } from './BlockSelection';

/**
 * What the block chrome adds to each step of the editor's history: the blocks selected before and after it, so ⌘Z
 * and ⌘⇧Z select them again as Notion does and the next key acts on all of them, and for a step tied to a change
 * outside the page, such as Move to's, that change, which the step's undo takes back and its redo does again.
 *
 * A change Rust writes in the page, such as a synced block's unsync or Move to, is a tied step too (`takeFrom`): the
 * page's new text goes into the document as the step, so ⌘Z in the editor right after it takes back the page's text
 * and the other pages' as one step, wherever it was asked from. ⌘Z and ⌘⇧Z pressed while such a change is on its way
 * wait for its step (`holdKey`), so they take back the change rather than the step before it.
 */
export class BlockHistory {
	// Each step of the editor's history, by its depth
	private readonly steps: TStep[] = [];
	// The tied steps whose toast shows, closed once the step is no longer the editor's latest
	private readonly toasted = new Set<TTie>();
	// The ties' undos and redos, one after another, so a quick ⌘Z and ⌘⇧Z land in order
	private tieQueue: Promise<unknown> = Promise.resolve();
	// The changes Rust is writing in the page that aren't steps yet, and the keys of the history pressed meanwhile
	private pending = 0;
	private readonly held: ('undo' | 'redo')[] = [];

	constructor(
		private readonly attached: TAttached,
		private readonly env: Pick<TBlockChromeEnv, 'receiveStep' | 'tieTo' | 'reload'>
	) {}

	/**
	 * Dispatches `tr` as a step of the editor's history of its own, tied to `tie.change`, what the action changed
	 * outside the page, so the step's undo, by ⌘Z or the toast, takes both back, and its redo does both again, as one
	 * step, as Notion's Turn into Page is. The toast's Undo is that step's ⌘Z, so it shows only while the step is the
	 * editor's latest. The caret stays in the editor, so ⌘Z reaches it.
	 */
	dispatchTied(view: EditorView, tr: Transaction, tie: TTie): void {
		view.dispatch(tied(tr, tie));
		this.tell(view, tie);
	}

	/**
	 * Asks for a change Rust writes in the page, and maybe in others, with `change`, and takes it as one step of the
	 * editor's history, as `dispatchTied` does with a transaction: the page's text after it goes into the document as
	 * the step, tied to what changed in the other pages, and the blocks selected let go. The step's undo and redo tie
	 * the document to the page's text before and after it, so the page gets those texts back as Rust wrote them,
	 * anchors included. `tie` names the step from the change. Until the step is taken, ⌘Z and ⌘⇧Z wait (`holdKey`).
	 * Resolves to the change; a failure of `change` is the caller's, and one of taking it is told here.
	 */
	async takeFrom<T extends TPageChange>(
		change: () => Promise<T>,
		tie: (change: T) => Omit<TTie, 'change' | 'toast' | 'texts'>
	): Promise<T> {
		this.pending += 1;
		try {
			const made = await change();
			await this.take(made, tie(made));
			return made;
		} finally {
			this.pending -= 1;
			this.runHeld();
		}
	}

	/**
	 * ⌘Z, ⌘⇧Z or ⌘Y pressed while a change Rust writes in the page isn't a step yet: held, to run once it is, so the
	 * key takes back that change. `false` for any other key, or with no change on its way.
	 */
	holdKey(event: KeyboardEvent): boolean {
		if (this.pending === 0) {
			return false;
		}
		const mac = isMac();
		const run = isKeys(event, 'Mod-z', mac)
			? 'undo'
			: isKeys(event, 'Shift-Mod-z', mac) || isKeys(event, 'Mod-y', mac)
				? 'redo'
				: null;
		if (run == null) {
			return false;
		}
		this.held.push(run);
		return true;
	}

	// The page's new text as the step; one the editor didn't take, such as on a page changed meanwhile, is read again
	// so the page shows it, and told without Undo, since there is no step to take back
	private async take(
		change: TPageChange,
		tie: Omit<TTie, 'change' | 'toast' | 'texts'>
	): Promise<void> {
		const full: TTie = { ...tie, change: change.elsewhere };
		try {
			const isTaken = await this.env.receiveStep(change.text, (tr, before) => {
				full.texts = { before, after: change.text };
				return setBlockSelection(tied(tr, full), null);
			});
			const view = this.attached.view;
			if (isTaken && view != null) {
				this.tell(view, full);
				return;
			}
			await this.env.reload();
			if (tie.title != null) {
				toasts.add({ title: tie.title, type: 'success' });
			}
		} catch (error) {
			tellError(`Couldn't show ${tie.what} in the page`, error);
			await this.env.reload().catch(() => undefined);
		}
	}

	// The keys held while changes were on their way, once none is
	private runHeld(): void {
		const view = this.attached.view;
		if (this.pending > 0) {
			return;
		}
		for (const run of this.held.splice(0)) {
			if (view != null) {
				(run === 'undo' ? undo : redo)(view.state, view.dispatch);
			}
		}
	}

	// The caret back in the editor, so ⌘Z reaches the step, and its toast with Undo when it has a title
	private tell(view: EditorView, tie: TTie): void {
		view.focus();
		if (tie.title == null) {
			return;
		}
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
			const texts = step?.tie?.texts;
			if (texts != null) {
				this.env.tieTo(isUndo ? texts.before : texts.after);
			}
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
	/** The toast's title, such as "Moved to Garden plan"; left out, the step shows no toast */
	title?: string;
	/** The action, as "Couldn't undo …" names it */
	what: string;
	/** The toast's id, while it shows */
	toast?: string;
	/** The page's text before and after a step `take` made, which its undo and redo tie the document to again */
	texts?: { before: string; after: string };
}

/** The meta of a transaction whose step of the history is tied to a change outside the page, see `dispatchTied` */
const TIED = new PluginKey('tied');

/** `tr` as a step of the editor's history of its own, tied to `tie` */
function tied(tr: Transaction, tie: TTie): Transaction {
	closeHistory(tr);
	return tr.setMeta(TIED, tie);
}

/** A step of the editor's history, see `BlockHistory.steps` */
interface TStep {
	before: TBlockRange[] | null;
	after: TBlockRange[] | null;
	tie: TTie | null;
}
