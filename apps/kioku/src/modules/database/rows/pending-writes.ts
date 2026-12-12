import React from 'react';

/**
 * What a view shows ahead of its rows while it is written, such as a value set in a cell, a card moved or a card
 * added with a column's New: each shows from the change on, until the rows read after its write arrive, the rows'
 * revision `until` that `reload` answered, infinite while the write runs. Rows read before the write would show the
 * old state for the frames between, which is where a view would flicker. See `pendingAt` for those still to land.
 */
export function usePendingWrites<T extends TPendingWrite>(): TPendingWrites<T> {
	const [all, setAll] = React.useState<readonly T[]>([]);
	const show = React.useCallback(
		(item: T, replaces?: (other: T) => boolean): void =>
			setAll((list) => [...(replaces == null ? list : list.filter((o) => !replaces(o))), item]),
		[]
	);
	const settle = React.useCallback(
		(item: T, next: T | null): void =>
			setAll((list) => list.flatMap((o) => (o !== item ? [o] : next == null ? [] : [next]))),
		[]
	);
	const clear = React.useCallback((): void => setAll([]), []);
	return { all, show, settle, clear };
}

/** Those of `writes` the rows of `revision` don't show yet */
export function pendingAt<T extends TPendingWrite>(writes: readonly T[], revision: number): T[] {
	return writes.filter((write) => write.until > revision);
}

export interface TPendingWrite {
	/** The rows' revision from which on they show the write, infinite while it runs */
	until: number;
}

export interface TPendingWrites<T extends TPendingWrite> {
	/** Every write shown, landed or not, until replaced, settled away or cleared */
	all: readonly T[];
	/** Shows `item` at once, in place of those `replaces` picks */
	show: (item: T, replaces?: (other: T) => boolean) => void;
	/** Puts `next` in `item`'s place, such as with the revision its write lands at, or takes it away with `null` */
	settle: (item: T, next: T | null) => void;
	/** Takes every write away, such as once the rows show them all; while rendering, only when there are some */
	clear: () => void;
}
