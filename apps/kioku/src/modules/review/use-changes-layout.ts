import React from 'react';

/** Which of source control's sections are open and how tall Changes may get, kept per device */
export interface TChangesLayout {
	isChangesOpen: boolean;
	isVersionsOpen: boolean;
	/** The most Changes takes while Versions shows below it, set with the rail, `null` to fit its files */
	changesHeight: number | null;
}

export function useChangesLayout(): [TChangesLayout, (change: Partial<TChangesLayout>) => void] {
	const [layout, setLayout] = React.useState<TChangesLayout>(readLayout);
	const update = React.useCallback((change: Partial<TChangesLayout>) => {
		setLayout((current) => {
			const next = { ...current, ...change };
			try {
				localStorage.setItem(KEY, JSON.stringify(next));
			} catch {
				// Storage can be full or blocked; the layout then lasts until the window closes
			}
			return next;
		});
	}, []);
	return [layout, update];
}

/** A section's header and its smallest body, pixels */
export const SECTION_HEADER = 28;
export const SECTION_MIN = SECTION_HEADER + 48;

/** The share of the space Changes fits its files into while Versions needs the rest */
const CHANGES_SHARE = 0.6;

/**
 * Changes' height above Versions, like VS Code's views: its files' height, at most what the rail set or, without
 * that, `CHANGES_SHARE` of the space, and more while Versions needs less than the rest. `changes` and `versions` are
 * each section's height with all its rows, `available` the two sections' space, all in pixels.
 */
export function changesHeight(
	space: { available: number; changes: number; versions: number },
	chosen: number | null
): number {
	const { available, changes, versions } = space;
	const most = chosen ?? Math.max(available * CHANGES_SHARE, available - versions);
	const min = Math.min(changes, SECTION_MIN);
	const max = Math.max(min, available - SECTION_MIN);
	return Math.round(Math.min(max, Math.max(min, Math.min(changes, most))));
}

const KEY = 'kioku:source-control-layout';
const DEFAULT_LAYOUT: TChangesLayout = {
	isChangesOpen: true,
	isVersionsOpen: true,
	changesHeight: null
};

function readLayout(): TChangesLayout {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		if (typeof stored !== 'object' || stored == null) {
			return DEFAULT_LAYOUT;
		}
		const record = stored as Partial<Record<keyof TChangesLayout, unknown>>;
		return {
			isChangesOpen:
				typeof record.isChangesOpen === 'boolean'
					? record.isChangesOpen
					: DEFAULT_LAYOUT.isChangesOpen,
			isVersionsOpen:
				typeof record.isVersionsOpen === 'boolean'
					? record.isVersionsOpen
					: DEFAULT_LAYOUT.isVersionsOpen,
			changesHeight:
				typeof record.changesHeight === 'number' && record.changesHeight > 0
					? record.changesHeight
					: DEFAULT_LAYOUT.changesHeight
		};
	} catch {
		return DEFAULT_LAYOUT;
	}
}
