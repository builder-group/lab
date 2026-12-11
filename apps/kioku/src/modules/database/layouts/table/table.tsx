import React from 'react';
import { Table2Icon } from '@/components';
import { TITLE } from '../../database';
import { isFilteredOut } from '../../rows/rows';
import { useRowOrder } from '../../rows/use-row-order';
import type { TLayout, TLayoutProps } from '../types';
import { TableSettings } from './TableSettings';
import { TableView } from './TableView';

/**
 * A table from what every layout gets: its view's wraps, lines, page icons and widths, where its rows are dragged to
 * (`useRowOrder`), its own "New page", and the foot under its rows. "New page" fills an empty table's first row, is a
 * button under the rows, and leaves where each group has its own or where the filters hide every row, as Notion's.
 */
const TableLayout: React.FC<TLayoutProps> = (props) => {
	const { view, page, controls, views, isInPage, foot } = props;
	const wrapped = React.useMemo(
		() =>
			new Set(
				view.wrap === true
					? [TITLE, ...props.columns.map((p) => p.name)]
					: Array.isArray(view.wrap)
						? view.wrap
						: []
			),
		[view.wrap, props.columns]
	);
	const rowOrder = useRowOrder(view, views, props.query);
	return (
		<TableView
			folder={props.folder}
			query={props.query}
			rowOrder={rowOrder}
			page={props.page}
			onLand={props.onLand}
			items={props.items}
			columns={props.columns}
			properties={props.properties}
			schemas={props.schemas}
			groupProperty={props.groupProperty}
			groupName={props.groupName}
			subGroupProperty={props.subGroupProperty}
			subGroupName={props.subGroupName}
			controls={controls}
			wrapped={wrapped}
			hasVerticalLines={view.showVerticalLines !== false}
			hasPageIcons={view.showPageIcon !== false}
			widths={view.widths}
			frozen={view.frozenColumns ?? 1}
			// Only a database's own page keeps widths; a view block's block has no place for them yet
			onResizeColumn={
				controls == null || views == null
					? null
					: (name, width) =>
							views.updateView((v) => ({ ...v, widths: { ...v.widths, [name]: width } }))
			}
			openIn={view.open}
			onOpenRow={props.onOpenRow}
			onTrash={props.onTrash}
			trashed={props.trashed}
			onRowMenu={props.onRowMenu}
			onShowRows={props.onShowRows}
			onToggleGroup={props.onToggleGroup}
			onSetValue={props.onSetValue}
			onRename={props.onRename}
			selected={props.selected}
			onSelectRows={props.onSelectRows}
			// Only a database's own page has room left of its table; a view block's is the page's block handles
			hasRowBoxes={controls != null && !isInPage}
			newRow={props.newRow}
			isNewRowPlaced={props.isNewRowPlaced}
			onAddRow={props.onAddRow}
			onAddRows={props.onAddRows}
			onFocusRow={props.onFocusRow}
			newPage={
				page.total === 0
					? 'first-row'
					: page.groups != null || isFilteredOut(page, props.search)
						? null
						: 'foot'
			}
			foot={foot}
		/>
	);
};

/** Rows as a grid of cells to edit in place, with its own New page and a foot of calculations, like Notion's table */
export const table: TLayout = {
	type: 'table',
	label: 'Table',
	icon: Table2Icon,
	View: TableLayout,
	Settings: TableSettings,
	groups: 'optional',
	subGroups: true,
	newPage: 'groups',
	opensNewPage: false,
	rows: 'window',
	calculates: true,
	breaksOut: true,
	hasTopLine: true
};
