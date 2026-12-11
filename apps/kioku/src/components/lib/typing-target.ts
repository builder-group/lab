// Inputs that take a value from a click rather than from typing
const NOT_TEXT = new Set([
	'checkbox',
	'radio',
	'button',
	'submit',
	'reset',
	'range',
	'color',
	'file'
]);

/**
 * Whether keys pressed on `target` go into text: a text field, a select or editable content, such as the editor or
 * Markdown mode. Shortcuts and a list's arrows leave those keys to it, and its own undo takes ⌘Z.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) {
		return false;
	}
	return (
		(target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)) ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable
	);
}
