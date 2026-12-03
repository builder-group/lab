import React from 'react';
import { CaptionsIcon } from '@/components';
import type { TBlockAction } from './types';

/*
 * A block's own actions, such as an image's Caption, reach its parts as a DOM event on the block's element: the block
 * menu and keys send it, and the part that draws the block hears it. So the chrome needs no handle on React parts,
 * and a part needs none on the chrome.
 */

/** Sends `id` to the parts of the block drawn by `block`, answering whether one of them carried it out */
export function runBlockAction(block: Element, id: string): boolean {
	const event = new CustomEvent<string>(BLOCK_ACTION_EVENT, { detail: id, cancelable: true });
	block.dispatchEvent(event);
	return event.defaultPrevented;
}

/**
 * Calls `onAction` with the id of each action sent to the block holding `ref`'s element; it answers whether it
 * carried the action out
 */
export function useBlockAction(
	ref: React.RefObject<HTMLElement | null>,
	onAction: (id: string) => boolean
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
			if (event.target === block && handlerRef.current((event as CustomEvent<string>).detail)) {
				event.preventDefault();
			}
		};
		block.addEventListener(BLOCK_ACTION_EVENT, listener);
		return () => block.removeEventListener(BLOCK_ACTION_EVENT, listener);
	}, [ref]);
}

const BLOCK_ACTION_EVENT = 'kioku-block-action';

/**
 * Caption, as Notion's media and links have it, the one action every block with a caption shares: its row and key in
 * the block menu, its toolbar button's hint and Settings › Shortcuts read it
 */
export const CAPTION_ACTION = {
	id: 'caption',
	label: 'Caption',
	icon: CaptionsIcon,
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
