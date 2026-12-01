/** Where to open a page: in place of the current tab's page, in a new tab, or in a new tab behind the current one */
export type TOpenTarget = 'current-tab' | 'new-tab' | 'background-tab';

/** Where a click opens a page: ⌘-click opens a tab behind, ⌘⇧-click a tab in front, like Notion */
export function openTargetOf(event: Pick<MouseEvent, 'metaKey' | 'shiftKey'>): TOpenTarget {
	if (!event.metaKey) {
		return 'current-tab';
	}
	return event.shiftKey ? 'new-tab' : 'background-tab';
}
