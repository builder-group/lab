import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { GripVerticalIcon, PlusIcon, Tooltip } from '@/components';
import { cn, keysLabel } from '@/lib';
import { GUTTER_HEIGHT } from './block-layout';
import type { BlockChromeCx } from './BlockChromeCx';
import { BLOCK_KEYS } from './BlockKeys';

/**
 * The hovered block's `+` and drag handle, the drop line while dragging blocks or files, the dragged text following the
 * pointer and the selection rectangle dragged from the margin. Placed in the editor's frame, so they scroll with the page and nothing moves when they show.
 */
export const BlockGutter: React.FC<TBlockGutterProps> = (props) => {
	const { chrome } = props;
	const gutter = useFeatureState(chrome.gutter.$gutter);
	const drag = useFeatureState(chrome.drag.$drag);
	const marquee = useFeatureState(chrome.press.$marquee);
	const fileDrop = useFeatureState(chrome.drag.$fileDrop);
	const line = drag?.line ?? fileDrop;

	return (
		<>
			{gutter != null && drag == null && marquee == null ? (
				<div
					data-block-chrome=""
					className="absolute z-10 flex items-center"
					style={{ top: gutter.top, left: gutter.left, height: GUTTER_HEIGHT }}
				>
					<Tooltip
						content={
							<Hint
								lines={[
									['Click', 'to add below'],
									['Option-click', 'to add above']
								]}
							/>
						}
					>
						<button
							type="button"
							aria-label="Add a block below"
							className={cn(GUTTER_BUTTON, 'w-6')}
							onMouseDown={(e) => e.preventDefault()}
							onClick={(e) => chrome.addBlock(e.altKey)}
						>
							<PlusIcon className="size-(--icon-base)" strokeWidth={1.75} />
						</button>
					</Tooltip>
					<Tooltip
						content={
							<Hint
								lines={[
									['Drag', 'to move'],
									['Click', `or ${keysLabel(BLOCK_KEYS.menu.keys)} to open menu`]
								]}
							/>
						}
					>
						<button
							type="button"
							aria-label="Drag to move, click for block actions"
							className={cn(GUTTER_BUTTON, HANDLE_WIDTH, 'cursor-grab')}
							onMouseDown={(e) => e.preventDefault()}
							onPointerDown={(e) => chrome.pressHandle(e.nativeEvent, e.currentTarget)}
							onContextMenu={(e) => {
								e.preventDefault();
								chrome.openMenuFromHandle(e.currentTarget);
							}}
						>
							<GripVerticalIcon className="size-(--icon-base)" strokeWidth={1.75} />
						</button>
					</Tooltip>
				</div>
			) : null}
			{line != null ? (
				<div
					aria-hidden
					data-drop-line=""
					className="bg-primary/40 pointer-events-none absolute z-10 h-(--w-indicator) rounded-full"
					style={{ top: line.top, left: line.left, width: line.width, height: line.height }}
				/>
			) : null}
			{marquee != null
				? createPortal(
						<div
							aria-hidden
							className="bg-primary/10 border-primary/30 pointer-events-none fixed z-(--z-drag) rounded-(--radius-inner) border"
							style={{
								left: Math.min(marquee.x0, marquee.x1),
								top: Math.min(marquee.y0, marquee.y1),
								width: Math.abs(marquee.x1 - marquee.x0),
								height: Math.abs(marquee.y1 - marquee.y0)
							}}
						/>,
						document.body
					)
				: null}
			{drag != null
				? createPortal(
						<div
							aria-hidden
							// eslint-disable-next-line design/no-raw-px -- the dragged block's preview, narrower than the page column
							className="text-base-content pointer-events-none fixed z-(--z-drag) line-clamp-4 max-w-[560px] text-(length:--content-body) leading-(--content-line) whitespace-pre-wrap opacity-40"
							style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY }}
						>
							{drag.text}
						</div>,
						document.body
					)
				: null}
		</>
	);
};

interface TBlockGutterProps {
	chrome: BlockChromeCx;
}

// Notion's 24px +, then its 18px drag handle, 10px left of the block, see `GUTTER_WIDTH`
const GUTTER_BUTTON =
	'text-faint hover:bg-base-content/5 hover:text-muted flex h-(--h-row-sm) items-center justify-center rounded-(--radius-handle) outline-none';
// eslint-disable-next-line design/no-raw-px -- Notion's 18px drag handle
const HANDLE_WIDTH = 'w-[18px]';

/** Notion's two-line tooltip, each line a bold verb and what it does */
const Hint: React.FC<{ lines: [string, string][] }> = (props) => {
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
