import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import React from 'react';
import { Kbd } from '../display/Kbd';
import { cn } from '../lib';
import { usePortalContainer } from './portal-container';

/**
 * A short label, and optionally its shortcut, shown when hovering or focusing the child: macOS's tooltip, 11/14
 * regular on the popup surface with a hairline, fading in over 140ms
 */
export const Tooltip: React.FC<TTooltipProps> = (props) => {
	const { content, shortcut, side = 'bottom', children, className } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const triggerRef = React.useRef<HTMLButtonElement>(null);
	return (
		<TooltipPrimitive.Root
			disableHoverablePopup
			open={isOpen}
			onOpenChange={(open, details) => {
				// An Escape hides a tooltip shown by the pointer and still goes to where the keys are, such as a side
				// panel that closes on it; one shown for its focused trigger keeps the key, as a tooltip does
				const target = details.event.target;
				const isKeysOnTrigger =
					target instanceof Node && triggerRef.current?.contains(target) === true;
				if (details.reason === 'escape-key' && !isKeysOnTrigger) {
					details.cancel();
					details.allowPropagation();
				}
				setIsOpen(open);
			}}
		>
			<TooltipPrimitive.Trigger ref={triggerRef} render={children} />
			<TooltipPrimitive.Portal container={usePortalContainer()}>
				<TooltipPrimitive.Positioner
					side={side}
					sideOffset={4}
					collisionPadding={12}
					className="z-(--z-tooltip) outline-none"
				>
					<TooltipPrimitive.Popup
						data-slot="tooltip"
						className={cn(
							'bg-overlay border-separator shadow-overlay text-base-content data-open:animate-tooltip-in w-fit max-w-xs rounded-(--radius-row) border-[0.5px] px-1.5 py-0.75 text-xs font-normal text-balance data-instant:animate-none',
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
