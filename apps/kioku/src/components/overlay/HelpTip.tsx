import React from 'react';
import { CircleHelpIcon } from '../display/icons';
import { cn } from '../lib';
import { Tooltip } from './Tooltip';

/**
 * A small `?` beside a name, whose tooltip says what the named thing does, on hover or keyboard focus, so a row keeps
 * one line, as macOS's help marks sit beside a setting. Its accessible name is the help itself. A press does nothing
 * else and stays off the row it sits in, so a menu's row doesn't run or close.
 */
export const HelpTip: React.FC<THelpTipProps> = (props) => {
	const { children, className } = props;
	return (
		<Tooltip content={children} className="max-w-64">
			<button
				type="button"
				data-slot="help-tip"
				className={cn(
					'text-faint hover:text-muted focus-visible:text-muted focus-visible:outline-ring inline-flex size-3.5 shrink-0 cursor-default items-center justify-center rounded-full',
					className
				)}
				onClick={stop}
				onPointerDown={stop}
				onMouseDown={stop}
			>
				<CircleHelpIcon aria-hidden className="size-3.5" />
				<span className="sr-only">{children}</span>
			</button>
		</Tooltip>
	);
};

export interface THelpTipProps {
	/** What the named thing does, a sentence or two */
	children: React.ReactNode;
	className?: string;
}

function stop(event: React.SyntheticEvent): void {
	event.stopPropagation();
}
