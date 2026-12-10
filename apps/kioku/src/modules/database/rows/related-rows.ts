import { foldText } from '@/lib';
import { baseName, type WorkspaceCx } from '../../workspace';
import { listItems, type TProperty } from '../database';
import { readLinks, type TLinkedRow } from '../properties/format';
import { readFoundRows, type TFoundRow } from '../use-database';

/**
 * The rows each text in `texts` names for its relation, by the titles tables show or their file names, several split
 * by commas, as a paste into a relation's cells gives them; `null` where a text names a row that isn't there.
 */
export async function rowsNamed(
	workspace: WorkspaceCx,
	texts: readonly { property: TProperty; text: string }[]
): Promise<(TLinkedRow[] | null)[]> {
	const read = new Map<string, Promise<Map<string, TFoundRow>>>();
	const rowsOf = (folder: string): Promise<Map<string, TFoundRow>> => {
		const rows = read.get(folder) ?? readFoundRows(workspace, folder).then(byName);
		read.set(folder, rows);
		return rows;
	};
	return Promise.all(
		texts.map(async ({ property, text }) =>
			property.databaseFolder == null
				? null
				: linkedByName(text, await rowsOf(property.databaseFolder))
		)
	);
}

// The rows by title and file name, the first of those sharing one
function byName(rows: readonly TFoundRow[]): Map<string, TFoundRow> {
	const found = new Map<string, TFoundRow>();
	for (const name of [(r: TFoundRow) => r.title, (r: TFoundRow) => baseName(r.path)]) {
		for (const row of rows) {
			const key = foldText(name(row));
			if (!found.has(key)) {
				found.set(key, row);
			}
		}
	}
	return found;
}

/** The rows `text` names, a title holding commas before its parts; `null` when a part names none */
export function linkedByName(
	text: string,
	rows: ReadonlyMap<string, TFoundRow>
): TLinkedRow[] | null {
	const parts = listItems(text);
	const linked: TLinkedRow[] = [];
	let at = 0;
	while (at < parts.length) {
		let end = parts.length;
		let row: TFoundRow | undefined;
		for (; row == null && end > at; end--) {
			row = rows.get(foldText(parts.slice(at, end).join(', ')));
		}
		if (row == null) {
			return null;
		}
		const { path, title } = row;
		if (!linked.some((l) => l.path === path)) {
			linked.push({ path, title });
		}
		at = end + 1;
	}
	return linked;
}

/** The rows to link and unlink for a relation showing `before` to show `after` */
export function relationChange(
	before: unknown,
	after: unknown
): { link: string[]; unlink: string[] } {
	const [was, is] = [before, after].map((value) => readLinks(value).flatMap((l) => l.path ?? []));
	return {
		link: (is ?? []).filter((path) => was?.includes(path) !== true),
		unlink: (was ?? []).filter((path) => is?.includes(path) !== true)
	};
}
