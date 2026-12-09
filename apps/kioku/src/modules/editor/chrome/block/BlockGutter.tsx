import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	Button,
	DragHandle,
	DROP_LINE,
	GUTTER_BUTTON,
	GutterHint,
	PlusIcon,
	Tooltip
} from '@/components';
import { cn, keysLabel } from '@/lib';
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
			{/* What the gutter's buttons measure at the interface size, which places them, see `ViewLayout` */}
			<span
				aria-hidden
				data-gutter-probe=""
				className={cn(GUTTER_BUTTON, 'pointer-events-none invisible absolute top-0 left-0 w-0')}
			/>
			{gutter != null && drag == null && marquee == null ? (
				// Notion's square +, then its drag handle, ending 10px left of the block
				<div
					data-block-chrome=""
					className="absolute z-10 flex -translate-x-full items-center pr-2.5"
					style={{ top: gutter.top, left: gutter.left }}
				>
					<Tooltip
						content={
							<GutterHint
								lines={[
									['Click', 'to add below'],
									['Option-click', 'to add above']
								]}
							/>
						}
					>
						<Button
							variant="bare"
							size="auto"
							aria-label="Add a block below"
							className={cn(GUTTER_BUTTON, 'w-(--h-handle)')}
							onMouseDown={(e) => e.preventDefault()}
							onClick={(e) => chrome.addBlock(e.altKey)}
						>
							<PlusIcon className="size-(--icon-base) [--icon-stroke:var(--icon-stroke-row)]" />
						</Button>
					</Tooltip>
					<DragHandle
						data-block-handle=""
						label="Drag to move, click for block actions"
						menuKeys={keysLabel(BLOCK_KEYS.menu.keys)}
						onMouseDown={(e) => e.preventDefault()}
						onPointerDown={(e) => chrome.pressHandle(e.nativeEvent, e.currentTarget)}
						onContextMenu={(e) => {
							e.preventDefault();
							chrome.openMenuFromHandle(e.currentTarget);
						}}
					/>
				</div>
			) : null}
			{line != null ? (
				<div
					aria-hidden
					data-drop-line=""
					className={cn(DROP_LINE, 'absolute z-10')}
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
							// Lifted on the page's paper with a floating surface's edge, as a board's dragged card, so its text never
							// prints over the text it passes; a little see-through, so the drop line under it still shows
							// eslint-disable-next-line design/no-raw-px -- the dragged block's preview, narrower than the page column
							className="text-base-content bg-base-200 pointer-events-none fixed z-(--z-drag) line-clamp-4 max-w-[560px] rounded-(--radius-row) px-2 py-0.5 text-(length:--content-body) leading-(--content-line) whitespace-pre-wrap opacity-85 shadow-(--sh-overlay)"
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
