import React from 'react';
import { ToolbarCapsule } from '@/components';
import { cn } from '@/lib';

/**
 * A group of a top bar's icon buttons on one plate, macOS 27's toolbar capsule without glass: the library's
 * `ToolbarCapsule` at the bar's height, so its plate lines up with the tabs and lone round buttons beside it. Its
 * buttons are the bar's `large` icon buttons, round, a trigger of a popup too.
 */
export const BarCapsule: React.FC<React.ComponentProps<typeof ToolbarCapsule>> = (props) => {
	const { className, ...rest } = props;
	// The library's capsule is 36 tall and rounds only plain icon buttons; until it takes a size, the bar's 28 and
	// every button inside are set here
	return (
		<ToolbarCapsule
			className={cn('h-(--h-bar-button) px-0 [&>button]:rounded-full', className)}
			{...rest}
		/>
	);
};
