import React from 'react';
import { EllipsisIcon, PencilIcon, Toolbar, ToolbarButton } from '@/components';
import { cn } from '@/lib';
import { useIsViewReadOnly } from '../../read-only';

/**
 * What a row shown as a card or a list line offers under the pointer, as Notion's: the pencil, which turns its title
 * into a field in place, and on a card ⋯, the menu its right-click opens. A card has them 8px from its top right
 * corner, a list's line after its title. They show while the pointer is on the `group/card` around them, while one of
 * them has the focus, and while the menu is open.
 */
export const CardTools: React.FC<TCardToolsProps> = (props) => {
	const { place, onRename, onMenu } = props;
	if (useIsViewReadOnly()) {
		return null;
	}
	return (
		<Toolbar
			variant="card"
			aria-label="Card tools"
			// Their own presses, so the card neither opens nor starts a drag
			onPointerDown={(e) => {
				e.stopPropagation();
				keepPress(e.currentTarget);
			}}
			onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => e.stopPropagation()}
			className={cn(
				'opacity-0 transition-opacity group-hover/card:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100',
				place === 'corner' ? 'absolute top-2 right-2' : 'shrink-0'
			)}
		>
			<ToolbarButton label="Rename" onClick={onRename}>
				<PencilIcon />
			</ToolbarButton>
			{onMenu != null ? (
				<ToolbarButton
					label="More"
					onClick={(e) => {
						const at = e.currentTarget.getBoundingClientRect();
						onMenu(at.left, at.bottom, e.currentTarget);
					}}
				>
					<EllipsisIcon />
				</ToolbarButton>
			) : null}
		</Toolbar>
	);
};

// Keeps a press on `tools` off the card when it slips off them before its release, which clicks what both are in
function keepPress(tools: Element): void {
	const onClick = (event: MouseEvent): void => {
		if (!(event.target instanceof Node && tools.contains(event.target))) {
			event.stopPropagation();
		}
	};
	window.addEventListener('click', onClick, true);
	// Its click comes right after its release
	const onRelease = (): void => {
		setTimeout(() => window.removeEventListener('click', onClick, true));
	};
	window.addEventListener('pointerup', onRelease, { capture: true, once: true });
}

interface TCardToolsProps {
	/** In a card's corner, or in a list's line */
	place: 'corner' | 'line';
	/** Shows the title as a field */
	onRename: () => void;
	/** Opens the row's menu at a point in the window, `owner` the ⋯ whose second press closes it */
	onMenu?: (x: number, y: number, owner: Element) => void;
}
