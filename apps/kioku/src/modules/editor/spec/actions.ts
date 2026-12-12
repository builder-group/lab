import React from 'react';
import type { TActionPress } from '@/components';
import type { TBlockAction } from './types';

/*
 * A block's own actions, such as an image's Caption, reach its parts as a DOM event on the block's element: the block
 * menu and keys send it, and the part that draws the block hears it. So the chrome needs no handle on React parts,
 * and a part needs none on the chrome.
 */

/** Sends `id` to the parts of the block drawn by `block`, answering whether one of them carried it out */
export function runBlockAction(block: Element, id: string, press?: TActionPress): boolean {
	const detail: TBlockActionDetail = { id, press };
	const event = new CustomEvent(BLOCK_ACTION_EVENT, { detail, cancelable: true });
	block.dispatchEvent(event);
	return event.defaultPrevented;
}

/**
 * Calls `onAction` with the id of each action sent to the block holding `ref`'s element, and the click or key that
 * ran it from the menu; it answers whether it carried the action out
 */
export function useBlockAction(
	ref: React.RefObject<HTMLElement | null>,
	onAction: (id: string, press?: TActionPress) => boolean
): void {
	const handlerRef = React.useRef(onAction);
	React.useEffect(() => {
		handlerRef.current = onAction;
	});
	React.useEffect(() => {
		const block = ref.current?.closest('.kk-block');
		if (block == null) {
			return;
		}
		const listener = (event: Event): void => {
			const { id, press } = (event as CustomEvent<TBlockActionDetail>).detail;
			if (event.target === block && handlerRef.current(id, press)) {
				event.preventDefault();
			}
		};
		block.addEventListener(BLOCK_ACTION_EVENT, listener);
		return () => block.removeEventListener(BLOCK_ACTION_EVENT, listener);
	}, [ref]);
}

const BLOCK_ACTION_EVENT = 'kioku-block-action';

/**
 * Hands the parts of the block drawn by `block` the element of its action `id`'s submenu, which the block menu shows
 * beside itself for an action with `panel`, or `null` once it closes. `close` closes the submenu, back to the menu.
 */
export function showBlockPanel(block: Element, panel: TBlockPanel | null, id: string): void {
	block.dispatchEvent(new CustomEvent(BLOCK_PANEL_EVENT, { detail: { id, panel } }));
}

/**
 * The submenu of the block's action `id` while the block menu shows it, which the part draws its rows into, as an
 * app block's Settings ›; `null` while it is closed
 */
export function useBlockPanel(
	ref: React.RefObject<HTMLElement | null>,
	id: string
): TBlockPanel | null {
	const [panel, setPanel] = React.useState<TBlockPanel | null>(null);
	React.useEffect(() => {
		const block = ref.current?.closest('.kk-block');
		if (block == null) {
			return;
		}
		const listener = (event: Event): void => {
			const detail = (event as CustomEvent<{ id: string; panel: TBlockPanel | null }>).detail;
			if (event.target === block && detail.id === id) {
				setPanel(detail.panel);
			}
		};
		block.addEventListener(BLOCK_PANEL_EVENT, listener);
		return () => block.removeEventListener(BLOCK_PANEL_EVENT, listener);
	}, [ref, id]);
	return panel;
}

/** A block action's submenu, which the part draws into */
export interface TBlockPanel {
	element: HTMLElement;
	/** Closes the submenu, back to the block menu's rows */
	close: () => void;
	/** Closes the block menu, as a row that acts does */
	closeMenu: () => void;
	/** Whether the keys opened it, so its first row takes the focus */
	isByKeys: boolean;
}

const BLOCK_PANEL_EVENT = 'kioku-block-panel';

interface TBlockActionDetail {
	id: string;
	press?: TActionPress;
}

/**
 * Caption, as Notion's media and links have it, the one action every block with a caption shares: its row and key in
 * the block menu, its toolbar button's hint and Settings › Shortcuts read it
 */
export const CAPTION_ACTION = {
	id: 'caption',
	label: 'Caption',
	icon: 'captions',
	keys: 'Mod-Alt-m'
} as const satisfies TBlockAction;

/**
 * Whether a key event is `keys`, in ProseMirror's notation such as `Mod-Alt-m`; letters and digits match by their key
 * cap, as ⌥ changes what they type
 */
export function isKeys(event: KeyboardEvent, keys: string, isMac: boolean): boolean {
	const parts = keys.split('-');
	const key = parts.pop() ?? '';
	const mods = new Set(parts);
	const mod = isMac ? event.metaKey : event.ctrlKey;
	if (
		mods.has('Mod') !== mod ||
		mods.has('Alt') !== event.altKey ||
		mods.has('Shift') !== event.shiftKey
	) {
		return false;
	}
	if (/^[a-z]$/i.test(key)) {
		return event.code === `Key${key.toUpperCase()}`;
	}
	return /^\d$/.test(key)
		? event.code === `Digit${key}`
		: event.key.toLowerCase() === key.toLowerCase();
}
