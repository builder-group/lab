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
		reload={props.reload}
		onOpenRow={props.onOpenRow}
	/>
);

/** A board's part of the view menu's Group: Notion's Color columns, and keeping the column without a value */
const BoardGroupSettings: React.FC<TLayoutSettingsProps> = (props) => {
	const { views, properties } = props;
	const { groupBy } = views.view;
	const isCheckbox = properties.find((p) => p.name === groupBy?.property)?.type === 'checkbox';
	return (
		<>
			<label
				className={cn(
					'text-base-content flex h-7 items-center gap-2 px-1 text-sm',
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
			{/* A board leaves out its column without a value while it is empty, unless this keeps it */}
			{groupBy != null && !isCheckbox ? (
				<label
					className={cn(
						'text-base-content flex h-7 items-center gap-2 px-1 text-sm',
						groupBy.hideEmpty && 'opacity-55'
					)}
				>
					<span className="flex-1">Show “No {groupBy.property}” when empty</span>
					<Switch
						checked={groupBy.showNoValue === true && !groupBy.hideEmpty}
						disabled={groupBy.hideEmpty}
						onCheckedChange={(isShown) =>
							views.updateView((v) =>
								v.groupBy == null
									? v
									: { ...v, groupBy: { ...v.groupBy, showNoValue: isShown ? true : null } }
							)
						}
					/>
				</label>
			) : null}
		</>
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
	newPage: 'groups',
	rows: 'groups',
	calculates: false,
	breaksOut: false,
	hasTopLine: false
};
