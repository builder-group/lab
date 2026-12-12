import React from 'react';
import { CircleHelpIcon } from '../display/icons';
import { cn } from '../lib';
import { Tooltip } from './Tooltip';

/**
 * A small `?` beside a name, whose tooltip says what the named thing does, on hover or keyboard focus, so a row keeps
 * one line, as macOS's help marks sit beside a setting. Its accessible name is the help itself. A press does nothing
 * else and stays off the row it sits in, so a menu's row doesn't run or close. Inside a row that is a button itself,
 * such as a menu row with ›, it is `isPassive`: a mark the pointer shows the tooltip of, not a button in a button,
 * and the row carries the help as its description.
 */
export const HelpTip: React.FC<THelpTipProps> = (props) => {
	const { children, isPassive = false, className } = props;
	const classes = cn(
		'text-faint hover:text-muted inline-flex size-3.5 shrink-0 cursor-default items-center justify-center rounded-full',
		!isPassive && 'focus-visible:text-muted focus-visible:outline-ring',
		className
	);
	return (
		<Tooltip content={children} className="max-w-64">
			{isPassive ? (
				<span data-slot="help-tip" aria-hidden className={classes}>
					<CircleHelpIcon className="size-3.5" />
				</span>
			) : (
				<button
					type="button"
					data-slot="help-tip"
					className={classes}
					onClick={stop}
					onPointerDown={stop}
					onMouseDown={stop}
				>
					<CircleHelpIcon aria-hidden className="size-3.5" />
					<span className="sr-only">{children}</span>
				</button>
			)}
		</Tooltip>
	);
};

export interface THelpTipProps {
	/** What the named thing does, a sentence or two */
	children: React.ReactNode;
	/** Inside a row that is a button, which describes itself with the help */
	isPassive?: boolean;
	className?: string;
}

function stop(event: React.SyntheticEvent): void {
	event.stopPropagation();
}
