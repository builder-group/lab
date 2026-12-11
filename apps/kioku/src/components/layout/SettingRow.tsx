import React from 'react';
import { PathText } from '../display/PathText';
import { cn } from '../lib';

/**
 * A row of a `SettingsGroup`, a grouped form's on macOS 27, measured: 36px for a name alone, 40 with a regular
 * control, 52 with one line on what it does; the name at 13/16 and the line at 11/14 in `muted`, macOS's secondary
 * label as its forms draw a subtitle, on the left, its control on the right, 10px in from the card's edges, a group
 * hairline inset 10px above every row but the first. A control sits 8px from the row's top and bottom, text 10px.
 * Where the card is too narrow for both, the control wraps under the text, still at the row's end, rather than running
 * past the card's edge. `isStacked` puts the control below the text, for examples that need the width. With
 * `isAligned`, the text keeps a fixed column, so the controls of every row start in one line, as on Settings ›
 * Components; a row narrower than the column and its control stacks. `isHighlighted` washes it for a moment, such as
 * when ⌘K lands on it. `isDisabled` is a setting that waits for another, as System Settings draws one: its name and its
 * line at the disabled text color, its control disabled by the caller.
 */
export const SettingRow: React.FC<TSettingRowProps> = (props) => {
	const {
		label,
		description,
		isStacked = false,
		isAligned = false,
		isPath = false,
		isHighlighted = false,
		isDisabled = false,
		className,
		children,
		...rest
	} = props;
	const isBeside = !isStacked && !isAligned;
	return (
		<div
			data-slot="setting-row"
			data-highlighted={isHighlighted ? '' : undefined}
			data-disabled={isDisabled ? '' : undefined}
			className={cn(
				'data-highlighted:bg-fill-hover relative flex min-h-(--h-setting-row) gap-x-6 gap-y-2 px-2.5 py-2 transition-colors duration-300 first:rounded-t-(--radius-group) last:rounded-b-(--radius-group)',
				"not-first:before:bg-separator-group not-first:before:absolute not-first:before:inset-x-2.5 not-first:before:top-0 not-first:before:h-px not-first:before:content-['']",
				isStacked ? 'flex-col' : 'items-center justify-between',
				isBeside && 'flex-wrap',
				isAligned && !isStacked && '@max-xl:flex-col @max-xl:items-start @xl:justify-start',
				className
			)}
			{...rest}
		>
			<div
				className={cn(
					'flex min-w-0 flex-col gap-0.5 py-0.5',
					// The text takes what the control leaves, down to a short line, then the control wraps under it
					isBeside && 'flex-[1_1_var(--w-setting-text)]',
					isAligned && !isStacked && '@xl:w-(--w-setting-label) @xl:shrink-0'
				)}
			>
				<span className={cn('text-sm', isDisabled ? 'text-disabled' : 'text-base-content')}>
					{label}
				</span>
				{description != null ? (
					<span
						className={cn(
							'text-xs text-pretty',
							isDisabled ? 'text-disabled' : 'text-muted',
							isPath && 'select-text'
						)}
					>
						{isPath && typeof description === 'string' ? (
							<PathText path={description} />
						) : (
							description
						)}
					</span>
				) : null}
			</div>
			{children != null ? (
				<div
					data-slot="setting-control"
					className={
						isStacked
							? 'w-full'
							: isAligned
								? 'flex min-w-0 flex-1 flex-wrap items-center gap-2'
								: // Wrapped under the text, it keeps to the row's end, where every other row's control is
									'ml-auto flex max-w-full shrink-0 items-center gap-2'
					}
				>
					{children}
				</div>
			) : null}
		</div>
	);
};

export interface TSettingRowProps extends Omit<React.ComponentProps<'div'>, 'children'> {
	label: string;
	/** What it does or the rule it follows, in one line */
	description?: React.ReactNode;
	/** The control goes below the text, for a field or examples that need the width */
	isStacked?: boolean;
	/** The text keeps a fixed column, inside a card that is a size container (`@container`) */
	isAligned?: boolean;
	/**
	 * The description is a path, shown as `PathText`, from the home folder as `~` and cut in its middle, selectable, in
	 * the system font as macOS shows paths
	 */
	isPath?: boolean;
	isHighlighted?: boolean;
	/** Waits for another setting: its name and line dim, as System Settings' do */
	isDisabled?: boolean;
	children?: React.ReactNode;
}
