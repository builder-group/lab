import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn } from '@/lib';

/**
 * A 28px sidebar row: 14px icon, 13px medium label in the first muted tone, a secondary fill when active. While
 * the window is in the background, the active fill fades like macOS source lists. Renders a button unless `render`
 * says otherwise, such as a div for rows that hold buttons of their own.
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
					'group/row text-muted-foreground-1 hover:bg-secondary hover:text-foreground flex h-7 w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm font-medium transition-colors duration-100 select-none',
					"[&_svg:not([class*='text-'])]:text-icon-muted [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
					'data-active:bg-secondary data-active:text-foreground inactive:data-active:bg-secondary/50 inactive:data-active:text-muted-foreground-1',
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

/** The sidebar's right edge, dragged to resize it between `min` and `max` */
export const SidebarResizeHandle: React.FC<TSidebarResizeHandleProps> = (props) => {
	const { width, min, max, onResize, onResizeEnd } = props;

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
		e.preventDefault();
		const startX = e.clientX;
		const target = e.currentTarget;
		target.setPointerCapture(e.pointerId);
		document.body.style.cursor = 'col-resize';
		let last = width;
		const onMove = (move: PointerEvent): void => {
			last = Math.round(Math.min(max, Math.max(min, width + move.clientX - startX)));
			onResize(last);
		};
		const onUp = (): void => {
			target.removeEventListener('pointermove', onMove);
			target.removeEventListener('pointerup', onUp);
			target.removeEventListener('pointercancel', onUp);
			document.body.style.cursor = '';
			onResizeEnd?.(last);
		};
		target.addEventListener('pointermove', onMove);
		target.addEventListener('pointerup', onUp);
		target.addEventListener('pointercancel', onUp);
	};

	return (
		<div
			role="separator"
			aria-orientation="vertical"
			aria-valuenow={width}
			aria-valuemin={min}
			aria-valuemax={max}
			onPointerDown={onPointerDown}
			className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize"
		/>
	);
};

export interface TSidebarResizeHandleProps {
	width: number;
	min: number;
	max: number;
	onResize: (width: number) => void;
	onResizeEnd?: (width: number) => void;
}
