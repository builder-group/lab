// First-use hints, each shown once in this browser.

const SEEN_KEY = 'wireframe-hints-seen';

const HINTS = {
	'first-component-drop': 'Component added. Tap a port (the coloured dots) to start wiring. Drag components to reposition them.',
	'first-validation-run': 'Systems check complete. Issues are pinned directly on the canvas. Click a pin to jump to the problem and see how to fix it.',
	'first-save': 'Diagram saved. Your diagrams auto-save as you work. You can also access them from the dashboard anytime.',
	'first-port-click': "Port selected. Now click another compatible port to create a wire. Ports glow when they're compatible.",
	'first-right-click': 'Context menu. Right-click components and wires for quick actions like duplicate, delete, lock, and more.',
	'first-custom-component-classified': "Reuse this in other diagrams? Save it to your components and it's in the palette of every diagram you open.",
	'first-bom-open': 'Bill of materials. This lists every component in your diagram. Export to CSV for easy ordering from suppliers.'
};

export type HintId = keyof typeof HINTS;

const TOUCH_HINTS: Partial<Record<HintId, string>> = {
	'first-port-click': "Port selected. Now tap another compatible port to create a wire. Ports glow when they're compatible."
};

const isTouchOnly = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;

function seenHints(): Set<string> {
	try {
		return new Set(JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
	} catch {
		return new Set();
	}
}

/** The hint's text the first time it's asked for, and null after that. */
export function firstUseHint(id: HintId): string | null {
	const seen = seenHints();
	if (seen.has(id)) return null;
	seen.add(id);
	try {
		window.localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
	} catch {
		// Shown again next visit if it can't be stored.
	}
	return (isTouchOnly() && TOUCH_HINTS[id]) || HINTS[id];
}
