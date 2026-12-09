import type React from 'react';

/**
 * The `render` of a part on Base UI's button: a native `<button>` that a click leaves focus around, as a plain one.
 * Base UI gives a button `tabIndex={0}`, which keeps it in reach of Tab in WebKit, but WebKit also focuses a button on a
 * click when it has a tab index, and a Mac's buttons don't take focus on a click. A press takes the tab index off
 * until it has moved focus, so focus goes where a plain button's click sends it: the editor keeps its caret and
 * selection, a table its keys, and a field it leaves still commits on blur.
 */
export function renderPlainButton(props: React.ComponentProps<'button'>): React.ReactElement {
	const { onMouseDown, ...rest } = props;
	return (
		<button
			{...rest}
			onMouseDown={(event) => {
				onMouseDown?.(event);
				if (!event.defaultPrevented) {
					releaseFocusForPress(event.currentTarget);
				}
			}}
		/>
	);
}

/*
 * The press's focus moves after its `mousedown` handlers, so the tab index comes back after it; a roving `-1`, such
 * as a toolbar's other buttons, is left alone
 */
function releaseFocusForPress(button: HTMLButtonElement): void {
	const tabIndex = button.getAttribute('tabindex');
	if (tabIndex !== '0') {
		return;
	}
	button.removeAttribute('tabindex');
	window.setTimeout(() => {
		if (!button.hasAttribute('tabindex')) {
			button.setAttribute('tabindex', tabIndex);
		}
	});
}
