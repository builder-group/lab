import React from 'react';

/** Which of Changes' sections are open and how tall Changes is while Versions is open too, kept per device */
export interface TChangesLayout {
	isChangesOpen: boolean;
	isVersionsOpen: boolean;
	/** Pixels, header included */
	changesHeight: number;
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

const KEY = 'kioku:changes-layout';
const DEFAULT_LAYOUT: TChangesLayout = {
	isChangesOpen: true,
	isVersionsOpen: true,
	changesHeight: 280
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
