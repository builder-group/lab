import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import React from 'react';
import { cn } from '@/lib';
import { Kbd } from '../display/Kbd';

/**
 * A short label, and optionally its shortcut, shown when hovering or focusing the child. A light popover
 * surface with a hairline, fading in over 140ms.
 */
export const Tooltip: React.FC<TTooltipProps> = (props) => {
	const { content, shortcut, side = 'bottom', children, className } = props;
	return (
		<TooltipPrimitive.Root disableHoverablePopup>
			<TooltipPrimitive.Trigger render={children} />
			<TooltipPrimitive.Portal>
				<TooltipPrimitive.Positioner
					side={side}
					sideOffset={4}
					collisionPadding={12}
					className="z-(--z-tooltip) outline-none"
				>
					<TooltipPrimitive.Popup
						data-slot="tooltip"
						className={cn(
							'bg-overlay border-base-content/11 shadow-overlay text-base-content data-open:animate-tooltip-in w-fit max-w-xs rounded border-[0.5px] px-2 py-1 text-xs font-medium text-balance data-instant:animate-none',
							shortcut != null && 'flex items-center gap-1.5',
							className
						)}
					>
						{shortcut != null ? (
							<>
								<span className="min-w-0">{content}</span>
								<Kbd variant="chip" className="-mr-0.5">
									{shortcut}
								</Kbd>
							</>
						) : (
							content
						)}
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
