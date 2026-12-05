import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn } from '@/lib';
import { ChevronRightIcon } from '../display/icons';

/**
 * A 28px sidebar row: a 14px icon in the row's own color, 13px medium label in the first muted tone. Hover
 * is a light section fill and the active row a stronger secondary fill in the text color, so the open page stays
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
					'group/row text-muted not-data-active:hover:bg-base-content/5 hover:text-base-content focus-visible:outline-ring-inset flex h-(--h-row) w-full min-w-0 shrink-0 items-center gap-2 rounded px-2 text-left text-sm font-medium transition-colors duration-100 outline-none select-none',
					"[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--icon-row)",
					'data-active:bg-base-content/8 data-active:text-base-content inactive:data-active:bg-base-content/4 inactive:data-active:text-muted',
					className
				)
			} as React.ComponentProps<'button'>,
			rest
		)
	});
};

export type TSidebarRowProps = useRender.ComponentProps<'button'> & { isActive?: boolean };

/**
 * A section heading in the sidebar, with an action such as New page that shows on hover. With `onToggle`, a click on
 * the heading folds the section, as Notion's Private does, a chevron after the label showing on hover and while
 * folded. The label sits on the left and what describes the section on the right: `count` in a lighter tone, such as
 * how many files Changes holds, or a `badge`, which always shows, after the hover action.
 */
export const SidebarSection: React.FC<TSidebarSectionProps> = (props) => {
	const { label, count, action, badge, isOpen = true, onToggle, className } = props;
	const heading = <span className="truncate">{label}</span>;
	return (
		<div
			className={cn(
				'group/section flex h-(--sidebar-section-header) shrink-0 items-center pr-1 pl-2',
				className
			)}
		>
			{onToggle != null ? (
				<button
					type="button"
					aria-expanded={isOpen}
					onClick={() => onToggle(!isOpen)}
					className="text-subtle hover:text-base-content focus-visible:outline-ring-inset -ml-1 flex h-(--h-row-sm) min-w-0 items-center gap-1.5 rounded px-1 text-xs font-medium transition-colors duration-100 outline-none select-none"
				>
					{heading}
					<ChevronRightIcon
						aria-hidden
						className={cn(
							'ease-out-quint size-(--icon-xs) shrink-0 transition-[transform,opacity] duration-150',
							isOpen ? 'rotate-90 opacity-0 group-hover/section:opacity-100' : 'opacity-100'
						)}
					/>
				</button>
			) : (
				<span className="text-subtle flex min-w-0 items-center gap-1.5 text-xs font-medium">
					{heading}
				</span>
			)}
			<span className="flex-1" />
			{action != null ? (
				<div className="opacity-0 transition-opacity group-hover/section:opacity-100 has-focus-visible:opacity-100">
					{action}
				</div>
			) : null}
			{count != null && count > 0 ? (
				<span className="text-faint flex h-(--h-row-sm) items-center px-1 text-xs tabular-nums select-none">
					{count}
				</span>
			) : null}
			{badge}
		</div>
	);
};

export interface TSidebarSectionProps {
	label: string;
	count?: number;
	action?: React.ReactNode;
	/** On the right, always shown, such as how the backup stands */
	badge?: React.ReactNode;
	/** Whether the section shows its rows, with `onToggle` */
	isOpen?: boolean;
	onToggle?: (isOpen: boolean) => void;
	className?: string;
}

/**
 * A pane's edge, dragged or moved with the arrow keys to resize it between `min` and `max`. It is
 * unseen until the pointer rests on it, as in Notion and VS Code: then, and while it is dragged or has keyboard
 * focus, a thin line shows where it is, while its band stays wider than the line to grab. `edge` is the side of the
 * pane it sits on: the sidebar's right edge, the left edge of a panel on the right, or the bottom or top edge of a
 * section beside another.
 */
export const ResizeRail: React.FC<TResizeRailProps> = (props) => {
	const { edge = 'right', label, size, min, max, onResize, onResizeEnd, className } = props;
	const isVertical = edge === 'bottom' || edge === 'top';
	const direction = edge === 'left' || edge === 'top' ? -1 : 1;
	const clamp = (next: number): number => Math.round(Math.min(max, Math.max(min, next)));

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
		e.preventDefault();
		const start = isVertical ? e.clientY : e.clientX;
		const target = e.currentTarget;
		target.setPointerCapture(e.pointerId);
		document.body.style.cursor = isVertical ? 'row-resize' : 'col-resize';
		document.body.style.userSelect = 'none';
		let last = size;
		const onMove = (move: PointerEvent): void => {
			last = clamp(size + ((isVertical ? move.clientY : move.clientX) - start) * direction);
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
		const [less, more] = isVertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
		if (e.key !== less && e.key !== more) {
			return;
		}
		e.preventDefault();
		const next = clamp(size + (e.key === more ? 16 : -16) * direction);
		onResize(next);
		onResizeEnd?.(next);
	};

	return (
		<div
			role="separator"
			tabIndex={0}
			aria-label={label}
			aria-orientation={isVertical ? 'horizontal' : 'vertical'}
			aria-valuenow={size}
			aria-valuemin={min}
			aria-valuemax={max}
			onPointerDown={onPointerDown}
			onKeyDown={onKeyDown}
			className={cn(
				"absolute z-10 touch-none outline-none after:absolute after:rounded-full after:transition-colors after:duration-150 after:content-['']",
				// A short delay keeps the line from flickering as the pointer crosses the edge on its way elsewhere
				'hover:after:bg-faint active:after:bg-subtle hover:after:delay-150 focus-visible:after:bg-(--primary) active:after:delay-0',
				isVertical
					? 'inset-x-0 h-3 cursor-row-resize after:inset-x-0 after:top-1/2 after:h-0.5 after:-translate-y-1/2'
					: 'inset-y-0 cursor-col-resize after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2',
				edge === 'bottom' && '-bottom-1.5',
				edge === 'top' && '-top-1.5',
				edge === 'right' && '-right-2 w-4',
				edge === 'left' && 'left-0 w-2',
				className
			)}
		/>
	);
};

export interface TResizeRailProps {
	edge?: 'right' | 'left' | 'bottom' | 'top';
	/** Names what it resizes, such as "Resize sidebar" */
	label: string;
	/** The pane's width, or its height for a bottom edge */
	size: number;
	min: number;
	max: number;
	onResize: (size: number) => void;
	onResizeEnd?: (size: number) => void;
	className?: string;
}
