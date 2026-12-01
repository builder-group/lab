import React from 'react';
import { Table2Icon } from '@/components';
import type { TLayout, TLayoutProps } from '../types';
import { TABLE_FRAME_END, TableView } from './TableView';

/** A table from what every layout gets: its view's wraps and widths, and the foot inside its frame */
const TableLayout: React.FC<TLayoutProps> = (props) => {
	const { view, controls, views, isInPage, foot } = props;
	const wrapped = React.useMemo(() => new Set(view.wrap ?? []), [view.wrap]);
	return (
		<>
			<TableView
				folder={props.folder}
				page={props.page}
				items={props.items}
				columns={props.columns}
				properties={props.properties}
				schemas={props.schemas}
				groupProperty={props.groupProperty}
				groupName={props.groupName}
				controls={controls}
				wrapped={wrapped}
				widths={view.widths}
				// Only a database's own page keeps widths; an embedded view's block has no place for them yet
				onResizeColumn={
					controls == null || views == null
						? null
						: (name, width) =>
								views.updateView((v) => ({ ...v, widths: { ...v.widths, [name]: width } }))
				}
				openIn={view.open}
				onOpenRow={props.onOpenRow}
				onShowRows={props.onShowRows}
				onToggleGroup={props.onToggleGroup}
				onSetValue={props.onSetValue}
				onRename={props.onRename}
				selected={props.selected}
				onSelectRows={props.onSelectRows}
				// Only a database's own page has room left of its table; an embedded view's is the page's block handles
				hasRowBoxes={controls != null && !isInPage}
				onCreateIn={props.onCreateIn}
			/>
			{/* A table's frame closes under "New page", its last row */}
			<div className={TABLE_FRAME_END}>{foot}</div>
		</>
	);
};

/** Rows as a grid of cells to edit in place, with a foot of calculations, like Notion's table */
export const table: TLayout = {
	type: 'table',
	label: 'Table',
	icon: Table2Icon,
	View: TableLayout,
	shownProperties: Number.POSITIVE_INFINITY,
	groups: 'optional',
	newPage: 'foot',
	rows: 'window',
	calculates: true,
	breaksOut: true
};
