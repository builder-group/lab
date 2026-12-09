import React from 'react';
import { PopoverControlRow, Switch } from '@/components';
import type { TView } from '../../database';
import type { TLayoutSettingsProps } from '../types';

/**
 * A table's Show vertical lines, Show page icon and Wrap all content, rows of View settings › Layout as in Notion's,
 * each on without its key
 */
export const TableSettings: React.FC<TLayoutSettingsProps> = (props) => {
	const { view } = props.views;
	const { views } = props;
	const row = (label: string, isOn: boolean, change: (isOn: boolean) => Partial<TView>) => (
		<PopoverControlRow
			control={
				<Switch
					checked={isOn}
					onCheckedChange={(next) => views.updateView((v) => ({ ...v, ...change(next) }))}
				/>
			}
		>
			{label}
		</PopoverControlRow>
	);
	return (
		<>
			{row('Show vertical lines', view.showVerticalLines !== false, (isOn) => ({
				showVerticalLines: isOn ? null : false
			}))}
			{row('Show page icon', view.showPageIcon !== false, (isOn) => ({
				showPageIcon: isOn ? null : false
			}))}
			{/* Every column, the ones added later too; a column's menu can still stop one, which turns this off */}
			{row('Wrap all content', view.wrap === true, (isOn) => ({
				wrap: isOn ? true : null
			}))}
		</>
	);
};
