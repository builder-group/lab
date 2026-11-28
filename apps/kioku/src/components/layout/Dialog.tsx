import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/** A modal window. Compose it as `<Dialog open onOpenChange><DialogContent>…</DialogContent></Dialog>`. */
export const Dialog: React.FC<DialogPrimitive.Root.Props> = (props) => {
	return <DialogPrimitive.Root {...props} />;
};

export const DialogContent: React.FC<TDialogContentProps> = (props) => {
	const { size = 'base', className, children, ...rest } = props;
	return (
		<DialogPrimitive.Portal>
			<DialogPrimitive.Backdrop className="bg-overlay ease-out-quint fixed inset-0 z-[500] transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
			{/* The window stays draggable by its top edge while a dialog is open, like a native sheet */}
			<div data-tauri-drag-region className="fixed inset-x-0 top-0 z-[500] h-11" />
			<DialogPrimitive.Popup className={cn(dialogVariants({ size }), className)} {...rest}>
				{children}
			</DialogPrimitive.Popup>
		</DialogPrimitive.Portal>
	);
};

export type TDialogContentProps = DialogPrimitive.Popup.Props & VariantProps<typeof dialogVariants>;

const dialogVariants = cva(
	'bg-popover text-foreground border-border-2 shadow-sheet ease-out-quint fixed left-1/2 z-[500] flex w-[calc(100vw-2rem)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border-[0.5px] transition-[opacity,scale] duration-200 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0',
	{
		variants: {
			size: {
				base: 'top-1/2 max-w-[512px] origin-center -translate-y-1/2',
				// The command palette: wide and high, so results grow downwards
				palette: 'top-[15vh] max-w-[720px] origin-top'
			}
		},
		defaultVariants: { size: 'base' }
	}
);

export const DialogHeader: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div className={cn('flex flex-col gap-1 px-5 pt-4', className)} {...rest} />;
};

export const DialogTitle: React.FC<DialogPrimitive.Title.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<DialogPrimitive.Title className={cn('text-foreground text-base font-medium', className)} {...rest} />
	);
};

export const DialogBody: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div className={cn('px-5 pt-3 pb-4', className)} {...rest} />;
};

export const DialogFooter: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return (
		<div className={cn('flex items-center justify-end gap-2 px-5 pb-4', className)} {...rest} />
	);
};

export const DialogClose: React.FC<DialogPrimitive.Close.Props> = (props) => {
	return <DialogPrimitive.Close {...props} />;
};
