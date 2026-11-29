import { parseDocument } from 'yaml';

/*
 * The `favorites:` list in kioku.yaml: pages by file path and databases by folder, in the order the sidebar
 * shows them. Rust writes it, keeping the file's other keys and comments: `set_favorite` adds or removes one, and
 * a rename or move points them at the new place, see `pages::favorites`.
 */

export function readFavorites(text: string): string[] {
	const favorites = parseDocument(text).toJS() as { favorites?: unknown } | null;
	const list = favorites?.favorites;
	return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}
