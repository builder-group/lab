import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib';

/**
 * A panel under an anchor element, rendered into the body so scrolling tables don't clip it. Closes on a click
 * outside or Escape, and follows the anchor when something scrolls or the window resizes.
 */
export const Popover: React.FC<TPopoverProps> = (props) => {
	const { anchor, isOpen, onClose, align = 'start', className, children } = props;
	const panelRef = React.useRef<HTMLDivElement>(null);
	const [, remeasure] = React.useReducer((n: number) => n + 1, 0);

	React.useEffect(() => {
		if (!isOpen) {
			return;
		}
		const onPointerDown = (e: PointerEvent): void => {
			const target = e.target as Node;
			if (panelRef.current?.contains(target) !== true && anchor?.contains(target) !== true) {
				onClose();
			}
		};
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				e.stopPropagation();
				onClose();
			}
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		document.addEventListener('keydown', onKeyDown, true);
		window.addEventListener('scroll', remeasure, true);
		window.addEventListener('resize', remeasure);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown, true);
			document.removeEventListener('keydown', onKeyDown, true);
			window.removeEventListener('scroll', remeasure, true);
			window.removeEventListener('resize', remeasure);
		};
	}, [isOpen, anchor, onClose]);

	// Measured while rendering, and again whenever something scrolls or the window resizes
	const rect = isOpen ? anchor?.getBoundingClientRect() : null;
	if (rect == null) {
		return null;
	}
	const position: React.CSSProperties =
		align === 'start'
			? { top: rect.bottom + 4, left: rect.left }
			: { top: rect.bottom + 4, right: window.innerWidth - rect.right };
	return createPortal(
		<div
			ref={panelRef}
			style={position}
			className={cn('bg-popover shadow-pop fixed z-50 rounded-lg p-1', className)}
		>
			{children}
		</div>,
		document.body
	);
};

interface TPopoverProps {
	/** The element the panel opens under, usually the button that opened it */
	anchor: HTMLElement | null;
	isOpen: boolean;
	onClose: () => void;
	align?: 'start' | 'end';
	className?: string;
	children: React.ReactNode;
}

/** A row in a popover menu */
export const MenuItem: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = (props) => {
	const { className, ...rest } = props;
	return (
		<button
			type="button"
			className={cn(
				'text-fg hover:bg-hover [&_svg]:text-fg-3 flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4',
				className
			)}
			{...rest}
		/>
	);
};
