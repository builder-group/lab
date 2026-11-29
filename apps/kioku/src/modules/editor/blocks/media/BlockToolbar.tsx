import { Ellipsis } from 'lucide-react';
import React from 'react';
import { IconButton, type TIconButtonProps } from '@/components';
import { cn } from '@/lib';

/**
 * Notion's hover toolbar in a block's top-right corner, as images, videos and code have it, in Capy's popover surface:
 * 24px icon buttons, groups split by hairlines, and ⋯ for the block menu last. It shows while the block is hovered,
 * and stays while a popover it opened is open, see `kernel.css`.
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
						<Ellipsis />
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
	return <IconButton size="xs" className={cn('rounded-[4px]', className)} {...rest} />;
};

export const ToolbarSeparator: React.FC = () => (
	<span aria-hidden className="bg-border-2 mx-1 h-4 w-px shrink-0" />
);
