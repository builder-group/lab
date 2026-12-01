import React from 'react';
import { ListIcon } from '@/components';
import type { TLayout, TLayoutProps } from '../types';
import { ListView } from './ListView';

const ListLayout: React.FC<TLayoutProps> = (props) => (
	<>
		<ListView
			page={props.page}
			items={props.items}
			columns={props.columns}
			groupProperty={props.groupProperty}
			groupName={props.groupName}
			onShowRows={props.onShowRows}
			onToggleGroup={props.onToggleGroup}
			onOpenRow={props.onOpenRow}
			onCreateIn={props.onCreateIn}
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
	shownProperties: 3,
	groups: 'optional',
	newPage: 'foot',
	rows: 'window',
	calculates: false,
	breaksOut: false
};
