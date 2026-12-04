import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { OVERLAY_LABEL, OVERLAY_ROW, OVERLAY_SURFACE } from '@/components/overlay';
import { cn } from '@/lib';
import type { PasteMenuCx } from './PasteMenuCx';
import { placeAtLine } from './placement';

/**
 * The "Paste as" popup under a pasted link, Notion's: Mention highlighted first, then URL, Bookmark and Embed. Keys
 * come from the editor, which keeps focus, so a click on a row doesn't take it.
 */
export const PasteMenu: React.FC<TPasteMenuProps> = (props) => {
	const { menu: cx } = props;
	const menu = useFeatureState(cx.$menu);
	const isOpen = menu != null;

	React.useEffect(() => {
		if (!isOpen) {
			return;
		}
		const onMove = (): void => cx.reposition();
		window.addEventListener('scroll', onMove, true);
		window.addEventListener('resize', onMove);
		return () => {
			window.removeEventListener('scroll', onMove, true);
			window.removeEventListener('resize', onMove);
		};
	}, [cx, isOpen]);

	if (menu == null) {
		return null;
	}
	const place = placeAtLine(menu, menu.bounds, {
		width: WIDTH,
		maxHeight: Number.POSITIVE_INFINITY,
		minBelow: 160,
		gap: 6
	});
	const position = place.isAbove
		? { left: place.left, bottom: window.innerHeight - place.edge }
		: { left: place.left, top: place.edge };

	return createPortal(
		<div
			data-block-chrome=""
			data-paste-menu=""
			className={cn(
				OVERLAY_SURFACE,
				'animate-popover-in fixed z-(--z-popup) flex flex-col p-1',
				place.isAbove ? 'origin-bottom-left' : 'origin-top-left'
			)}
			style={{ ...position, width: WIDTH }}
			onPointerDown={(event) => event.preventDefault()}
		>
			<div className={cn(OVERLAY_LABEL, 'h-(--h-row-sm)')}>Paste as</div>
			<div role="listbox" aria-label="Paste as">
				{menu.rows.map((row, index) => (
					<div
						key={row.id}
						role="option"
						aria-selected={index === menu.index}
						data-highlighted={index === menu.index ? '' : undefined}
						className={cn(OVERLAY_ROW, 'h-(--h-row)')}
						onPointerMove={() => cx.highlight(index)}
						onClick={() => cx.pick(index)}
					>
						<row.icon className="size-(--icon-base)" strokeWidth={1.75} />
						<span className="min-w-0 flex-1 truncate">{row.label}</span>
					</div>
				))}
			</div>
		</div>,
		document.body
	);
};

interface TPasteMenuProps {
	menu: PasteMenuCx;
}

const WIDTH = 220;
