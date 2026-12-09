import React from 'react';
import { GripVerticalIcon } from '../display/icons';
import type { TWithIsDisabled } from '../internal';
import { cn } from '../lib';
import { Tooltip } from '../overlay/Tooltip';

/**
 * Notion's ⋮⋮ handle, 18 by 24 px at the regular interface size, that drags what it sits beside and opens its menu on a click, as a block's and a
 * table row's do, with Notion's two-line tooltip
 */
export const DragHandle: React.FC<TDragHandleProps> = (props) => {
	const {
		label = 'Drag to move, click to open menu',
		menuKeys = null,
		isDisabled,
		className,
		...rest
	} = props;
	return (
		<Tooltip
			content={
				<GutterHint
					lines={[
						['Drag', 'to move'],
						['Click', menuKeys == null ? 'to open menu' : `or ${menuKeys} to open menu`]
					]}
				/>
			}
		>
			<button
				type="button"
				disabled={isDisabled}
				aria-label={label}
				className={cn(GUTTER_BUTTON, HANDLE_WIDTH, 'cursor-grab touch-none', className)}
				{...rest}
			>
				<GripVerticalIcon className="size-(--icon-base) [--icon-stroke:var(--icon-stroke-row)]" />
			</button>
		</Tooltip>
	);
};

export type TDragHandleProps = TWithIsDisabled<React.ComponentProps<'button'>> & {
	/** Its name for screen readers, Notion's "Drag to move, click to open menu" unless given */
	label?: string;
	/** The keys that also open the menu, such as a block's ⌘/ */
	menuKeys?: string | null;
};

// Notion's gutter buttons: faint until hovered, darker while pressed, a row's height, on its 4px corners
export const GUTTER_BUTTON =
	'text-faint hover:bg-fill-hover hover:text-muted active:bg-fill-pressed flex h-(--h-handle) items-center justify-center rounded-(--radius-handle) outline-none';
// Where a dragged block, row, card or page lands, Notion's blue line between them, in the drop role
const DROP_LINE_BASE = 'bg-drop-indicator pointer-events-none rounded-full';
export const DROP_LINE = `${DROP_LINE_BASE} h-(--w-indicator)`;
// The same line down a column's edge, where a dragged column lands among the others
export const DROP_LINE_DOWN = `${DROP_LINE_BASE} w-(--w-indicator)`;
// What the pointer carries, a table's rows or a board's card: see-through, so the drop line under it shows where it lands
export const CARRIED = 'opacity-40';
// Notion's 18px drag handle, three quarters of its 24px height at every interface size
const HANDLE_WIDTH = 'w-[calc(var(--h-handle)*0.75)]';

/** Notion's two-line tooltip of a gutter button, each line a bold verb and what it does */
export const GutterHint: React.FC<{ lines: [string, string][] }> = (props) => {
	const { lines } = props;
	return (
		<span className="block text-center leading-[1.4]">
			{lines.map(([verb, rest]) => (
				<span key={verb} className="block">
					<span className="font-semibold">{verb}</span>
					<span className="text-subtle"> {rest}</span>
				</span>
			))}
		</span>
	);
};
