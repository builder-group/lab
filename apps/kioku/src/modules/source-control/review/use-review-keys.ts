import React from 'react';
import { isTypingTarget } from '@/lib';

/**
 * ⌘⌫ discards a review's change, or with a change focused, that change. Ignored while typing, where ⌘⌫ deletes to
 * the line's start.
 */
export function useReviewKeys(onDiscard: (changes: number[] | null) => void): void {
	const handlerRef = React.useRef(onDiscard);
	React.useEffect(() => {
		handlerRef.current = onDiscard;
	});
	React.useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if (!isDiscardKey(e) || e.defaultPrevented || isTypingTarget(e.target)) {
				return;
			}
			e.preventDefault();
			handlerRef.current(focusedChanges());
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);
}

/** ⌘⌫, see `useReviewKeys` */
function isDiscardKey(e: KeyboardEvent): boolean {
	return e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey && e.key === 'Backspace';
}

/** The changes of the focused section in a rendered diff, see `RenderedDiff` */
function focusedChanges(): number[] | null {
	const section = document.activeElement?.closest<HTMLElement>('[data-changes]');
	const value = section?.dataset['changes'];
	return value == null || value === '' ? null : value.split(' ').map(Number);
}
