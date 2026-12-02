import { diffLines } from 'diff';

/** A replacement of `from` to `to` in the old text by `insert`, as CodeMirror's `ChangeSpec` takes it */
export interface TTextChange {
	from: number;
	to: number;
	insert: string;
}

/**
 * The changes that turn `before` into `after`, line by line, with offsets into `before`. Lines both share stay out
 * of them, so a selection mapped through the changes stays where it was unless its own line changed. The common
 * start and end are cut first, so a long page with one changed paragraph diffs only that paragraph.
 */
export function textChanges(before: string, after: string): TTextChange[] {
	if (before === after) {
		return [];
	}
	const start = commonStart(before, after);
	const end = commonEnd(before, after, start);
	const oldMiddle = before.slice(start, before.length - end);
	const newMiddle = after.slice(start, after.length - end);
	if (oldMiddle === '' || newMiddle === '') {
		return [{ from: start, to: start + oldMiddle.length, insert: newMiddle }];
	}

	const changes: TTextChange[] = [];
	let pos = start;
	for (const part of diffLines(oldMiddle, newMiddle)) {
		const last = changes.at(-1);
		const isJoined = last != null && last.to === pos;
		if (part.removed) {
			if (isJoined) {
				last.to += part.value.length;
			} else {
				changes.push({ from: pos, to: pos + part.value.length, insert: '' });
			}
			pos += part.value.length;
		} else if (part.added) {
			if (isJoined) {
				last.insert += part.value;
			} else {
				changes.push({ from: pos, to: pos, insert: part.value });
			}
		} else {
			pos += part.value.length;
		}
	}
	return changes;
}

// The cut ends on a line break, so the line diff sees whole lines
function commonStart(a: string, b: string): number {
	const max = Math.min(a.length, b.length);
	let i = 0;
	while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) {
		i++;
	}
	return i === 0 ? 0 : a.lastIndexOf('\n', i - 1) + 1;
}

function commonEnd(a: string, b: string, start: number): number {
	const max = Math.min(a.length, b.length) - start;
	let i = 0;
	while (i < max && a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)) {
		i++;
	}
	// Back to just after a line break within the shared end, or nothing of it
	const shared = a.slice(a.length - i);
	const lineStart = shared.indexOf('\n');
	return lineStart === -1 ? 0 : i - lineStart - 1;
}
