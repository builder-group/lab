import React from 'react';
import { ArrowDownIcon, Button, ContentRow, PlusIcon } from '@/components';
import { useIsReadOnly } from '../../workspace';

/**
 * Notion's "+ New page" at a view's end, or a group's, which adds a row there with the caret in its name. `label` is
 * what it says to a screen reader, such as the group it adds to.
 */
export const NewRow: React.FC<{ onAdd: () => void; label?: string }> = (props) => {
	const { onAdd, label } = props;
	if (useIsReadOnly()) {
		return null;
	}
	return (
		<FootRow icon={<PlusIcon />} aria-label={label} onClick={onAdd}>
			New page
		</FootRow>
	);
};

/** "Load more" under a view that shows only its first rows */
export const LoadMoreRow: React.FC<{ onLoad: () => void }> = (props) => (
	<FootRow icon={<ArrowDownIcon />} onClick={props.onLoad}>
		Load more
	</FootRow>
);

/**
 * A line of a table or a list that is a button rather than a page. It is drawn as a row with nothing in it yet: as
 * wide and as tall, its icon in the page icons' box and its words where the names start, in the quietest gray. A
 * table's rows are taller, see `TABLE_FOOT_ROW`.
 */
const FootRow: React.FC<TFootRowProps> = (props) => {
	const { icon, children, ...button } = props;
	return (
		<ContentRow
			render={<Button variant="bare" size="auto" {...button} />}
			className="text-faint text-value h-(--foot-row,var(--row-h)) w-full justify-start gap-1.5 rounded-none"
		>
			<span className="[&>svg]:size-icon-sm size-icon-row flex shrink-0 items-center justify-center">
				{icon}
			</span>
			{children}
		</ContentRow>
	);
};

interface TFootRowProps {
	'icon': React.ReactNode;
	'aria-label'?: string;
	'onClick': () => void;
	'children': React.ReactNode;
}
