import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn } from '@/lib';

/**
 * Capy's 28px sidebar row: a 14px icon in the row's own colour, 13px medium label in the first muted tone. Hover
 * is a light section fill and the active row a stronger secondary fill in the text colour, so the open page stays
 * clear while the pointer rests on another row. While the window is in the background, the active fill fades like
 * macOS source lists. Renders a button unless `render` says otherwise, such as a div for rows that hold buttons
 * of their own.
 */
export const SidebarRow: React.FC<TSidebarRowProps> = (props) => {
	const { isActive = false, render, className, ...rest } = props;
	return useRender({
		defaultTagName: 'button',
		render,
		props: mergeProps<'button'>(
			{
				'data-active': isActive ? '' : undefined,
				'className': cn(
					'group/row text-muted-foreground-1 not-data-active:hover:bg-section hover:text-foreground focus-visible:outline-ring-inset flex h-7 w-full min-w-0 shrink-0 items-center gap-2 rounded px-2 text-left text-sm font-medium transition-colors duration-100 outline-none select-none',
					"[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--icon-row)",
					'data-active:bg-secondary-hover data-active:text-foreground inactive:data-active:bg-secondary/50 inactive:data-active:text-muted-foreground-1',
					className
				)
			} as React.ComponentProps<'button'>,
			rest
		)
	});
};

export type TSidebarRowProps = useRender.ComponentProps<'button'> & { isActive?: boolean };

/** A section heading in the sidebar, with an action such as New page that shows on hover */
export const SidebarSection: React.FC<TSidebarSectionProps> = (props) => {
	const { label, action, className } = props;
	return (
		<div className={cn('group/section flex h-7 shrink-0 items-center pr-1 pl-2', className)}>
			<span className="text-muted-foreground-2 flex-1 truncate text-xs font-medium">{label}</span>
			{action != null ? (
				<div className="opacity-0 transition-opacity group-hover/section:opacity-100 has-focus-visible:opacity-100">
					{action}
				</div>
			) : null}
		</div>
	);
};

export interface TSidebarSectionProps {
	label: string;
	action?: React.ReactNode;
	className?: string;
}

/**
 * A pane's edge, dragged or moved with the arrow keys to resize it between `min` and `max`, like Capy's rails. A
 * thin pill shows where it is while it has keyboard focus. `edge` is the side of the pane it sits on: the sidebar's
 * right edge, or the left edge of a panel on the right.
 */
export const ResizeRail: React.FC<TResizeRailProps> = (props) => {
	const { edge = 'right', label, width, min, max, onResize, onResizeEnd, className } = props;
	const direction = edge === 'right' ? 1 : -1;
	const clamp = (next: number): number => Math.round(Math.min(max, Math.max(min, next)));

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
		e.preventDefault();
		const startX = e.clientX;
		const target = e.currentTarget;
		target.setPointerCapture(e.pointerId);
		document.body.style.cursor = 'col-resize';
		document.body.style.userSelect = 'none';
		let last = width;
		const onMove = (move: PointerEvent): void => {
			last = clamp(width + (move.clientX - startX) * direction);
			onResize(last);
		};
		const onUp = (): void => {
			target.removeEventListener('pointermove', onMove);
			target.removeEventListener('pointerup', onUp);
			target.removeEventListener('pointercancel', onUp);
			document.body.style.cursor = '';
			document.body.style.userSelect = '';
			onResizeEnd?.(last);
		};
		target.addEventListener('pointermove', onMove);
		target.addEventListener('pointerup', onUp);
		target.addEventListener('pointercancel', onUp);
	};

	const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
			return;
		}
		e.preventDefault();
		const next = clamp(width + (e.key === 'ArrowRight' ? 16 : -16) * direction);
		onResize(next);
		onResizeEnd?.(next);
	};

	return (
		<div
			role="separator"
			tabIndex={0}
			aria-label={label}
			aria-orientation="vertical"
			aria-valuenow={width}
			aria-valuemin={min}
			aria-valuemax={max}
			onPointerDown={onPointerDown}
			onKeyDown={onKeyDown}
			className={cn(
				'absolute inset-y-0 z-10 cursor-col-resize touch-none outline-none',
				"after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:rounded-full after:content-[''] focus-visible:after:bg-(--ring)",
				edge === 'right' ? '-right-2 w-4' : 'left-0 w-2',
				className
			)}
		/>
	);
};

export interface TResizeRailProps {
	edge?: 'right' | 'left';
	/** Names what it resizes, such as "Resize sidebar" */
	label: string;
	width: number;
	min: number;
	max: number;
	onResize: (width: number) => void;
	onResizeEnd?: (width: number) => void;
	className?: string;
}
