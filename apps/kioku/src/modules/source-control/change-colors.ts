/** What happened to a block or a file, as a review marks it: only added, only removed, or changed */
export type TChangeKind = 'add' | 'del' | 'change';

/*
 * One color for each thing that can happen, the same in every review, history and version and in the Changes list's
 * letters, as VS Code's gutter and its list mark them: green for what was added, as new words are highlighted and the
 * Markdown view's added lines, red for what was removed, as removed words and lines, and blue for what changed. Who made
 * a change is its avatar's to say, in the header and in Changes, never a color of its marks.
 */

/** Words added, highlighted as a suggestion in a shared document is */
export const ADDED_WORDS =
	'bg-success/20 dark:bg-success/32 rounded-(--radius-inline) no-underline box-decoration-clone';

/** Words removed, struck through */
export const REMOVED_WORDS = 'text-error-ink decoration-error-ink/70 line-through';

/** A changed section's bar in the page's margin, its `::before` */
export const CHANGE_BAR: Record<TChangeKind, string> = {
	add: 'before:bg-success',
	del: 'before:bg-error',
	change: 'before:bg-info'
};

/** The same colors as text, such as a file's status letter, their `-ink` roles, which read on the page and the sidebar */
export const CHANGE_INK: Record<TChangeKind, string> = {
	add: 'text-success-ink',
	del: 'text-error-ink',
	change: 'text-info-ink'
};
