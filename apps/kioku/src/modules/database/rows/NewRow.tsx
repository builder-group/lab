import React from 'react';
import { Button, ContentRow, PlusIcon } from '@/components';
import { cn } from '@/lib';
import { useIsReadOnly } from '../../workspace';

/**
 * Notion's "+ New page" at a view's end, or a group's, a button that adds a row there with the caret in its name. As
 * a `row` it is as wide as the view, as a list's and an empty table's are; as a `button` it is a small button under a
 * table's rows.
 */
export const NewRow: React.FC<{
	onAdd: () => void;
	/** What it says to a screen reader, such as the group it adds to */
	label?: string;
	variant?: 'row' | 'button';
	className?: string;
}> = (props) => {
	const { onAdd, label = 'New page', variant = 'row', className } = props;
	if (useIsReadOnly()) {
		return null;
	}
	const content = (
		<>
			<PlusIcon className="size-icon-sm shrink-0" />
			New page
		</>
	);
	return variant === 'row' ? (
		// Square, as it runs the view's width under a table's or a list's rows
		<ContentRow
			render={<Button variant="bare" size="auto" aria-label={label} onClick={onAdd} />}
			className={cn('text-faint text-value w-full justify-start gap-1.5 rounded-none', className)}
		>
			{content}
		</ContentRow>
	) : (
		<Button
			variant="bare"
			size="auto"
			aria-label={label}
			onClick={onAdd}
			className={cn(
				// size: New under a table's rows, a large control, Notion's
				'control-large text-faint text-value hover:bg-fill-hover h-(--control-h) gap-1.5 rounded px-2',
				className
			)}
		>
			{content}
		</Button>
	);
};
