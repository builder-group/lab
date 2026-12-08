import React from 'react';
import { FILTER_FRAME } from '../input/Input';
import { cn } from '../lib';

/**
 * The search field at the top of a searchable menu or picker, Notion's bordered field, one for every list with a
 * search: the block menu's and a page's "Search actions…", a picker's and Move to's. It filters, so it draws no focus
 * ring, as Notion's and Spotlight's don't: the caret says where typing goes. `leading` goes before the text inside the
 * field, such as the chosen options' chips of a picker, which wrap onto more lines as they grow. Its props are the
 * text field's.
 */
export const MenuSearch: React.FC<TMenuSearchProps> = (props) => {
	const { leading, className, ...rest } = props;
	return (
		<div data-slot="menu-search" className={cn(MENU_SEARCH_FIELD, className)}>
			{leading}
			<input className={MENU_SEARCH_INPUT} {...rest} />
		</div>
	);
};

/** The field's frame and its text, for a Base UI part that brings its own input, such as a combobox's */
export const MENU_SEARCH_FIELD = cn(
	FILTER_FRAME,
	'flex min-h-(--h-field) shrink-0 cursor-text flex-wrap items-center gap-1 rounded px-1.5 py-0.5'
);
export const MENU_SEARCH_INPUT =
	'text-base-content placeholder:text-faint h-(--h-control-small) min-w-16 flex-1 bg-transparent px-0.5 text-sm outline-none';

export type TMenuSearchProps = Omit<React.ComponentProps<'input'>, 'className'> & {
	/** Before the text, inside the field, such as a picker's chips */
	leading?: React.ReactNode;
	/** The field's own classes, such as its margin */
	className?: string;
};
