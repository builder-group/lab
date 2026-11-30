import { parseDocument } from 'yaml';

/*
 * kioku.yaml as the window reads it. `favorites:` lists pages by file path and databases by folder, in the order the
 * sidebar shows them, and `name:` names the workspace. Rust writes both, keeping the file's other keys and comments:
 * `set_favorite` adds or removes a favourite, a rename or move points them at the new place, and
 * `set_workspace_name` sets the name, see `pages::favorites`.
 */

export function readFavorites(text: string): string[] {
	const list = readSettings(text)?.favorites;
	return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

/** The workspace's name in kioku.yaml, `null` without one */
export function readWorkspaceName(text: string): string | null {
	const name = readSettings(text)?.name;
	return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
}

function readSettings(text: string): { favorites?: unknown; name?: unknown } | null {
	const settings: unknown = parseDocument(text).toJS();
	return settings != null && typeof settings === 'object'
		? (settings as { favorites?: unknown; name?: unknown })
		: null;
}
