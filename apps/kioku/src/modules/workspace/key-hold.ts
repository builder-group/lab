/**
 * Holds the text typed while a page moves to another file, such as a rename as the title is left for the text: the
 * page's view opens again on the new path, and keys typed meanwhile would go into the view closing. The page's editor
 * on the new path takes what was held with `release`. Held keys are dropped after `timeoutMs`.
 */
export class KeyHold {
	private typed = '';
	private isHolding = true;
	private readonly timer: number;

	constructor(timeoutMs = 3000) {
		window.addEventListener('keydown', this.onKey, true);
		this.timer = window.setTimeout(() => this.release(), timeoutMs);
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
		} else if (event.key !== 'Enter') {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
	};
}
