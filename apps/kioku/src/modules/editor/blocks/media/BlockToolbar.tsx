import React from 'react';
import {
	EllipsisIcon,
	IconButton,
	Popover,
	PopoverContent,
	PopoverTrigger,
	type TIconButtonProps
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
 * Notion's hover toolbar in a block's top-right corner, as images, videos and code have it, on the overlay surface:
 * 24px icon buttons, groups split by hairlines, and ⋯ for the block menu last. It shows while the block is hovered,
 * and stays while a popover it opened is open, see `media.css`.
 */
export const BlockToolbar: React.FC<TBlockToolbarProps> = (props) => {
	const { onMore, className, children } = props;
	return (
		<div
			role="toolbar"
			aria-label="Block tools"
			data-block-chrome=""
			className={cn('kioku-block-toolbar', className)}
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
		</div>
	);
};

interface TBlockToolbarProps {
	/** The block menu, from ⋯ */
	onMore?: (anchor: HTMLElement) => void;
	className?: string;
	children?: React.ReactNode;
}

/** A 24px icon button of the toolbar, its label as the tooltip */
export const ToolbarButton: React.FC<TIconButtonProps> = (props) => {
	const { className, ...rest } = props;
	return <IconButton size="xs" className={cn('rounded-(--radius-handle)', className)} {...rest} />;
};

export const ToolbarSeparator: React.FC = () => (
	<span aria-hidden className="bg-base-content/11 mx-1 h-4 w-px shrink-0" />
);

/**
 * A choice option placed in the toolbar, drawn from the option alone: a button with the current choice's icon, opening
 * a row of its choices, as Notion's image Align. It changes the block's attributes, so its option is stored as one.
 */
export const ToolbarOption: React.FC<TToolbarOptionProps> = (props) => {
	const { option, attrs, setAttrs } = props;
	const value = optionValue(option, attrs, null);
	const icon = option.choices.find((choice) => choice.value === value)?.icon ?? option.icon;
	return (
		<Popover>
			<PopoverTrigger
				render={
					<ToolbarButton label={option.label}>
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
