import React from 'react';
import { SquareKanbanIcon, Switch } from '@/components';
import { cn } from '@/lib';
import type { TLayout, TLayoutProps, TLayoutSettingsProps } from '../types';
import { BoardView } from './BoardView';

/** A board from what every layout gets; it fetches its columns' cards itself and has no foot */
const BoardLayout: React.FC<TLayoutProps> = (props) => (
	<BoardView
		folder={props.folder}
		schema={props.schema}
		view={props.view}
		query={props.query}
		properties={props.properties}
		columns={props.columns}
		page={props.page}
		revision={props.revision}
		thisPath={props.thisPath}
		views={props.views}
		edits={props.edits}
		reload={props.reload}
		onOpenRow={props.onOpenRow}
		onSetValue={props.onSetValue}
		onRename={props.onRename}
	/>
);

/** A board's part of the view menu's Group: Notion's Color columns */
const BoardGroupSettings: React.FC<TLayoutSettingsProps> = (props) => {
	const { views } = props;
	const { groupBy } = views.view;
	return (
		<label
			className={cn(
				'text-base-content flex h-(--h-menu-row) items-center gap-2 px-1 text-sm',
				groupBy == null && 'opacity-55'
			)}
		>
			<span className="flex-1">Color columns</span>
			<Switch
				checked={groupBy?.colors !== false}
				disabled={groupBy == null}
				onCheckedChange={(colors) =>
					views.updateView((v) =>
						v.groupBy == null
							? v
							: { ...v, groupBy: { ...v.groupBy, colors: colors ? null : false } }
					)
				}
			/>
		</label>
	);
};

/** Rows as cards in a column per group, dragged between them, like Notion's board */
export const board: TLayout = {
	type: 'board',
	label: 'Board',
	icon: SquareKanbanIcon,
	View: BoardLayout,
	GroupSettings: BoardGroupSettings,
	groups: 'columns',
	subGroups: true,
	newPage: 'groups',
	rows: 'groups',
	calculates: false,
	// The board breaks out by itself, leaving room after its last column
	breaksOut: false,
	hasTopLine: false
};
