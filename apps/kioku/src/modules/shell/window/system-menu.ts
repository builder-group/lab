import { isTypingTarget } from '@/lib';

/**
 * Keeps the system's right-click menu to where it helps, as a native app does: text being typed in or selected, with
 * its spelling, Look Up and Copy, and pictures and links. Anywhere else without a menu of Kioku's own, a right-click
 * opens none, since the web view's there offers only Reload. Returns how to stop.
 */
export function followSystemMenu(): () => void {
	// On the window, after Kioku's own menus took the right-clicks they open on
	const onContextMenu = (event: MouseEvent): void => {
		const target = event.target;
		// In development ⌥ opens the web view's, for its inspector
		const isInspecting = import.meta.env.DEV && event.altKey;
		if (isInspecting || !(target instanceof Element) || isTypingTarget(target)) {
			return;
		}
		const selection = window.getSelection();
		const isSelected =
			selection != null && !selection.isCollapsed && selection.containsNode(target, true);
		if (!isSelected && target.closest('a[href], img, video, audio') == null) {
			event.preventDefault();
		}
	};
	window.addEventListener('contextmenu', onContextMenu);
	return () => window.removeEventListener('contextmenu', onContextMenu);
}
