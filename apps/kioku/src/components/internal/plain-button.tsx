import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { Toolbar as ToolbarPrimitive } from '@base-ui/react/toolbar';
import React from 'react';

/**
 * The library's buttons on Base UI: its button, or inside a `Toolbar` its toolbar's button, so every button a toolbar
 * holds, a `Button`, an `IconButton` or a popup's trigger drawn as one, is one of its items with no prop, reached by
 * ← and → from the toolbar's one Tab stop. A disabled one stays focusable there, as a toolbar's items do. A click
 * leaves focus where it was, see `renderPlainButton`.
 */
export const PlainButton: React.FC<ButtonPrimitive.Props> = (props) => {
	const isToolbarItem = React.use(ToolbarItemsContext);
	return isToolbarItem ? (
		<ToolbarPrimitive.Button render={renderPlainButton} {...props} />
	) : (
		<ButtonPrimitive render={renderPlainButton} {...props} />
	);
};

/** Whether a button is one of a toolbar's items, which `Toolbar` sets for what it holds and every popup unsets */
export const ToolbarItemsContext = React.createContext(false);

/**
 * A popup's own place, as it has its own size: what it holds is never an item of the toolbar that opened it, though
 * React's context reaches through its portal
 */
export const PopupPlace: React.FC<{ children: React.ReactNode }> = (props) => (
	<ToolbarItemsContext value={false}>{props.children}</ToolbarItemsContext>
);

/**
 * The `render` of a part on Base UI's button: a native `<button>` that a click leaves focus around, as a plain one.
 * Base UI gives a button a tab index, `0`, or a toolbar's roving `0` and `-1`, which keeps it in reach of Tab and the
 * arrows in WebKit, but WebKit also focuses a button on a click when it has a tab index, and a Mac's buttons don't take
 * focus on a click. A press takes the tab index off until it has moved focus, so focus goes where a plain button's
 * click sends it: the editor keeps its caret and selection, a table its keys, and a field it leaves still commits on
 * blur.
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

// The press's focus moves after its `mousedown` handlers, so the tab index comes back after it
function releaseFocusForPress(button: HTMLButtonElement): void {
	const tabIndex = button.getAttribute('tabindex');
	if (tabIndex == null) {
		return;
	}
	button.removeAttribute('tabindex');
	window.setTimeout(() => {
		if (!button.hasAttribute('tabindex')) {
			button.setAttribute('tabindex', tabIndex);
		}
	});
}
