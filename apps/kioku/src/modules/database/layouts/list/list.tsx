import React from 'react';
import { ListIcon } from '@/components';
import { openMode } from '../../../workspace';
import type { TLayout, TLayoutProps } from '../types';
import { ListView } from './ListView';

const ListLayout: React.FC<TLayoutProps> = (props) => (
	<>
		<ListView
			folder={props.folder}
			page={props.page}
			items={props.items}
			columns={props.columns}
			groupProperty={props.groupProperty}
			groupName={props.groupName}
			subGroupProperty={props.subGroupProperty}
			subGroupName={props.subGroupName}
			onShowRows={props.onShowRows}
			onToggleGroup={props.onToggleGroup}
			onOpenRow={props.onOpenRow}
			onSetValue={props.onSetValue}
			onRename={props.onRename}
			newRow={props.newRow}
			onAddRow={props.onAddRow}
			onFocusRow={props.onFocusRow}
			openAs={openMode(props.view.open)}
		/>
		<div>{props.foot}</div>
	</>
);

/** Rows as one line each, the title and a few properties, like Notion's list */
export const list: TLayout = {
	type: 'list',
	label: 'List',
	icon: ListIcon,
	View: ListLayout,
	groups: 'optional',
	subGroups: true,
	newPage: 'foot',
	opensNewPage: false,
	rows: 'window',
	calculates: false,
	breaksOut: false,
	hasTopLine: false
};
