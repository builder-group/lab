import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn } from '../lib';

/**
 * A row of a page's or a pane's content that is one target, Notion's: a list layout's page, a group's heading, a
 * board's hidden group, a template to start from, + New under a view and a folder's page. It sits at its place's row,
 * `--row-h`, the page's and a pane's 32, flush with the content's column rather than inset as a menu's `Row`, and takes
 * the hover fill at a control's corner under the pointer, with the inset ring on keyboard focus. A table's row is
 * square, as its rows are, by `rounded-none`. Renders a div unless `render` says otherwise, such as a `Button` or a
 * `label` around a field.
 */
export const ContentRow: React.FC<TContentRowProps> = (props) => {
	const { render, className, ...rest } = props;
	return useRender({
		defaultTagName: 'div',
		render,
		props: mergeProps<'div'>(
			{
				'data-slot': 'content-row',
				'className': cn(CONTENT_ROW, className)
			} as React.ComponentProps<'div'>,
			rest
		)
	});
};

export type TContentRowProps = useRender.ComponentProps<'div'>;

const CONTENT_ROW =
	'hover:bg-fill-hover focus-visible:outline-ring-inset flex h-(--row-h) min-w-0 shrink-0 items-center gap-2 rounded px-2 text-left transition-colors duration-100 outline-none';
