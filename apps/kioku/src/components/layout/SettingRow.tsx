import React from 'react';
import { cn } from '@/lib';

/**
 * A row of a card of rows, `Card variant="rows"` in a `SettingsGroup`: a name and one line on what it does on the
 * left, its control on the right. Where the card is too narrow for both, the control wraps under the text rather than
 * running past the card's edge. `isStacked` puts the control below the text, for a field or examples that need the
 * width. With `isAligned`, the text keeps a fixed column, so the controls of every row start in one line, as on
 * Settings › Components; a row narrower than the column and its control stacks. `isHighlighted` washes it for a
 * moment, such as when ⌘K lands on it.
 */
export const SettingRow: React.FC<TSettingRowProps> = (props) => {
	const {
		label,
		description,
		isStacked = false,
		isAligned = false,
		isPath = false,
		isHighlighted = false,
		className,
		children,
		...rest
	} = props;
	const isBeside = !isStacked && !isAligned;
	return (
		<div
			data-slot="setting-row"
			data-highlighted={isHighlighted ? '' : undefined}
			className={cn(
				'flex gap-x-6 gap-y-3 p-4 transition-colors duration-300 data-highlighted:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]',
				isStacked ? 'flex-col' : 'items-center justify-between',
				isBeside && 'flex-wrap',
				isAligned && !isStacked && '@max-xl:flex-col @max-xl:items-start @xl:justify-start',
				className
			)}
			{...rest}
		>
			<div
				className={cn(
					'flex min-w-0 flex-col gap-0.5',
					// The text takes what the control leaves, down to a short line, then the control wraps under it
					isBeside && 'flex-[1_1_var(--w-setting-text)]',
					isAligned && !isStacked && '@xl:w-(--w-setting-label) @xl:shrink-0'
				)}
			>
				<span className="text-base-content text-sm font-medium">{label}</span>
				{description != null ? (
					<span
						className={cn(
							'text-subtle text-sm text-pretty',
							isPath && 'font-mono break-all select-text'
						)}
					>
						{description}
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
								: 'flex max-w-full shrink-0 items-center gap-2'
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
	/** The description is a path, shown in full */
	isPath?: boolean;
	isHighlighted?: boolean;
	children?: React.ReactNode;
}
