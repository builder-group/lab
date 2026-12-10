import React from 'react';

/** Where a menu opens in the window, such as where a row was right-clicked, and the item it belongs to */
export interface TMenuPoint {
	x: number;
	y: number;
	owner: Element | null;
}

/**
 * The anchor of a popup at a point, `null` while it has none. The point's owner is marked with `data-context-open`
 * while the popup is open, which draws macOS's accent ring inside it, see `tokens.css`.
 */
export function usePointAnchor(
	at: TMenuPoint | null
): { getBoundingClientRect: () => DOMRect } | null {
	const owner = at?.owner ?? null;
	React.useEffect(() => {
		if (owner == null) {
			return;
		}
		owner.setAttribute('data-context-open', '');
		return () => owner.removeAttribute('data-context-open');
	}, [owner]);
	return React.useMemo(
		() => (at == null ? null : { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) }),
		[at]
	);
}
