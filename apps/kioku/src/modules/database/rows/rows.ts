import { commands, type NewRowValues, type Row, type RowPage } from '@/environment';
import { isoDay } from '@/lib';
import {
	propertyChange,
	titleInput,
	type TStandIn,
	type TTypedTitle,
	type WorkspaceCx
} from '../../workspace';
import type { TDatabaseSchema, TView } from '../database';
import { templateNamed } from '../templates/template-actions';
import { shownViews, viewRequest } from '../views/view-query';
import { relationChange } from './related-rows';

/**
 * Creates a row in `folder` and returns its path. Added in a view, at `place`, it starts with the values the view's
 * filters ask for and its group's value, the same in every layout, and a filter on a reverse side links it from the
 * row it names, such as the page showing the view (`newRowValues`). The row starts from a template in the database's
 * `_templates/`: `template` by name, or the database's default when it is `undefined`, or none when `null` or when
 * its file is gone. Rust makes it from the template, its @Today filled in for `date` and its presets set, which the
 * view's values override, with its links in the same write; see `templates::create_from_template` in src-tauri. With
 * no title it takes its template's, as Notion's does, and is untitled from an untitled template or none. It goes
 * last in a view without a sort, by the time it was made. The row and its links are one step for ⌘Z
 * (`PageMaker.createRow`).
 */
export async function createRow(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	title: TTypedTitle | null,
	place: TNewRowPlace | null,
	options: TCreateRowOptions = {}
): Promise<string> {
	const { newPageHold } = workspace;
	const { open, standIn, date = new Date() } = options;
	if (open != null) {
		// From the click on, before the properties' round trip, so the keys typed next go into the new row's title
		newPageHold.hold();
	}
	const { properties, links }: NewRowValues =
		place == null
			? { properties: {}, links: [] }
			: await newPageHold.dropOnError(newRowValues(workspace, folder, schema, place));
	options.onValues?.(properties);
	const named = options.template === undefined ? schema.defaultTemplate : options.template;
	const template =
		named == null ? null : await newPageHold.dropOnError(templateNamed(workspace, folder, named));
	const { own, reverse } = splitReverse(schema, options.values ?? {});
	const linked = Object.entries(reverse).flatMap(([property, rows]) =>
		relationChange(null, rows).link.map((target) => ({ property, target }))
	);
	const isTitledByTemplate = title == null && template?.isTitled === true;
	const row = {
		folder,
		template: template?.name ?? null,
		title: isTitledByTemplate ? null : (title ?? { text: '' }),
		at: isoDay(date),
		properties: { ...properties, ...own },
		links: [...links, ...linked],
		showing: place?.thisPath ?? null
	};
	return workspace.maker.createRow(row, open ?? false, standIn);
}

/**
 * A row of `folder` from its default template, opened in the current tab with the caret in its title, as the
 * sidebar's + on a database makes one, like Notion's. Keys typed from the click on go into its title.
 */
export async function newRowInTab(workspace: WorkspaceCx, folder: string): Promise<string> {
	workspace.newPageHold.hold();
	const schema: TDatabaseSchema = await workspace.newPageHold.dropOnError(
		commands.readDatabase(workspace.root, folder)
	);
	return createRow(workspace, folder, schema, null, null, {
		open: (path) => workspace.tabs.open(path)
	});
}

/** Where a row is added in a view */
export interface TNewRowPlace {
	view: TView;
	/** The group it is added in, such as a board's column, by the query's value, `null` for the group without one */
	group?: { property: string; value: unknown } | null;
	/** The sub-group inside `group` it is added in, such as a board's row of columns */
	subGroup?: { property: string; value: unknown } | null;
	/** The page showing the view, which `contains: $this` means */
	thisPath?: string | null;
}

/**
 * What a row added at `place` starts with: the properties the view's filters ask for, and in a group the group's
 * value, and the links other rows get to it through the reverse sides the filters name. Rust works them out from the
 * view's query, see `database::new_row`.
 */
async function newRowValues(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	place: TNewRowPlace
): Promise<NewRowValues> {
	const thisPath = place.thisPath ?? null;
	const request = viewRequest(folder, schema, { kind: 'shown', view: place.view }, thisPath);
	const [shown] = await shownViews([request]);
	const { filters = [], today } = shown?.query ?? {};
	return commands.newRowValues(workspace.root, {
		database: folder,
		filters,
		...(place.group != null ? { group: place.group } : {}),
		...(place.subGroup != null ? { subGroup: place.subGroup } : {}),
		...(thisPath != null ? { this: thisPath } : {}),
		...(today != null ? { today } : {})
	});
}

/** A row to add with its cells filled, such as a pasted one */
export interface TNewRowCells {
	/** Its title, `''` for an untitled one */
	title: string;
	/** Its values by property */
	values: Record<string, unknown>;
}

export interface TCreateRowOptions {
	/** Its own values, over those its place asks for */
	values?: Record<string, unknown>;
	/** Called with the new row's properties once they are known, before it is made, such as for a card shown at once */
	onValues?: (properties: Record<string, unknown>) => void;
	/** Opens the new row with the caret in its title, such as in its view's peek; left out, it doesn't open */
	open?: (path: string) => void;
	/** Leads to the new row as soon as its file is there, for a row shown before, see `HeldRowCx` */
	standIn?: TStandIn;
	/** A template's name, `null` for an empty page; the database's default when left out */
	template?: string | null;
	/** The day a template's `{{date}}`, its @Today, means */
	date?: Date;
}

/**
 * Sets one property in a row's frontmatter, changing only its lines; `null` or an empty text removes it. Rust refuses
 * a row whose frontmatter can't be read, and a value an agent or another app changed since the row as shown was
 * read.
 */
export async function setRowValue(
	workspace: WorkspaceCx,
	schema: TDatabaseSchema,
	row: Row,
	name: string,
	value: unknown
): Promise<void> {
	await setRowValues(workspace, schema, row, { [name]: value });
}

/**
 * Sets several properties in a row's frontmatter in one write, as `setRowValue` sets one. A reverse side's rows are
 * linked and unlinked in those rows, which hold the relation.
 */
export async function setRowValues(
	workspace: WorkspaceCx,
	schema: TDatabaseSchema,
	row: Row,
	values: Record<string, unknown>
): Promise<void> {
	const change: { set: Record<string, unknown>; remove: string[] } = { set: {}, remove: [] };
	const { own, reverse } = splitReverse(schema, values);
	for (const [name, value] of Object.entries(own)) {
		const one = propertyChange(name, value);
		Object.assign(change.set, one.set);
		change.remove.push(...one.remove);
	}
	const writes: Promise<unknown>[] = [];
	if (Object.keys(own).length > 0) {
		writes.push(workspace.content.setProperties(row.path, change, row.properties));
	}
	for (const [name, value] of Object.entries(reverse)) {
		const links = relationChange(row.properties[name], value);
		writes.push(workspace.content.relate(schema.folder, [row.path], name, links));
	}
	await Promise.all(writes);
}

// `values` by whether the row holds them, or those another database's relation shows on it
function splitReverse(
	schema: TDatabaseSchema,
	values: Record<string, unknown>
): { own: Record<string, unknown>; reverse: Record<string, unknown> } {
	const isReverse = ([name]: [string, unknown]): boolean =>
		schema.reverse.some((property) => property.name === name);
	const entries = Object.entries(values);
	return {
		own: Object.fromEntries(entries.filter((entry) => !isReverse(entry))),
		reverse: Object.fromEntries(entries.filter(isReverse))
	};
}

/**
 * Renames a row's page, whose new title shows at once. A row just added is renamed once its file is there.
 */
export async function renameRow(
	workspace: WorkspaceCx,
	row: Row,
	title: TTypedTitle
): Promise<void> {
	const { pages, paths } = workspace;
	workspace.showTitle(row.path, title);
	const path = await paths.pathAfterMoves(row.path);
	workspace.showTitle(path, title);
	let renamed = path;
	try {
		renamed = await pages.rename(path, titleInput(title));
	} finally {
		// A page that moved keeps the title at its old path until the rows read show its new one
		if (renamed === path) {
			workspace.showTitle(path, null);
		}
	}
}

/**
 * Whether a view's filters hide every row of a database that has some, so it offers Edit filters and New in their
 * place, as Notion's does; a search that finds nothing says so instead
 */
export function isFilteredOut(page: RowPage, search: string): boolean {
	return page.matching === 0 && page.total > 0 && search.trim() === '';
}

/** A group's name, as its header and its "New page" say it: `No Status` for the one without a value */
export function groupLabel(value: unknown, name: string): string {
	if (value == null || value === '') {
		return `No ${name}`;
	}
	if (typeof value === 'boolean') {
		return value ? 'Checked' : 'Unchecked';
	}
	return String(value);
}
