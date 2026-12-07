import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { ListRow, PopoverLabel, PopupSurface } from '@/components';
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

	return (
		<PopupSurface
			placement="fixed"
			origin={place.isAbove ? 'bottom' : 'top'}
			isKeepingFocus
			data-block-chrome=""
			data-paste-menu=""
			className="flex flex-col p-1"
			style={{ ...position, width: WIDTH }}
		>
			<PopoverLabel className="h-(--h-row-sm)">Paste as</PopoverLabel>
			<div role="listbox" aria-label="Paste as">
				{menu.rows.map((row, index) => (
					<ListRow
						key={row.id}
						aria-selected={index === menu.index}
						data-highlighted={index === menu.index ? '' : undefined}
						onPointerMove={() => cx.highlight(index)}
						onClick={() => cx.pick(index)}
					>
						<row.icon className="size-(--icon-base) [--icon-stroke:var(--icon-stroke-row)]" />
						<span className="min-w-0 flex-1 truncate">{row.label}</span>
					</ListRow>
				))}
			</div>
		</PopupSurface>
	);
};

interface TPasteMenuProps {
	menu: PasteMenuCx;
}

const WIDTH = 220;
