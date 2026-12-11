import React from 'react';
import {
	ChevronDownIcon,
	Menu,
	MenuContent,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger
} from '@/components';
import type { Total } from '@/environment';
import { cn } from '@/lib';
import {
	calculatedText,
	calculationNamed,
	calculationsFor,
	columnName,
	TITLE,
	withCalculation,
	type TCalculationFunction,
	type TProperty
} from '../../database';
import type { TViews } from '../../properties/PropertyMenu';
import { frozenCell } from './table-classes';

/**
 * Notion's calculation row under "New page": under each column its Calculate, such as "SUM 42", worked out over every
 * matching row, so it holds while only the rows in view are fetched. Like Notion's, it shows only once some column
 * calculates, picked from the column's menu, and then always, with a line along its top. Where the view can be
 * changed, a column without one shows "Calculate" while the pointer is over its cell, and it and a shown calculation
 * open the list to pick one or None. It is a table of its own that scrolls sideways with the rows, as the header
 * does, since "New page" sits between them.
 */
export const TableFoot: React.FC<{
	scrollRef: React.RefObject<HTMLDivElement | null>;
	onWheel: (e: React.WheelEvent) => void;
	onScroll: (e: React.UIEvent<HTMLElement>) => void;
	totals: readonly Total[];
	columns: TProperty[];
	/** How many columns stay in place, see `frozenCell` */
	frozen: number;
	colgroup: React.ReactNode;
	tableStyle: React.CSSProperties;
	/** The view to keep a picked calculation in, `null` where it can't be changed */
	views: TViews | null;
}> = (props) => {
	const { scrollRef, onWheel, onScroll, totals, columns, frozen, colgroup, tableStyle, views } =
		props;
	if (totals.length === 0) {
		return null;
	}
	const cell = (property: TProperty | null): React.ReactNode => {
		const name = property?.name ?? TITLE;
		const total = totals.find((t) => t.property === (property?.name ?? null));
		const calculation = calculationNamed(total?.function);
		// Notion's small capitals before the value at the table's size
		const shown =
			total != null && calculation != null ? (
				<>
					<span className="text-faint text-xs font-medium tracking-wider uppercase">
						{calculation.short}
					</span>
					<span className="text-muted tabular-nums">
						{calculatedText(total.function, total.value)}
					</span>
				</>
			) : null;
		const box =
			'flex h-(--content-table-foot) w-full items-center justify-end gap-1.5 px-2 whitespace-nowrap';
		if (views == null) {
			return <span className={box}>{shown}</span>;
		}
		return (
			<Menu>
				<MenuTrigger
					aria-label={shown == null ? `Calculate ${columnName(name)}` : undefined}
					className={cn(
						box,
						'hover:bg-fill-hover data-popup-open:bg-fill-pressed transition-colors duration-100',
						shown == null &&
							'text-subtle opacity-0 hover:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100'
					)}
				>
					{shown ?? (
						<>
							Calculate
							<ChevronDownIcon className="size-icon-xs" />
						</>
					)}
				</MenuTrigger>
				<MenuContent align="end">
					<MenuRadioGroup
						value={total?.function ?? 'none'}
						onValueChange={(fn: TCalculationFunction | 'none') =>
							views.updateView((v) => withCalculation(v, name, fn === 'none' ? null : fn))
						}
					>
						<MenuRadioItem value="none" closeOnClick>
							None
						</MenuRadioItem>
						{calculationsFor(property?.type ?? null).map((c) => (
							<MenuRadioItem key={c.id} value={c.id} closeOnClick>
								{c.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuContent>
			</Menu>
		);
	};
	return (
		<div ref={scrollRef} onWheel={onWheel} onScroll={onScroll} className="overflow-hidden">
			<table style={tableStyle} className="table-fixed border-separate border-spacing-0">
				{colgroup}
				<tfoot aria-label="Calculations">
					<tr className="[&>td]:border-base-content/9 [&>td]:border-t [&>td]:bg-(--table-fill) [&>td]:p-0 [&>td:not(.sticky)_button]:scroll-ml-(--frozen-width)">
						<td {...frozenCell(0, frozen)}>{cell(null)}</td>
						{columns.map((property, i) => (
							<td key={property.name} {...frozenCell(i + 1, frozen)}>
								{cell(property)}
							</td>
						))}
						<td />
					</tr>
				</tfoot>
			</table>
		</div>
	);
};
