import type { TChange } from '@/environment';
import { baseName, pageTitle, parentPath } from '../workspace/page-file';
import { DATABASE_FILE } from '../workspace/tree';

/** Writes a plain-language summary of changes, used as the default version message */
export function describeChanges(changes: TChange[]): string {
	if (!changes.length) {
		return '';
	}
	const phrases = changes.map(describeChange);
	const unique = [...new Set(phrases)];
	const shown = unique.length > 3 ? unique.slice(0, 2) : unique;
	const rest = unique.length - shown.length;
	const sentence = rest > 0 ? `${shown.join(', ')} and ${rest} more` : joinWithAnd(shown);
	return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function describeChange(change: TChange): string {
	const verb = change.state === 'added' ? 'add' : change.state === 'deleted' ? 'remove' : 'edit';
	const folder = parentPath(change.path);
	if (change.path.endsWith(`/${DATABASE_FILE}`)) {
		return `change ${baseName(folder)} columns or views`;
	}
	if (folder.startsWith('Journal')) {
		return `${verb} journal for ${shortDate(change.path)}`;
	}
	if (folder !== '' && !change.path.endsWith('.md')) {
		return `${verb} ${change.path}`;
	}
	const title = pageTitle(change.path);
	if (folder === '' || verb === 'edit') {
		return `${verb} ${title}`;
	}
	const preposition = verb === 'add' ? 'to' : 'from';
	return `${verb} ${title} ${preposition} ${baseName(folder)}`;
}

function shortDate(path: string): string {
	const [y, m, d] = baseName(path).split('-').map(Number);
	if (y == null || m == null || d == null) {
		return baseName(path);
	}
	return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function joinWithAnd(items: string[]): string {
	if (items.length <= 1) {
		return items.join('');
	}
	return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
