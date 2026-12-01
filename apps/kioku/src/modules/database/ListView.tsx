import React from 'react';
import type { Row, RowGroup, RowPage } from '@/environment';
import { cn } from '@/lib';
import { PageIcon, pageTitle, ShownTitle, useWorkspace } from '../workspace';
import type { TProperty, TPropertyType } from './database';
import { readList } from './format';
import { GroupHeader } from './GroupHeader';
import { NewRow } from './NewRow';
import { PropertyValue } from './PropertyValue';
import { rowAt, type TRowItem } from './row-window';
import { groupLabel } from './rows';
import { useShownRows, useVirtualRows } from './use-virtual-rows';

/**
 * Rows as one line each, the title on the left and the shown properties on the right, like Notion's list. Only
 * the lines near the visible part render.
 */
export const ListView: React.FC<TListViewProps> = (props) => {
	const {
		page,
		items,
		columns,
		groupProperty,
		groupName,
		onShowRows,
		onToggleGroup,
		onOpenRow,
		onCreateIn
	} = props;
	const boxRef = React.useRef<HTMLDivElement>(null);
	const virtual = useVirtualRows(boxRef, items.length, (i) =>
		items[i]?.kind === 'group' ? GROUP_HEIGHT : ROW_HEIGHT
	);
	useShownRows(virtual.items, items, onShowRows);
	const { measureElement } = virtual.virtualizer;
	// The group already says it
	const shown = React.useMemo(
		() => columns.filter((p) => p !== groupProperty),
		[columns, groupProperty]
	);
	return (
		<div className="py-1">
			<div
				ref={boxRef}
				role="list"
				aria-label="Pages"
				className="flex flex-col"
				style={{ paddingTop: virtual.before, paddingBottom: virtual.after }}
			>
				{virtual.items.map((line) => {
					const item = items[line.index];
					if (item == null) {
						return null;
					}
					if (item.kind === 'group') {
						return (
							<div key={item.key} ref={measureElement} data-index={line.index} className="pt-2">
								<GroupHeader
									group={item.group}
									property={groupProperty}
									name={groupName}
									isCollapsed={item.isCollapsed}
									onToggle={() => onToggleGroup(item.key)}
								/>
							</div>
						);
					}
					if (item.kind === 'new') {
						return (
							<div key={item.key} ref={measureElement} data-index={line.index}>
								<NewRow
									label={`New page in ${groupLabel(item.group.value, groupName)}`}
									onCreate={(title) => onCreateIn(item.group, title)}
								/>
							</div>
						);
					}
					const row = rowAt(page, item.index);
					return row == null ? (
						<div
							key={`row:${item.index}`}
							ref={measureElement}
							data-index={line.index}
							className="h-8"
						/>
					) : (
						<ListRow
							key={row.path}
							line={line.index}
							measureRef={measureElement}
							row={row}
							columns={shown}
							onOpen={onOpenRow}
						/>
					);
				})}
			</div>
		</div>
	);
};

interface TListViewProps {
	/** The fetched rows, those around the part in view */
	page: RowPage;
	/** Every line the list shows, see `rowItems` */
	items: TRowItem[];
	/** Adds a row named `title` in `group`, from its "New page" */
	onCreateIn: (group: RowGroup, title: string) => Promise<void>;
	columns: TProperty[];
	groupProperty: TProperty | undefined;
	groupName: string;
	onShowRows: (start: number, end: number) => void;
	onToggleGroup: (key: string) => void;
	/** Opens a row as its view says, see `useOpenRow` */
	onOpenRow: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
}

// Heights before a line is measured
const ROW_HEIGHT = 32;
const GROUP_HEIGHT = 40;

const ListRow: React.FC<TListRowProps> = React.memo((props) => {
	const { line, measureRef, row, columns, onOpen } = props;
	return (
		<div
			ref={measureRef}
			data-index={line}
			data-row-path={row.path}
			// Not a button: url properties inside have their own open button
			role="link"
			tabIndex={0}
			aria-label={pageTitle(row.path)}
			onClick={(e) => onOpen(row.path, e)}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					onOpen(row.path);
				}
			}}
			className="hover:bg-base-content/7 flex h-8 shrink-0 items-center gap-2 rounded px-2 text-left transition-colors duration-100"
		>
			{/* The row's own icon, or the page glyph without one, as in Notion's lists */}
			<PageIcon path={row.path} className="shrink-0" />
			<span className="text-base-content label-fade flex-1 text-sm font-medium">
				<ShownTitle path={row.path} />
			</span>
			<RowProperties row={row} columns={columns} className="max-w-[60%] justify-end" />
		</div>
	);
});

interface TListRowProps {
	/** The row's place among the list's lines, which the virtualizer measures it by */
	line: number;
	measureRef: (element: HTMLDivElement | null) => void;
	row: Row;
	columns: TProperty[];
	onOpen: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
}

// A checkbox says nothing without its name; other values show bare, as Notion's lists and cards show them
const LABELED = new Set<TPropertyType>(['checkbox']);

/** A row's non-empty shown properties side by side; empty ones leave no gap */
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
				// On a card each value keeps to the card's width, a long text ending in an ellipsis, as Notion's do
				isStacked ? 'flex-col items-start self-stretch' : 'items-center overflow-hidden',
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
