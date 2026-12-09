import React from 'react';
import {
	EllipsisIcon,
	Popover,
	PopoverContent,
	PopoverTrigger,
	Toolbar,
	ToolbarButton,
	ToolbarSeparator
} from '@/components';
import { cn } from '@/lib';
import {
	BlockIcon,
	optionChange,
	optionValue,
	type TBlockAttrs,
	type TChoiceOption
} from '../../spec';

/**
 * Notion's hover toolbar in a block's top-right corner, as images, videos and code have it: the library's `Toolbar`
 * of 24px icon buttons, groups split by hairlines, and ⋯ for the block menu last. It shows while the block is hovered,
 * and stays while a popover it opened is open, see `media.css`. `isOnRow` sets the same buttons on a block that is
 * itself a tinted row, a file's, without the plate, as a row's actions sit on it in a list: a plate on the row's own
 * hover fill read as one bordered button.
 */
export const BlockToolbar: React.FC<TBlockToolbarProps> = (props) => {
	const { onMore, isOnRow = false, className, children } = props;
	if (isOnRow) {
		return (
			<div
				role="toolbar"
				aria-label="Block tools"
				data-block-chrome=""
				className={cn('kioku-block-toolbar flex items-center gap-px', className)}
			>
				{children}
				{onMore != null ? (
					<ToolbarButton label="More actions" onClick={(event) => onMore(event.currentTarget)}>
						<EllipsisIcon />
					</ToolbarButton>
				) : null}
			</div>
		);
	}
	return (
		<Toolbar
			aria-label="Block tools"
			data-block-chrome=""
			// A hairline only between groups, so ⋯ alone, as on a file without a reveal, has none before it
			className={cn(
				'kioku-block-toolbar [&>[data-slot=toolbar-separator]:first-child]:hidden',
				className
			)}
		>
			{children}
			{onMore != null ? (
				<>
					<ToolbarSeparator />
					<ToolbarButton label="More actions" onClick={(event) => onMore(event.currentTarget)}>
						<EllipsisIcon />
					</ToolbarButton>
				</>
			) : null}
		</Toolbar>
	);
};

interface TBlockToolbarProps {
	/** The block menu, from ⋯ */
	onMore?: (anchor: HTMLElement) => void;
	/** On a block that is a tinted row itself, without the toolbar's plate */
	isOnRow?: boolean;
	className?: string;
	children?: React.ReactNode;
}

/**
 * A choice option placed in the toolbar, drawn from the option alone: a button with the current choice's icon, opening
 * a row of its choices, as Notion's image Align. It changes the block's attributes, so its option is stored as one.
 */
export const ToolbarOption: React.FC<TToolbarOptionProps> = (props) => {
	const { option, attrs, setAttrs } = props;
	const value = optionValue(option, attrs, null);
	const current = option.choices.find((choice) => choice.value === value);
	const icon = current?.icon ?? option.icon;
	return (
		<Popover>
			<PopoverTrigger
				render={
					// Named with its choice, "Show: Split", so its tooltip says what the icon means
					<ToolbarButton
						label={current != null ? `${option.label}: ${current.label}` : option.label}
					>
						<BlockIcon name={icon} />
					</ToolbarButton>
				}
			/>
			<PopoverContent align="center" className="flex items-center p-0.5" data-block-chrome="">
				{option.choices.map((choice, index) => (
					<React.Fragment key={choice.value}>
						{index > 0 ? <ToolbarSeparator /> : null}
						<ToolbarButton
							label={choice.label}
							aria-pressed={value === choice.value}
							data-selected={value === choice.value ? '' : undefined}
							onClick={() => setAttrs(optionChange(option, choice.value))}
						>
							<BlockIcon name={choice.icon ?? option.icon} />
						</ToolbarButton>
					</React.Fragment>
				))}
			</PopoverContent>
		</Popover>
	);
};

interface TToolbarOptionProps {
	option: TChoiceOption;
	attrs: TBlockAttrs;
	setAttrs: (change: TBlockAttrs) => void;
}
