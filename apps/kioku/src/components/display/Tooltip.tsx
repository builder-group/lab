import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import React from 'react';
import { cn } from '@/lib';
import { Kbd } from './Kbd';

/** A short label, and optionally its shortcut, shown when hovering or focusing the child */
export const Tooltip: React.FC<TTooltipProps> = (props) => {
	const { content, shortcut, side = 'bottom', children, className } = props;
	return (
		<TooltipPrimitive.Root disableHoverablePopup>
			<TooltipPrimitive.Trigger render={children} />
			<TooltipPrimitive.Portal>
				<TooltipPrimitive.Positioner side={side} sideOffset={6} className="z-[700]">
					<TooltipPrimitive.Popup
						data-slot="tooltip"
						className={cn(
							'bg-foreground text-background shadow-overlay ease-out-quint flex origin-(--transform-origin) items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-[opacity,scale] duration-150 data-ending-style:scale-97 data-ending-style:opacity-0 data-instant:duration-0 data-starting-style:scale-97 data-starting-style:opacity-0',
							className
						)}
					>
						{content}
						{shortcut != null ? <Kbd>{shortcut}</Kbd> : null}
					</TooltipPrimitive.Popup>
				</TooltipPrimitive.Positioner>
			</TooltipPrimitive.Portal>
		</TooltipPrimitive.Root>
	);
};

export interface TTooltipProps {
	/** The element that shows the tooltip. It must forward its ref and props, like the components here. */
	children: React.ReactElement;
	content: React.ReactNode;
	shortcut?: string;
	side?: 'top' | 'bottom' | 'left' | 'right';
	className?: string;
}

/** Shares the hover delay across tooltips, so moving between buttons shows the next one at once */
export const TooltipProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	return (
		<TooltipPrimitive.Provider delay={500} closeDelay={0}>
			{children}
		</TooltipPrimitive.Provider>
	);
};
