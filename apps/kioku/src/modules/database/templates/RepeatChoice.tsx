import React from 'react';
import { MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@/components';
import { useWorkspace, type TPeriod } from '../../workspace';
import type { TDatabaseSchemaState } from '../use-database';
import { describeRepeat } from './repeat';
import { RepeatDialog } from './RepeatDialog';
import type { TRepeat } from './template-settings';

/**
 * How a template repeats, Notion's "Duplicate every…", the same in New's menu and on the template's page: the rows of
 * a menu, and the dialog they open for the days and the time.
 */

/**
 * The repeats of a database's templates and the dialog that sets one up, which the caller renders outside the menu
 * that opens it, since the menu closes: `onDialog` closes it.
 */
export function useRepeats(
	{ schema, editSchema }: TDatabaseSchemaState,
	onDialog: () => void
): TRepeats {
	const workspace = useWorkspace();
	const [shown, setShown] = React.useState<TRepeat | null>(null);
	const set = async (template: string, repeat: TRepeat | null): Promise<void> => {
		await editSchema({ kind: 'setRepeat', template, repeat });
		await workspace.repeats.run();
	};
	return {
		repeatOf: (template) => schema?.repeats.find((r) => r.template === template) ?? null,
		show: (repeat) => {
			onDialog();
			setShown(repeat);
		},
		clear: (template) => void set(template, null),
		dialog: (
			<RepeatDialog
				template={shown?.template ?? null}
				initial={shown}
				onSave={(repeat) => {
					setShown(null);
					void set(repeat.template, repeat);
				}}
				onClose={() => setShown(null)}
			/>
		)
	};
}

export interface TRepeats {
	/** How the template called this repeats, `null` while it doesn't */
	repeatOf: (template: string) => TRepeat | null;
	/** Opens the dialog for a repeat */
	show: (repeat: TRepeat) => void;
	/** The template no longer repeats */
	clear: (template: string) => void;
	dialog: React.ReactNode;
}

/**
 * The rows of the choice: Off and each period, which opens the dialog, starting from the template's own repeat when it
 * has that period
 */
export const RepeatRows: React.FC<{ template: string; repeats: TRepeats }> = (props) => {
	const { template, repeats } = props;
	const repeat = repeats.repeatOf(template);
	return (
		<>
			<MenuRadioGroup
				value={repeat?.every ?? 'off'}
				onValueChange={(value: TPeriod | 'off') => {
					if (value === 'off') {
						repeats.clear(template);
					} else {
						repeats.show(repeat?.every === value ? repeat : { template, every: value });
					}
				}}
			>
				<MenuRadioItem value="off">Off</MenuRadioItem>
				{PERIODS.map((every) => (
					<MenuRadioItem key={every} value={every}>
						{PERIOD_LABELS[every]}
					</MenuRadioItem>
				))}
			</MenuRadioGroup>
			{repeat != null ? (
				<>
					<MenuSeparator />
					<MenuItem onClick={() => repeats.show(repeat)}>{describeRepeat(repeat)}…</MenuItem>
				</>
			) : null}
		</>
	);
};

const PERIODS: TPeriod[] = ['day', 'week', 'month', 'quarter', 'year'];

/** A period as the choice names it, after Notion's "Duplicate every…" */
export const PERIOD_LABELS: Record<TPeriod, string> = {
	day: 'Day',
	week: 'Week',
	month: 'Month',
	quarter: 'Quarter',
	year: 'Year'
};
