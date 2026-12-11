import { useEventCallback } from 'feature-react/state';
import type React from 'react';

/**
 * Scrolls the boxes in `refs` sideways as one, the table's header, rows and calculations, which are boxes of their
 * own since a sticky header can't sit inside the rows' sideways scrolling. Whichever moves, by the wheel, the keys,
 * focus going to a cell out of view or `scrollIntoView`, the others follow. Each box's `onScroll` is the returned
 * handler. A box put in place answers with a scroll event of its own, which is told apart by where it was put, so
 * the boxes never chase each other, also where one can't scroll as far as another.
 */
export function useLinkedScroll(
	refs: readonly React.RefObject<HTMLElement | null>[]
): (event: React.UIEvent<HTMLElement>) => void {
	return useEventCallback((event: React.UIEvent<HTMLElement>): void => {
		const source = event.currentTarget;
		const left = source.scrollLeft;
		if (placed.get(source) === left) {
			placed.delete(source);
			return;
		}
		placed.delete(source);
		for (const ref of refs) {
			const other = ref.current;
			if (other == null || other === source || other.scrollLeft === left) {
				continue;
			}
			const before = other.scrollLeft;
			other.scrollLeft = left;
			// Only a box that moved answers with an event
			if (other.scrollLeft !== before) {
				placed.set(other, other.scrollLeft);
			}
		}
	});
}

// Where each box was last put by another, until its answering scroll event arrives
const placed = new WeakMap<HTMLElement, number>();
