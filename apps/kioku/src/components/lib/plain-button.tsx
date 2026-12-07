import type React from 'react';

/**
 * The `render` of a part on Base UI's button: a native `<button>` without the `tabIndex={0}` Base UI gives it. A
 * button is in the tab order without one, and WebKit focuses a button on a click only when it has one, so a click
 * leaves focus where it was, as a Mac's buttons do: the editor keeps its caret and selection, and a panel that closes
 * on Escape keeps focus for it. Any other tab index, such as a roving `-1`, stays.
 */
export function renderPlainButton(props: React.ComponentProps<'button'>): React.ReactElement {
	const { tabIndex, ...rest } = props;
	return <button {...rest} tabIndex={tabIndex === 0 ? undefined : tabIndex} />;
}
