import type { Viewport } from './DiagramCanvas';

const STORAGE_KEY = 'wireframe-viewport-v1';

export function rememberViewport(diagramId: string, viewport: Viewport): void {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ diagramId, viewport: { x: viewport.x, y: viewport.y, zoom: viewport.scale }, savedAt: Date.now() })
		);
	} catch {
		// Private windows can refuse storage; the view is just framed afresh next time.
	}
}

/** Only the diagram that was last on screen gets its view back. */
export function readRememberedViewport(diagramId: string): Viewport | null {
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as {
			diagramId?: string;
			viewport?: { x?: unknown; y?: unknown; zoom?: unknown };
		} | null;
		const { x, y, zoom } = stored?.viewport ?? {};
		if (stored?.diagramId !== diagramId || typeof x !== 'number' || typeof y !== 'number' || typeof zoom !== 'number') return null;
		return { x, y, scale: zoom };
	} catch {
		return null;
	}
}
