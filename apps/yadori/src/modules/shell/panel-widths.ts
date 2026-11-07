const STORAGE_KEY = 'yadori.panel-widths';

export const SIDEBAR_WIDTH = { initial: 224, min: 180, max: 420 };
export const RIGHT_WIDTH = { initial: 296, min: 260, max: 520 };

export interface TPanelWidths {
	sidebar: number;
	right: number;
}

function clamp(value: unknown, range: { initial: number; min: number; max: number }): number {
	return typeof value === 'number' && Number.isFinite(value) ? Math.max(range.min, Math.min(range.max, Math.round(value))) : range.initial;
}

export function clampSidebarWidth(value: number): number {
	return clamp(value, SIDEBAR_WIDTH);
}

export function clampRightWidth(value: number): number {
	return clamp(value, RIGHT_WIDTH);
}

export function readPanelWidths(): TPanelWidths {
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<TPanelWidths> | null;
		return { sidebar: clamp(stored?.sidebar, SIDEBAR_WIDTH), right: clamp(stored?.right, RIGHT_WIDTH) };
	} catch {
		return { sidebar: SIDEBAR_WIDTH.initial, right: RIGHT_WIDTH.initial };
	}
}

export function storePanelWidths(widths: TPanelWidths): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(widths));
	} catch {
		// A private window can refuse storage, and the widths simply aren't remembered
	}
}
