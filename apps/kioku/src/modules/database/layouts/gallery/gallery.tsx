import React from 'react';
import { LayoutGridIcon } from '@/components';
import { isFilteredOut } from '../../rows/rows';
import { rowSections } from '../../use-database';
import type { TLayout, TLayoutProps } from '../types';
import { GallerySettings } from './GallerySettings';
import { GalleryView } from './GalleryView';

const GalleryLayout: React.FC<TLayoutProps> = (props) => (
	<>
		<GalleryView
			// Where the filters hide every card, the foot's New takes the place of the New page card
			folder={props.folder}
			sections={isFilteredOut(props.page, props.search) ? [] : rowSections(props.page)}
			columns={props.columns}
			properties={props.properties}
			preview={props.view.preview}
			cardSize={props.view.cardSize}
			groupProperty={props.groupProperty}
			groupName={props.groupName}
			collapsed={props.collapsed}
			onToggleGroup={props.onToggleGroup}
			onOpenRow={props.onOpenRow}
			onSetValue={props.onSetValue}
			onRename={props.onRename}
			onRowMenu={props.onRowMenu}
			onAddRow={props.onAddRow}
		/>
		<div>{props.foot}</div>
	</>
);

/** Rows as cards with a preview, like Notion's gallery, each group ending in a "New page" card, which opens the page */
export const gallery: TLayout = {
	type: 'gallery',
	label: 'Gallery',
	icon: LayoutGridIcon,
	View: GalleryLayout,
	Settings: GallerySettings,
	groups: 'optional',
	subGroups: false,
	newPage: 'groups',
	opensNewPage: true,
	rows: 'pages',
	calculates: false,
	breaksOut: false,
	hasTopLine: false
};
