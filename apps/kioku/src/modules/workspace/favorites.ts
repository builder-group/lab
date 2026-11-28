import { isMap, isScalar, isSeq, parseDocument, type Document } from 'yaml';

/*
 * The `favorites:` list in kioku.yaml: pages by file path and databases by folder, in the order the sidebar
 * shows them. Edits keep the file's other keys and comments, like the edits of database.yaml.
 */

export function readFavorites(text: string): string[] {
	const favorites = parseDocument(text).toJS() as { favorites?: unknown } | null;
	const list = favorites?.favorites;
	return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

/** Adds `path` at the end of `favorites:`, or removes it; the key goes when its list is empty */
export function withFavorite(text: string, path: string, isFavorite: boolean): string {
	return edit(text, (doc) => {
		const list = readFavorites(text).filter((p) => p !== path);
		setFavorites(doc, isFavorite ? [...list, path] : list);
	});
}

/** Follows a rename or move of a page or folder, also for favourites inside a moved folder */
export function withFavoritesRenamed(text: string, from: string, to: string): string {
	const list = readFavorites(text);
	const next = list.map((p) =>
		p === from ? to : p.startsWith(`${from}/`) ? `${to}${p.slice(from.length)}` : p
	);
	if (next.every((p, i) => p === list[i])) {
		return text;
	}
	return edit(text, (doc) => setFavorites(doc, next));
}

/** Sets `journal.daily` or `journal.weekly`, the folder or database Today or the weekly review opens pages in */
export function withJournal(text: string, kind: 'daily' | 'weekly', folder: string): string {
	return edit(text, (doc) => doc.setIn(['journal', kind], folder));
}

function setFavorites(doc: Document, list: string[]): void {
	if (!list.length) {
		const map = isMap(doc.contents) ? doc.contents : null;
		const index = map?.items.findIndex((p) => isScalar(p.key) && p.key.value === 'favorites') ?? -1;
		const removed = map?.items[index]?.key;
		const next = map?.items[index + 1]?.key;
		// A comment above the list stays, above the next key or the file's end
		if (isScalar(removed) && removed.commentBefore != null) {
			if (isScalar(next)) {
				next.commentBefore = removed.commentBefore;
			} else {
				doc.comment = removed.commentBefore;
			}
		}
		doc.delete('favorites');
		return;
	}
	const current = doc.get('favorites', true);
	if (isSeq(current)) {
		// Keeps comments on the list itself
		current.items = list.map((p) => doc.createNode(p));
		return;
	}
	doc.set('favorites', doc.createNode(list));
}

function edit(text: string, change: (doc: Document) => void): string {
	const doc = parseDocument(text);
	if (
		doc.errors.length ||
		(doc.contents != null && !isMap(doc.contents) && !isScalar(doc.contents))
	) {
		// Never rewrite a file that doesn't parse: the person or an agent is mid-edit
		throw new Error('kioku.yaml has a syntax error, so it was not changed');
	}
	if (isScalar(doc.contents) && doc.contents.value != null) {
		throw new Error('kioku.yaml has no settings in it, so it was not changed');
	}
	change(doc);
	if (isMap(doc.contents) && !doc.contents.items.length) {
		// Without settings left, only comments stay, rather than YAML's `{}`
		const comments = [doc.commentBefore, doc.contents.commentBefore, doc.comment].filter(
			(c): c is string => c != null && c !== ''
		);
		return comments.map((c) => `${c.replace(/^/gm, '#')}\n`).join('');
	}
	return doc.toString({ lineWidth: 0 });
}
