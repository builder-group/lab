import { parseDocument } from 'yaml';
import { pageTitle } from './page-file';

/*
 * kioku.yaml as the window reads it. `favorites:` lists pages by file path and databases by folder, in the order the
 * sidebar shows them, and `name:` names the workspace. Rust writes both, keeping the file's other keys and comments:
 * `set_favorite` adds or removes a favourite, a rename or move points them at the new place, and
 * `set_workspace_name` sets the name, see `pages::favorites`.
 */

export function readFavorites(text: string): string[] {
	const list = readSettings(text)?.['favorites'];
	return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

/** The workspace's name in kioku.yaml, `null` without one */
export function readWorkspaceName(text: string): string | null {
	const name = readSettings(text)?.['name'];
	return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
}

/** A change to kioku.yaml in words, as Changes and History show it */
export interface TSettingsChange {
	/** "Favorites changed", "Favorites reordered", "Sidebar order changed", "Workspace name" */
	label: string;
	/** Pages and databases the change adds to or removes from a list, by title */
	added?: string[];
	removed?: string[];
	/** What a value was and becomes, such as the workspace's name */
	before?: string | null;
	after?: string | null;
}

/**
 * What a change to kioku.yaml does, in words: favourites added, removed or reordered, the sidebar's order and the
 * workspace's name. Keys it doesn't know read as "Other settings changed".
 */
export function describeSettingsChange(before: string, after: string): TSettingsChange[] {
	const old = readSettings(before) ?? {};
	const next = readSettings(after) ?? {};
	const changes: TSettingsChange[] = [];
	const oldFavorites = readFavorites(before);
	const newFavorites = readFavorites(after);
	const added = newFavorites.filter((path) => !oldFavorites.includes(path));
	const removed = oldFavorites.filter((path) => !newFavorites.includes(path));
	if (added.length > 0 || removed.length > 0) {
		changes.push({
			label: 'Favorites changed',
			added: added.map((path) => pageTitle(path)),
			removed: removed.map((path) => pageTitle(path))
		});
	} else if (JSON.stringify(oldFavorites) !== JSON.stringify(newFavorites)) {
		changes.push({ label: 'Favorites reordered' });
	}
	if (JSON.stringify(old['order']) !== JSON.stringify(next['order'])) {
		changes.push({ label: 'Sidebar order changed' });
	}
	const oldName = readWorkspaceName(before);
	const newName = readWorkspaceName(after);
	if (oldName !== newName) {
		changes.push({ label: 'Workspace name', before: oldName, after: newName });
	}
	const isOtherChanged = [...new Set([...Object.keys(old), ...Object.keys(next)])]
		.filter((key) => !KNOWN_KEYS.includes(key))
		.some((key) => JSON.stringify(old[key]) !== JSON.stringify(next[key]));
	if (isOtherChanged) {
		changes.push({ label: 'Other settings changed' });
	}
	return changes;
}

const KNOWN_KEYS = ['kioku', 'favorites', 'order', 'name'];

function readSettings(text: string): Record<string, unknown> | null {
	const settings: unknown = parseDocument(text).toJS();
	return settings != null && typeof settings === 'object' && !Array.isArray(settings)
		? (settings as Record<string, unknown>)
		: null;
}
