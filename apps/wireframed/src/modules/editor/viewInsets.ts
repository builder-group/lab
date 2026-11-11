/** The canvas area a floating panel leaves clear. */

export interface ViewInsets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export const NO_INSETS: ViewInsets = { top: 0, right: 0, bottom: 0, left: 0 };

const GAP = 12;
const SMALLEST_VIEW = 120;

/** The questions panel sits on the canvas's left. */
export function panelInsets(options: { panelWidth: number; bottomChrome: number }): ViewInsets {
	return { top: GAP, right: 0, bottom: Math.max(GAP, options.bottomChrome), left: GAP + options.panelWidth + GAP };
}

export function visibleRect(width: number, height: number, insets: ViewInsets) {
	const visibleWidth = Math.max(SMALLEST_VIEW, width - insets.left - insets.right);
	const visibleHeight = Math.max(SMALLEST_VIEW, height - insets.top - insets.bottom);
	return {
		x: Math.min(insets.left, Math.max(0, width - visibleWidth)),
		y: Math.min(insets.top, Math.max(0, height - visibleHeight)),
		width: visibleWidth,
		height: visibleHeight
	};
}

export function visibleCentre(width: number, height: number, insets: ViewInsets) {
	const rect = visibleRect(width, height, insets);
	return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}
