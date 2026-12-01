import { isMap, parseDocument, type YAMLMap } from 'yaml';

/**
 * The settings of a fence block configured by YAML, such as a bookmark's: its top-level keys with text or number
 * values. YAML that doesn't read as a map gives none, so the block shows its empty state rather than failing.
 */
export function readSettings(source: string): Record<string, string | number> {
	const document = parseDocument(source);
	if (document.errors.length > 0 || !isMap(document.contents)) {
		return {};
	}
	const read: Record<string, string | number> = {};
	for (const [key, value] of Object.entries(document.toJS() as Record<string, unknown>)) {
		if (typeof value === 'string' || typeof value === 'number') {
			read[key] = value;
		}
	}
	return read;
}

/**
 * `source` with `change` written into it: a key with a value set, one with `undefined` or `''` removed, and the
 * rest, comments and keys Kioku doesn't know included, kept as written. New keys go in `order`, after those before
 * them, so a fence reads the same way whoever wrote it.
 */
export function writeSettings(
	source: string,
	change: Record<string, string | number | null | undefined>,
	order: readonly string[] = []
): string {
	const document = parseDocument(source.trim() === '' ? '{}' : source);
	if (document.errors.length > 0 || !isMap(document.contents)) {
		return writeSettings('', change, order);
	}
	const map = document.contents as YAMLMap;
	const rank = (key: unknown): number => {
		const at = order.indexOf(String(key));
		return at < 0 ? order.length : at;
	};
	for (const [key, value] of Object.entries(change)) {
		if (value == null || value === '') {
			map.delete(key);
		} else if (map.has(key)) {
			map.set(key, value);
		} else {
			// After the last key that comes before it, else first
			let before = -1;
			map.items.forEach((item, index) => {
				if (rank(item.key) < rank(key)) {
					before = index;
				}
			});
			map.items.splice(before + 1, 0, document.createPair(key, value));
		}
	}
	map.flow = false;
	return document.toString({ lineWidth: 0 });
}
