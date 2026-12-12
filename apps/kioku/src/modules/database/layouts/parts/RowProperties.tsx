import React from 'react';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import type { TProperty } from '../../database';
import { hasValue } from '../../properties/format';
import { isEditable, PropertyField } from '../../properties/PropertyField';
import { useIsViewReadOnly } from '../../read-only';

/**
 * A row's shown properties as Notion's cards and lists show them: side by side on a list's line, or stacked on a
 * board's or gallery's card. Empty values leave no gap, while a checkbox always shows, ticked or not. A click on a
 * value edits it in place as its table cell does, a checkbox ticking at once; a click elsewhere is the card's.
 */
export const RowProperties: React.FC<{
	folder: string;
	row: Row;
	columns: TProperty[];
	isStacked?: boolean;
	/** Changes a value from the card, through the view's own write, see `TLayoutProps.onSetValue` */
	onSetValue?: (row: Row, name: string, value: unknown) => void;
	className?: string;
}> = (props) => {
	const { folder, row, columns, isStacked = false, onSetValue, className } = props;
	const shown = columns.filter((p) => hasValue(p, row.properties[p.name]));
	if (!shown.length) {
		return null;
	}
	return (
		<span
			className={cn(
				'flex min-w-0 gap-x-3',
				// On a card each value keeps to the card's width, a long text ending in an ellipsis, and is the card's 12px
				// over 18 in the text's color under the title, Notion's 28px rows apart
				isStacked
					? 'flex-col items-start gap-y-2.5 self-stretch pb-1 [--value-line:var(--content-card-line)] [--value-text:var(--content-card)]'
					: 'items-center overflow-hidden',
				className
			)}
		>
			{shown.map((property) => (
				<CardValue
					key={property.name}
					folder={folder}
					row={row}
					property={property}
					isStacked={isStacked}
					onSetValue={onSetValue}
				/>
			))}
		</span>
	);
};

/**
 * One value on a card or list line. Its clicks and Enter stay its own, so editing never opens the card; a value that
 * can't change leaves them to the card. What happens in the picker it opens stays its own too, presses included,
 * since React passes it up through the card, while a press on the value itself can still start dragging the card.
 */
const CardValue: React.FC<{
	folder: string;
	row: Row;
	property: TProperty;
	isStacked: boolean;
	onSetValue?: (row: Row, name: string, value: unknown) => void;
}> = (props) => {
	const { folder, row, property, isStacked, onSetValue } = props;
	const [isEditing, setIsEditing] = React.useState(false);
	const isReadOnly = useIsViewReadOnly();
	// A checkbox says nothing without its name, after its box as on Notion's cards; a list's line shows the box
	const hasName = property.type === 'checkbox' && isStacked;
	const canEdit = onSetValue != null && !isReadOnly && isEditable(property);
	const isFromPicker = (event: React.SyntheticEvent): boolean =>
		!event.currentTarget.contains(event.target as Node);
	const isOwn = (event: React.SyntheticEvent): boolean => canEdit || isFromPicker(event);
	return (
		<span
			// A card's related pages can wrap, with the name staying on their first line
			className={cn('flex max-w-full min-w-0 gap-1.5', isStacked ? 'items-start' : 'items-center')}
			onClick={(e) => isOwn(e) && e.stopPropagation()}
			onPointerDown={(e) => isFromPicker(e) && e.stopPropagation()}
			// Enter is the card's key that opens it; other keys, such as ⌘Z, go on to the app
			onKeyDown={(e) => e.key === 'Enter' && isOwn(e) && e.stopPropagation()}
		>
			<PropertyField
				property={property}
				value={row.properties[property.name]}
				row={{ folder, path: row.path }}
				variant="card"
				// Cards have room for a second line of chips
				isWrapped={isStacked}
				isEditing={isEditing}
				onEditingChange={setIsEditing}
				onChange={(value) => onSetValue?.(row, property.name, value)}
				readOnly={!canEdit}
				className={cn(!isStacked && 'shrink', hasName && 'shrink-0')}
			/>
			{hasName ? (
				<span className="text-base-content min-w-0 truncate text-(length:--content-card) leading-(--content-card-line)">
					{property.name}
				</span>
			) : null}
		</span>
	);
};
