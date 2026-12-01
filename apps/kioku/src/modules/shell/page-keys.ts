/**
 * Notion's page shortcuts that aren't app menu items: ⌘P searches as ⌘K does, ⌘⇧U opens the page's parent, ⌘⇧P
 * moves the page, or the selected blocks in the editor, and ⌘⇧R renames the page. Labels name the modifiers in macOS's order, ⇧⌘, as the app menu does. `ShellCx` reads them from
 * keydown, matched on the physical key as the menu's are, and the menus holding their actions show `label`.
 */
export const PAGE_KEYS = {
	search: { code: 'KeyP', shift: false, label: '⌘P' },
	parent: { code: 'KeyU', shift: true, label: '⇧⌘U' },
	moveTo: { code: 'KeyP', shift: true, label: '⇧⌘P' },
	rename: { code: 'KeyR', shift: true, label: '⇧⌘R' }
} as const;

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
