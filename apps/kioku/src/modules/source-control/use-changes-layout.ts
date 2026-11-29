import React from 'react';

/** Which of source control's sections are open and how tall Versions is, kept per device */
export interface TChangesLayout {
	isChangesOpen: boolean;
	isVersionsOpen: boolean;
	/** Versions' height at the bottom while Changes shows above it, set with the rail, `null` to fit its rows */
	versionsHeight: number | null;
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

/** A section's header and its smallest body, one row, pixels */
export const SECTION_HEADER = 28;
export const SECTION_MIN = SECTION_HEADER + 24;

/** The share of the space Versions fits its rows into until the rail sets its height */
const VERSIONS_SHARE = 0.4;

/**
 * Versions' height below Changes, like VS Code's graph: what the rail set, or without that its rows' height up to
 * `VERSIONS_SHARE` of the space. Either way each section keeps its header and a row. `available` is the two
 * sections' space and `versions` Versions' height with all its rows, in pixels.
 */
export function versionsHeight(
	space: { available: number; versions: number },
	chosen: number | null
): number {
	const { available, versions } = space;
	const wanted = chosen ?? Math.min(versions, available * VERSIONS_SHARE);
	const max = Math.max(SECTION_MIN, available - SECTION_MIN);
	return Math.round(Math.min(max, Math.max(SECTION_MIN, wanted)));
}

const KEY = 'kioku:source-control-layout';
const DEFAULT_LAYOUT: TChangesLayout = {
	isChangesOpen: true,
	isVersionsOpen: true,
	versionsHeight: null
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
			versionsHeight:
				typeof record.versionsHeight === 'number' && record.versionsHeight > 0
					? record.versionsHeight
					: DEFAULT_LAYOUT.versionsHeight
		};
	} catch {
		return DEFAULT_LAYOUT;
	}
}
