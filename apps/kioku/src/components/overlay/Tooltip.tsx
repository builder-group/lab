import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { Kbd } from '../display/Kbd';
import { cn } from '../lib';
import { usePortalContainer } from './portal-container';

/**
 * A short label, and optionally its shortcut, shown when hovering or focusing the child: macOS's tooltip, 11/14
 * regular on the popup surface with a hairline, fading in over 140ms
 */
export const Tooltip: React.FC<TTooltipProps> = (props) => {
	const { content, shortcut, children, className } = props;
	const regionSide = React.use(TooltipSideContext);
	const side = props.side ?? regionSide;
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
			<TooltipPrimitive.Trigger
				ref={triggerRef}
				render={(triggerProps) => <TooltipTarget element={children} props={triggerProps} />}
			/>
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
							SURFACE,
							'data-[instant=delay]:animate-none data-[instant=delay]:transition-none',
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

/**
 * A tooltip for something highlighted while the focus and the pointer's keys are elsewhere, such as the `/` menu's
 * row: what shows it says when, once it rests (`useRested`), and beside which element. The pointer passes through it.
 */
export const AnchoredTooltip: React.FC<TAnchoredTooltipProps> = (props) => {
	const { anchor, side, content } = props;
	return (
		<TooltipPrimitive.Root
			open
			onOpenChange={(_open, details) => {
				// Its owner hides it, so an Escape goes to where the keys are
				details.cancel();
				details.allowPropagation();
			}}
		>
			<TooltipPrimitive.Portal container={usePortalContainer()}>
				<TooltipPrimitive.Positioner
					anchor={anchor}
					side={side}
					sideOffset={8}
					collisionPadding={12}
					className="pointer-events-none z-(--z-tooltip) outline-none"
				>
					<TooltipPrimitive.Popup data-slot="tooltip" className={cn(SURFACE, 'max-w-56')}>
						{content}
					</TooltipPrimitive.Popup>
				</TooltipPrimitive.Positioner>
			</TooltipPrimitive.Portal>
		</TooltipPrimitive.Root>
	);
};

export interface TAnchoredTooltipProps {
	anchor: Element;
	side: TTooltipSide;
	content: React.ReactNode;
}

/** Whether `key` has stayed the same for a tooltip's delay; never for `null` */
export function useRested(key: string | null): boolean {
	const [rested, setRested] = React.useState<string | null>(null);
	React.useEffect(() => {
		const timer = window.setTimeout(() => setRested(key), DELAY);
		return () => window.clearTimeout(timer);
	}, [key]);
	return key != null && rested === key;
}

const SURFACE =
	'bg-tooltip text-tooltip-content shadow-plate overlay-motion w-fit max-w-xs rounded-(--radius-tooltip) py-0.75 pr-2 pl-1.5 text-xs font-normal text-balance';

/**
 * The tooltip's child with the trigger's props, without the `data-popup-open` Base UI puts on a trigger while its popup
 * shows: a tooltip isn't a popup its trigger opens, so a tab or a button under the pointer keeps its hover look rather
 * than taking its open or current one once the tooltip shows. A child that opens a popup of its own, such as a menu's
 * trigger, still marks that one.
 */
const TooltipTarget: React.FC<{
	element: React.ReactElement;
	props: React.HTMLAttributes<HTMLElement> & {
		'ref'?: React.Ref<HTMLElement>;
		'data-popup-open'?: string;
	};
}> = (props) => {
	const { element } = props;
	const { ref, 'data-popup-open': _open, ...rest } = props.props;
	return useRender({ render: element, props: rest, ref });
};

export interface TTooltipProps {
	/** The element that shows the tooltip. It must forward its ref and props, like the components here. */
	children: React.ReactElement;
	content: React.ReactNode;
	shortcut?: string;
	/** Where it opens; by default the side its region asks for with `TooltipSide`, else below */
	side?: TTooltipSide;
	className?: string;
}

export type TTooltipSide = 'top' | 'bottom' | 'left' | 'right';

const TooltipSideContext = React.createContext<TTooltipSide>('bottom');

/**
 * The side the tooltips inside open on, for a region whose own tooltips would cover what it acts on, such as the
 * selection bar's over the selected text, which open above it
 */
export const TooltipSide: React.FC<{ side: TTooltipSide; children: React.ReactNode }> = (props) => {
	const { side, children } = props;
	return <TooltipSideContext value={side}>{children}</TooltipSideContext>;
};

// Milliseconds
const DELAY = 200;

/**
 * Shares the hover delay across tooltips: the first shows 200ms after the pointer rests, about Notion's, and moving
 * between buttons shows the next one at once, as macOS's do
 */
export const TooltipProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	return (
		<TooltipPrimitive.Provider delay={DELAY} closeDelay={0}>
			{children}
		</TooltipPrimitive.Provider>
	);
};
