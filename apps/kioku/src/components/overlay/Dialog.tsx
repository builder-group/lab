import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { XIcon } from '../display/icons';
import { IconButton } from '../input/Button';
import { PopupPlace } from '../internal';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { dialogFocusIn, RememberFocus, useFocusReturn } from './focus-return';
import { usePortalContainer } from './portal-container';

/** A modal window. Compose it as `<Dialog open onOpenChange><DialogContent>…</DialogContent></Dialog>`. */
export const Dialog: React.FC<DialogPrimitive.Root.Props> = (props) => {
	return <DialogPrimitive.Root {...props} />;
};

/**
 * A dialog: centered, or `variant="palette"`, a command palette's, 15% from the top so results grow downwards. It opens
 * with focus on its first field, else on itself, so no button shows a ring until Tab moves into it, as a macOS sheet,
 * see `dialogFocusIn`.
 */
export const DialogContent: React.FC<TDialogContentProps> = (props) => {
	const { variant = 'default', initialFocus, finalFocus, className, children, ...rest } = props;
	// Closing gives focus back to what had it, see `useFocusReturn`
	const focusReturn = useFocusReturn();
	const popupRef = React.useRef<HTMLDivElement>(null);
	return (
		<DialogPrimitive.Portal container={usePortalContainer()}>
			<DialogPrimitive.Backdrop className="overlay-motion fixed inset-0 z-(--z-dialog) bg-black/40" />
			{/* The window stays draggable by its top edge while a dialog is open, like a native sheet */}
			<div
				data-tauri-drag-region
				className="fixed inset-x-0 top-0 z-(--z-dialog) h-(--h-pane-header)"
			/>
			<DialogPrimitive.Viewport className={dialogViewportVariants({ variant })}>
				<DialogPrimitive.Popup
					data-slot="dialog"
					ref={popupRef}
					className={cn(dialogVariants({ variant }), className)}
					initialFocus={initialFocus ?? (() => dialogFocusIn(popupRef.current))}
					finalFocus={finalFocus ?? focusReturn.finalFocus}
					{...rest}
				>
					<RememberFocus onOpen={focusReturn.remember} />
					<PopupPlace>{children}</PopupPlace>
				</DialogPrimitive.Popup>
			</DialogPrimitive.Viewport>
		</DialogPrimitive.Portal>
	);
};

export type TDialogContentProps = DialogPrimitive.Popup.Props & VariantProps<typeof dialogVariants>;

const dialogViewportVariants = cva(
	'pointer-events-none fixed inset-0 z-(--z-dialog) flex h-dvh px-4',
	{
		variants: {
			variant: {
				default: 'items-center justify-center py-4',
				palette: 'flex-col items-center pt-[15dvh] pb-4'
			}
		},
		defaultVariants: { variant: 'default' }
	}
);

const dialogVariants = cva(
	'bg-overlay text-base-content shadow-overlay overlay-motion pointer-events-auto relative flex w-full flex-col rounded-(--radius-panel) text-left outline-none',
	{
		variants: {
			variant: {
				default: 'density-popup max-w-lg overflow-y-auto',
				palette:
					'density-palette max-h-full min-h-0 max-w-(--w-dialog-palette) origin-top overflow-hidden'
			}
		},
		defaultVariants: { variant: 'default' }
	}
);

/** The title, an optional description below it, and a close button in the corner */
export const DialogHeader: React.FC<TDialogHeaderProps> = (props) => {
	const { hasClose = true, className, children, ...rest } = props;
	const { labels } = useLibrary();
	return (
		<div
			className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-5 pt-4', className)}
			{...rest}
		>
			{children}
			{hasClose ? (
				<DialogPrimitive.Close
					render={
						<IconButton
							data-close=""
							label={labels.close}
							className="text-faint col-start-2 row-start-1 -mt-0.5 -mr-1.5 self-start justify-self-end"
						/>
					}
				>
					<XIcon />
				</DialogPrimitive.Close>
			) : null}
		</div>
	);
};

export type TDialogHeaderProps = React.ComponentProps<'div'> & { hasClose?: boolean };

export const DialogTitle: React.FC<DialogPrimitive.Title.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<DialogPrimitive.Title
			className={cn(
				'text-base-content col-start-1 row-start-1 self-center text-sm font-semibold text-balance',
				className
			)}
			{...rest}
		/>
	);
};

export const DialogDescription: React.FC<DialogPrimitive.Description.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<DialogPrimitive.Description
			className={cn('text-subtle col-span-full row-start-2 mt-1 text-sm text-pretty', className)}
			{...rest}
		/>
	);
};

export const DialogBody: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div className={cn('flex flex-col gap-3 px-5 py-4', className)} {...rest} />;
};

export const DialogFooter: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div className={cn('flex flex-row justify-end gap-2 px-5 pb-4', className)} {...rest} />;
};
