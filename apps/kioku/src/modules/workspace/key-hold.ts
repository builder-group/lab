import { isComposingKey } from '@/lib';

/**
 * Holds the text typed while the caret has nowhere to go yet: from asking for a new page until its title shows, which
 * is only after its file is written, and from an Enter in a title until the page's editor is there. Keys typed
 * meanwhile would go into the page left. The page that shows takes the title's line with `takeLine` and the rest with
 * `release`, Enter as `\n`, and its editor plays it through its keys as typed, so Markdown shortcuts and the `/` menu
 * work (`KernelEditorCx.focus`). Held keys are dropped after `timeoutMs`: a busy machine can take a few seconds to
 * write a page and read the tree again.
 */
export class KeyHold {
	private typed = '';
	private isHolding = true;
	private readonly timer: number;

	constructor(timeoutMs = 6000) {
		window.addEventListener('keydown', this.onKey, true);
		this.timer = window.setTimeout(() => this.release(), timeoutMs);
	}

	/** Whether keys are still held: neither released nor timed out */
	get isActive(): boolean {
		return this.isHolding;
	}

	/**
	 * The keys typed up to the first Enter, for a title, holding on to what follows for the text below it. `null`
	 * while no Enter was typed.
	 */
	takeLine(): string | null {
		const at = this.typed.indexOf('\n');
		if (at < 0) {
			return null;
		}
		const line = this.typed.slice(0, at);
		this.typed = this.typed.slice(at + 1);
		return line;
	}

	/** Stops holding keys and answers the text typed meanwhile */
	release(): string {
		if (this.isHolding) {
			this.isHolding = false;
			window.removeEventListener('keydown', this.onKey, true);
			window.clearTimeout(this.timer);
		}
		const typed = this.typed;
		this.typed = '';
		return typed;
	}

	private readonly onKey = (event: KeyboardEvent): void => {
		if (isComposingKey(event) || event.metaKey || event.ctrlKey || event.altKey) {
			return;
		}
		if (event.key.length === 1) {
			this.typed += event.key;
		} else if (event.key === 'Backspace') {
			this.typed = this.typed.slice(0, -1);
		} else if (event.key === 'Enter') {
			this.typed += '\n';
		} else {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
	};
}
