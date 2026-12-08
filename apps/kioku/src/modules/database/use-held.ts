import { useEventCallback } from 'feature-react/state';
import React from 'react';

/**
 * `value`, or what a drop put in its place until `value` changes. A drag that commits on release, a column's width
 * or order, rows or options moved, writes a change that `value` shows only once Rust answers, a few frames later, so
 * without it the old state would show for those frames between the drop and the answer. `hold` keeps what was let
 * go of on screen from the release on; the next `value`, Rust's answer, takes over.
 */
export function useHeld<T>(value: T): [shown: T, hold: (next: T) => void] {
	const [held, setHeld] = React.useState<{ next: T; until: T } | null>(null);
	const isHeld = held != null && Object.is(held.until, value);
	if (held != null && !isHeld) {
		setHeld(null);
	}
	const hold = useEventCallback((next: T): void => setHeld({ next, until: value }));
	return [isHeld ? held.next : value, hold];
}
