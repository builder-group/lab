import { keysLabel, modKeys } from '@/lib';

/**
 * Notion's page shortcuts that aren't app menu items: ⌘P searches as ⌘K does, ⇧⌘U opens the page's parent, ⇧⌘P
 * moves the page, or the selected blocks in the editor, and ⇧⌘R renames the page. `ShellCx` reads them from keydown,
 * matched on the physical key as the menu's are, the menus holding their actions show `label`, and Settings lists
 * them by `name`.
 */
export const PAGE_KEYS = {
	search: pageKey('Search', 'KeyP', false),
	parent: pageKey('Open the parent page', 'KeyU', true),
	moveTo: pageKey('Move to…', 'KeyP', true),
	rename: pageKey('Rename', 'KeyR', true)
} as const;

function pageKey(
	name: string,
	code: string,
	shift: boolean
): { name: string; code: string; shift: boolean; label: string } {
	return { name, code, shift, label: keysLabel(modKeys(code, shift)) };
}

export type TPageKey = keyof typeof PAGE_KEYS;

/** The page shortcut `e` presses, `null` for another key */
export function pageKeyOf(
	e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'code'>
): TPageKey | null {
	if (!e.metaKey || e.ctrlKey || e.altKey) {
		return null;
	}
	const found = (Object.keys(PAGE_KEYS) as TPageKey[]).find(
		(key) => PAGE_KEYS[key].code === e.code && PAGE_KEYS[key].shift === e.shiftKey
	);
	return found ?? null;
}
