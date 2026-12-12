import { PreviewCard as PreviewCardPrimitive } from '@base-ui/react/preview-card';
import React from 'react';
import { OVERLAY_MOTION, OVERLAY_SURFACE, PopupPlace } from '../internal';
import { cn } from '../lib';
import { usePortalContainer } from './portal-container';

/**
 * A card of what something leads to, shown while the pointer rests on it, Notion's preview of a page under a link:
 * Base UI's preview card, which places it under its anchor, flips it above where the window has no room below and keeps
 * it inside `boundary` sideways. Its owner says when it shows, `open`, and holds it while the pointer is on it, as
 * `AnchoredTooltip`'s does; it fades in and out by the overlays' rule, keeping what it shows until it has faded. It
 * takes no focus, so the editor keeps its caret.
 */
export const AnchoredCard: React.FC<TAnchoredCardProps> = (props) => {
	const { open, anchor, boundary, sideOffset = 4, onClosed, className, children, ...rest } = props;
	return (
		<PreviewCardPrimitive.Root
			open={open}
			onOpenChange={(_open, details) => {
				// Its owner shows and hides it, so the pointer and the keys go on to where they are
				details.cancel();
				details.allowPropagation();
			}}
			onOpenChangeComplete={(isOpen) => {
				if (!isOpen) {
					onClosed?.();
				}
			}}
		>
			<PreviewCardPrimitive.Portal container={usePortalContainer()}>
				<PreviewCardPrimitive.Positioner
					anchor={anchor}
					side="bottom"
					align="start"
					sideOffset={sideOffset}
					collisionBoundary={boundary}
					collisionPadding={0}
					collisionAvoidance={{ side: 'flip', align: 'shift', fallbackAxisSide: 'none' }}
					className="z-(--z-overlay-content) outline-none"
				>
					<PreviewCardPrimitive.Popup
						data-slot="anchored-card"
						className={cn(OVERLAY_SURFACE, OVERLAY_MOTION, className)}
						{...rest}
					>
						<PopupPlace>{children}</PopupPlace>
					</PreviewCardPrimitive.Popup>
				</PreviewCardPrimitive.Positioner>
			</PreviewCardPrimitive.Portal>
		</PreviewCardPrimitive.Root>
	);
};

export type TAnchoredCardProps = Omit<PreviewCardPrimitive.Popup.Props, 'className'> & {
	open: boolean;
	/** What it hangs under: an element, or a box in the window such as a line of text */
	anchor: PreviewCardPrimitive.Positioner.Props['anchor'];
	/** The box it stays inside sideways, the window by default */
	boundary?: PreviewCardPrimitive.Positioner.Props['collisionBoundary'];
	sideOffset?: number;
	/** Once it has faded out, so its owner can let go of what it showed */
	onClosed?: () => void;
	className?: string;
};
