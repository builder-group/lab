import type React from 'react';

/** Where to open a page: in place of the current tab's page, in a new tab, or in a new tab behind the current one */
export type TOpenTarget = 'current-tab' | 'new-tab' | 'background-tab';

/** A click or a middle click that opens a page, or the key that stands for one */
export type TOpenPress = Pick<MouseEvent, 'metaKey' | 'shiftKey'> &
	Partial<Pick<MouseEvent, 'button'>>;

/**
 * Where a press opens a page: ⌘-click and a middle click open a tab behind, with ⇧ a tab in front, like Notion, and
 * without a press, as from a key alone, it opens in this tab
 */
export function openTargetOf(press: TOpenPress | undefined): TOpenTarget {
	if (press == null || (!press.metaKey && press.button !== 1)) {
		return 'current-tab';
	}
	return press.shiftKey ? 'new-tab' : 'background-tab';
}

/**
 * The props of a control that opens a page, `open` told the press and so where, see `openTargetOf`. `readAhead`, such
 * as `WorkspaceCx.readAhead` of the page, runs as a button goes down, so the page it opens shows as the click lands.
 */
export function opensPage(
	open: (target: TOpenTarget, press: React.MouseEvent) => void,
	readAhead?: () => void
): {
	onClick: (event: React.MouseEvent) => void;
	onAuxClick: (event: React.MouseEvent) => void;
	onPointerDown?: (event: React.PointerEvent) => void;
} {
	return {
		...(readAhead != null ? { onPointerDown: () => readAhead() } : {}),
		onClick: (event) => open(openTargetOf(event), event),
		onAuxClick: (event) => {
			if (event.button === 1) {
				open(openTargetOf(event), event);
			}
		}
	};
}
