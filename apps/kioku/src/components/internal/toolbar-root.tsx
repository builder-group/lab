import { Toolbar as ToolbarPrimitive } from '@base-ui/react/toolbar';
import React from 'react';

/**
 * A toolbar's keys without its look, Base UI's toolbar: one Tab stop, ← and → among the buttons it holds, round from
 * the last to the first, passing over separators, Tab leaving it from the one last focused. Every library button inside
 * is one of its items with no prop, see `PlainButton`. `Toolbar` draws it as the bar of tools; a part with a look of
 * its own, such as the emoji picker's bar of categories, draws it as that.
 */
export const ToolbarRoot: React.FC<ToolbarPrimitive.Root.Props> = (props) => {
	const { onKeyDown, onFocus, children, ...rest } = props;
	return (
		<ToolbarPrimitive.Root
			// The arrows move among its items only from its items: not from a popup it opened, whose keys and focus reach it
			// through React's portal, nor from text being edited in it
			onKeyDown={(event) => {
				onKeyDown?.(event);
				if (isFromElsewhere(event)) {
					event.preventBaseUIHandler();
				}
			}}
			onFocus={(event) => {
				onFocus?.(event);
				if (isFromElsewhere(event)) {
					event.preventBaseUIHandler();
				}
			}}
			{...rest}
		>
			<ToolbarItemsContext value>{children}</ToolbarItemsContext>
		</ToolbarPrimitive.Root>
	);
};

/** Whether a button is one of a toolbar's items, which `ToolbarRoot` sets for what it holds and every popup unsets */
export const ToolbarItemsContext = React.createContext(false);

/**
 * A popup's own place, as it has its own size: what it holds is never an item of the toolbar that opened it, though
 * React's context reaches through its portal
 */
export const PopupPlace: React.FC<{ children: React.ReactNode }> = (props) => (
	<ToolbarItemsContext value={false}>{props.children}</ToolbarItemsContext>
);

/** Whether an event reached a toolbar from outside its items: from a popup in a portal, or from text being edited */
function isFromElsewhere(event: React.SyntheticEvent<HTMLElement>): boolean {
	const { target } = event;
	return (
		!(target instanceof Node && event.currentTarget.contains(target)) ||
		(target instanceof HTMLElement && target.isContentEditable)
	);
}
