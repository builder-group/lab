/**
 * Holds the text typed while the caret has nowhere to go yet: while a new page is made, whose title shows only after
 * its file is written, and while its editor is made after the title. Keys typed meanwhile would go into the page left.
 * The page that shows takes what was held with `release`, Enter as `\n`, and its editor plays it through its keys as
 * typed, so Markdown shortcuts and the `/` menu work (`KernelEditorCx.focus`). Held keys are dropped after `timeoutMs`.
 */
export class KeyHold {
	private typed = '';
	private isHolding = true;
	private readonly timer: number;

	constructor(timeoutMs = 3000) {
		window.addEventListener('keydown', this.onKey, true);
		this.timer = window.setTimeout(() => this.release(), timeoutMs);
	}

	/** Whether keys are still held: neither released nor timed out */
	get isActive(): boolean {
		return this.isHolding;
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
		if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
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
