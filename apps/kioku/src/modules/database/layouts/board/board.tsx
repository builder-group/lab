import React from 'react';
import { PopoverControlRow, SquareKanbanIcon, Switch } from '@/components';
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
		views={props.controls?.views ?? null}
		edits={props.edits}
		held={props.held}
		reload={props.reload}
		onListRows={props.onListRows}
		onOpenRow={props.onOpenRow}
		onSetValue={props.onSetValue}
		onRename={props.onRename}
		onRowMenu={props.onRowMenu}
	/>
);

/** A board's part of the view menu's Group: Notion's Color columns */
const BoardGroupSettings: React.FC<TLayoutSettingsProps> = (props) => {
	const { views } = props;
	const { groupBy } = views.view;
	return (
		<PopoverControlRow
			isDisabled={groupBy == null}
			// Level with the group's other settings, in View settings' wider inset
			className="pr-0 pl-1"
			control={
				<Switch
					checked={groupBy?.colors !== false}
					isDisabled={groupBy == null}
					onCheckedChange={(colors) =>
						views.updateView((v) =>
							v.groupBy == null
								? v
								: { ...v, groupBy: { ...v.groupBy, colors: colors ? null : false } }
						)
					}
				/>
			}
		>
			Color columns
		</PopoverControlRow>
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
	opensNewPage: false,
	rows: 'groups',
	calculates: false,
	// The board breaks out by itself, leaving room after its last column
	breaksOut: false,
	hasTopLine: false
};
