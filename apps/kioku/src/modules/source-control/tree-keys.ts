import type React from 'react';

/**
 * VS Code's keys in a tree of rows: ↑ and ↓ move between rows, → expands a row and then moves into it, ← folds it
 * and then moves to its parent, Home and End go to the ends, and Enter is the row's own click. A row is a focusable
 * element marked `data-tree-row`, with its depth in `data-level` and, when it folds, `aria-expanded` on it or on the
 * tree item it heads. Put it on the tree's `onKeyDown`.
 */
export function onTreeKeyDown(e: React.KeyboardEvent<HTMLElement>): void {
	const row =
		e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-tree-row]') : null;
	if (row == null || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) {
		return;
	}
	const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-tree-row]')];
	const at = rows.indexOf(row);
	const level = Number(row.dataset['level'] ?? 0);
	// On the row, or on the tree item it heads, as in Changes' folders
	const expanded =
		row.getAttribute('aria-expanded') ??
		row.closest('[role="treeitem"]')?.getAttribute('aria-expanded') ??
		null;
	let next: HTMLElement | undefined;
	switch (e.key) {
		case 'ArrowDown':
			next = rows[at + 1];
			break;
		case 'ArrowUp':
			next = rows[at - 1];
			break;
		case 'Home':
			next = rows[0];
			break;
		case 'End':
			next = rows.at(-1);
			break;
		case 'ArrowRight':
			if (expanded === 'false') {
				row.click();
			} else if (expanded === 'true') {
				next = rows[at + 1];
			}
			break;
		case 'ArrowLeft':
			if (expanded === 'true') {
				row.click();
			} else {
				next = rows
					.slice(0, at)
					.reverse()
					.find((r) => Number(r.dataset['level'] ?? 0) < level);
			}
			break;
		default:
			return;
	}
	e.preventDefault();
	next?.focus();
}
