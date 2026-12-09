import type { Change } from 'diff';

/**
 * Whether at least `share` of the longer text stays in `words`, its word diff, about half by default: then the two
 * are one line or block edited, and marking the words inside it helps. The line diff and the page's marks ask it alike.
 */
export function isMostlyKept(
	words: Change[],
	before: string,
	after: string,
	share = 0.45
): boolean {
	const kept = words
		.filter((w) => !w.added && !w.removed)
		.reduce((sum, w) => sum + w.value.trim().length, 0);
	return kept > 0 && kept >= Math.max(before.trim().length, after.trim().length) * share;
}
