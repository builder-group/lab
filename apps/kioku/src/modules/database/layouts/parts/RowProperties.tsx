import React from 'react';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import { useWorkspace } from '../../../workspace';
import type { TProperty, TPropertyType } from '../../database';
import { readList } from '../../properties/format';
import { PropertyValue } from '../../properties/PropertyValue';

/**
 * A row's non-empty shown properties side by side, as a list's line shows them, or stacked, as a board's or
 * gallery's card does; empty ones leave no gap
 */
export const RowProperties: React.FC<{
	row: Row;
	columns: TProperty[];
	isStacked?: boolean;
	className?: string;
}> = (props) => {
	const { row, columns, isStacked = false, className } = props;
	const workspace = useWorkspace();
	const shown = columns.filter((p) => {
		const value = row.properties[p.name];
		return p.type === 'checkbox' ? value === true : readList(value).length > 0;
	});
	if (!shown.length) {
		return null;
	}
	return (
		<span
			className={cn(
				'flex min-w-0 gap-x-3 gap-y-1.5',
				// On a card each value keeps to the card's width, a long text ending in an ellipsis, and is the card's 12px
				// over 18 in the text's color under the title, as Notion's are
				isStacked
					? 'flex-col items-start self-stretch [--value-line:var(--content-card-line)] [--value-text:var(--content-card)]'
					: 'items-center overflow-hidden',
				className
			)}
		>
			{shown.map((property) => (
				<span
					key={property.name}
					// A card's related pages can wrap, with the name staying on their first line
					className={cn(
						'flex max-w-full min-w-0 gap-1.5',
						isStacked ? 'items-start' : 'items-center'
					)}
				>
					{LABELED.has(property.type) ? (
						<span className="text-subtle shrink-0 text-xs leading-5">{property.name}</span>
					) : null}
					<PropertyValue
						property={property}
						value={row.properties[property.name]}
						// Cards have room for a second line of related pages
						isWrapped={isStacked}
						onOpenRow={(path) => workspace.tabs.open(path)}
						className={cn('min-w-0', !isStacked && 'text-muted shrink')}
					/>
				</span>
			))}
		</span>
	);
};

// A checkbox says nothing without its name; other values show bare, as Notion's lists and cards show them
const LABELED = new Set<TPropertyType>(['checkbox']);
