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
 * text mode. Shortcuts and a list's arrows leave those keys to it, and its own undo takes ⌘Z.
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

/**
 * Whether `event` belongs to an input method's composition, such as Enter confirming kana as kanji or Escape
 * cancelling it, so a menu or field leaves it to the input method instead of acting on it. WebKit sends the Enter
 * that ends a composition with `keyCode` 229 and often after `compositionend`, when `isComposing` is false already,
 * deprecated as `keyCode` is. ProseMirror's `view.composing` tells for the editor.
 */
export function isComposingKey(
	event: KeyboardEvent | { nativeEvent: KeyboardEvent },
	view?: { composing: boolean }
): boolean {
	const key = 'nativeEvent' in event ? event.nativeEvent : event;
	return key.isComposing || key.keyCode === 229 || view?.composing === true;
}
