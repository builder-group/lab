import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { ChevronRightIcon } from '../display/icons';
import type { TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A sidebar row, macOS's source list at its default size: 32px, a label in the label color at 13/400 and an 18px icon
 * at SF Regular's weight, rounded inside the sidebar's inset. The open page's row takes macOS's sidebar selection, half
 * as strong while the window is in the background, and its label turns semibold, as macOS 27 draws it. Beyond macOS,
 * the pointer's row takes a light hover, half the selection, so it never reads as a second selection beside the
 * open one, and a pressed row the selection it is about to take, as every list of Kioku's and Notion's answers the
 * pointer. Each fill leaves 1px clear above and below inside the 32px row, so a hovered row never runs into the selected
 * one. A row whose child is the open one, `isCurrentWithin`, such as a section whose page is open below it, draws no
 * fill at all, hovered or not, so the set shows one current row and one hover. A label that runs out of room fades over
 * its end, `label-fade` on a `flex-1` span, as a window tab's does. Renders a button unless `render` says otherwise, such
 * as a tree's item for rows that hold buttons of their own.
 */
export const SidebarRow: React.FC<TSidebarRowProps> = (props) => {
	const {
		isCurrent = false,
		isCurrentWithin = false,
		isDisabled,
		render,
		className,
		...rest
	} = props;
	return useRender({
		defaultTagName: 'button',
		render,
		props: mergeProps<'button'>(
			{
				'data-slot': 'sidebar-row',
				'data-current': isCurrent ? '' : undefined,
				'data-current-within': isCurrentWithin && !isCurrent ? '' : undefined,
				'disabled': isDisabled,
				'className': cn(SIDEBAR_ROW, className)
			} as React.ComponentProps<'button'>,
			rest
		)
	});
};

export type TSidebarRowProps = TWithIsDisabled<useRender.ComponentProps<'button'>> & {
	/** The open one, such as the open page's row */
	isCurrent?: boolean;
	/** A row it holds is the open one, such as a database's view or a section's part */
	isCurrentWithin?: boolean;
};

const SIDEBAR_ROW = cn(
	'group/row text-base-content focus-visible:outline-ring-inset control-small flex h-(--row-h) w-full min-w-0 shrink-0 items-center gap-(--row-gap) rounded-(--radius-sidebar-row) border-y border-transparent bg-clip-padding px-2 text-left text-(length:--row-text) leading-(--row-leading) font-normal transition-colors duration-100 outline-none select-none',
	'not-data-current:not-data-current-within:hover:bg-fill-sidebar-hover not-data-current:active:bg-fill-sidebar-selected data-current:bg-fill-sidebar-selected data-current:font-semibold',
	"[--icon-stroke:var(--icon-stroke-row)] [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--row-icon)"
);

/**
 * A row of the sidebar's tree, a `SidebarRow` indented by its `depth`: a leading slot with its icon, which turns into
 * the disclosure triangle under the pointer when the row holds more, as Notion's; its label; a quiet `status` at its
 * end, such as a dot; and `actions` that take the status's place under the pointer or while one of their menus is
 * open. `expandLabel` names the triangle, such as "Show pages inside". It is a tree's item, not a button, since it holds
 * buttons of its own; `render` gives it the tree's keys and state, such as its roving tab index.
 */
export const TreeRow: React.FC<TTreeRowProps> = (props) => {
	const {
		render = TREE_ITEM,
		depth = 0,
		icon,
		isExpanded,
		onExpandedChange,
		expandLabel,
		status,
		actions,
		style,
		className,
		children,
		...rest
	} = props;
	const isExpandable = onExpandedChange != null;
	return (
		<SidebarRow
			{...rest}
			render={render}
			style={{ paddingLeft: `calc(${String(depth)} * var(--tree-indent) + 8px)`, ...style }}
			className={cn('pr-1', className)}
		>
			<span className="relative -ml-0.5 flex size-5 shrink-0 items-center justify-center">
				<span
					className={cn(
						'flex items-center justify-center',
						isExpandable && 'group-hover/row:opacity-0'
					)}
				>
					{icon}
				</span>
				{isExpandable ? (
					<button
						type="button"
						tabIndex={-1}
						aria-label={expandLabel}
						onClick={(event) => {
							event.stopPropagation();
							onExpandedChange(isExpanded !== true);
						}}
						// The disclosure's glyph recipe, on a row's small control's plate and corner, as the row's ⋯ and +
						className="glyph-disclosure hover:bg-fill-hover absolute inset-0 hidden items-center justify-center rounded [--icon-stroke:var(--control-glyph-stroke)] group-hover/row:flex"
					>
						<ChevronRightIcon
							className={cn(
								'ease-out-quint size-(--control-glyph) text-(--control-glyph-color) transition-transform duration-150 motion-reduce:transition-none',
								isExpanded === true && 'rotate-90'
							)}
						/>
					</button>
				) : null}
			</span>
			{children}
			{status != null ? (
				<span className="flex shrink-0 items-center group-hover/row:hidden group-has-[[data-popup-open]]/row:hidden">
					{status}
				</span>
			) : null}
			{actions != null ? (
				<div
					className="hidden items-center group-hover/row:flex group-has-[[data-popup-open]]/row:flex"
					onClick={(event) => event.stopPropagation()}
				>
					{actions}
				</div>
			) : null}
		</SidebarRow>
	);
};

const TREE_ITEM = <div role="treeitem" tabIndex={-1} />;

export type TTreeRowProps = Omit<TSidebarRowProps, 'children'> & {
	/** How deep the row is in the tree, 0 for the top */
	depth?: number;
	icon: React.ReactNode;
	isExpanded?: boolean;
	/** Given for a row that holds more, which shows the disclosure triangle */
	onExpandedChange?: (isExpanded: boolean) => void;
	expandLabel?: string;
	/** At the row's end until the pointer is over it, such as a dot for what waits */
	status?: React.ReactNode;
	/** At the row's end under the pointer, such as its ⋯ and + */
	actions?: React.ReactNode;
	children: React.ReactNode;
};

/**
 * A section heading in the sidebar, macOS's: 11/14 semibold in the secondary tone at the bottom of a 32px band, with an
 * action such as New page that shows on hover. With `onToggle`, a click on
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
				'group/section control-small flex h-(--sidebar-section-header) shrink-0 items-end pr-1 pl-2',
				className
			)}
		>
			{onToggle != null ? (
				<button
					type="button"
					aria-expanded={isOpen}
					onClick={() => onToggle(!isOpen)}
					className="text-subtle hover:text-base-content focus-visible:outline-ring-inset -ml-1 flex min-w-0 items-center gap-1.5 rounded px-1 pb-0.5 text-xs font-semibold transition-colors duration-100 outline-none select-none"
				>
					{heading}
					<ChevronRightIcon
						aria-hidden
						className={cn(
							'ease-out-quint size-(--icon-xs) shrink-0 transition-[transform,opacity] duration-150 motion-reduce:transition-opacity',
							isOpen ? 'rotate-90 opacity-0 group-hover/section:opacity-100' : 'opacity-100'
						)}
					/>
				</button>
			) : (
				<span className="text-subtle flex min-w-0 items-center gap-1.5 pb-0.5 text-xs font-semibold">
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
				<span className="text-faint flex h-(--control-h) items-center px-1 text-xs tabular-nums select-none">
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
				"absolute z-10 touch-none outline-none after:absolute after:rounded-full after:transition-colors after:duration-100 after:content-['']",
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
