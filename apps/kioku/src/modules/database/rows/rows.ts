import { tellError } from '@/components';
import { commands, type NewRowValues, type Row, type RowGroup, type RowPage } from '@/environment';
import { isoDay } from '@/lib';
import { propertyChange, type WorkspaceCx } from '../../workspace';
import type { TDatabaseSchema, TView } from '../database';
import type { TViews } from '../properties/PropertyMenu';
import { templateNamed } from '../templates/template-actions';
import { shownViews, viewRequest } from '../views/view-query';
import { groupKey } from './GroupHeader';
import { orderAfterDrop, type TRowRun } from './row-order';
import { groupSpans } from './row-window';

/**
 * Creates a row in `folder` and returns its path. Added in a view, at `place`, it starts with the values the view's
 * filters ask for and its group's value, the same in every layout, and a filter on a reverse side links it from the
 * row it names, such as the page showing the view (`newRowValues`). The row starts from a template in the database's
 * `_templates/`: `template` by name, or the database's default when it is `undefined`, or none when `null` or when
 * its file is gone. Rust makes it from the template, its @Today filled in for `date` and its
 * presets set, which the view's values override, with its links in the same write; see
 * `templates::create_from_template` in src-tauri. A `null` title lets the template name the row, as a repeat's or an
 * @Today template's day, else "Untitled". The row and its links are one step for ⌘Z
 * (`PageMaker.createRow`).
 */
export async function createRow(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	title: string | null,
	place: TNewRowPlace | null,
	options: TCreateRowOptions = {}
): Promise<string> {
	const { open, date = new Date() } = options;
	if (open != null && title !== null) {
		// From the click on, before the properties' round trip, so the keys typed next go into the new row's title.
		// A row its template names, such as by its day, opens without the caret in its title, as a page opened does.
		workspace.newPageHold.hold();
	}
	const { properties, links }: NewRowValues =
		place == null
			? { properties: {}, links: [] }
			: await workspace.newPageHold.dropOnError(newRowValues(workspace, folder, schema, place));
	options.onValues?.(properties);
	const named = options.template === undefined ? schema.defaultTemplate : options.template;
	const template =
		named != null && (await templateNamed(workspace, folder, named)) != null ? named : null;
	const row = {
		folder,
		template,
		title,
		at: isoDay(date),
		properties,
		links,
		showing: place?.thisPath ?? null
	};
	return workspace.maker.createRow(row, open ?? false);
}

/**
 * Adds a page named `title` where it was typed in a view, the same in every layout, a board's column, a table's or
 * list's group or foot and a gallery's card alike, as Notion's do: it starts with the values the view's filters ask
 * for and its group's value (`createRow`), and in a view without a sort it stays where it was typed, last among the
 * rows of its group shown, `run`, in the view's order, as a drop at the group's end would put it. Where `run` doesn't
 * reach the group's last row, the order takes it at its end. `onShown` gets its values as soon as they are known,
 * before its file is written, for a layout that shows the new row at once. Resolves to its path, `null` when it
 * couldn't be made, which is told.
 */
export async function addRowIn(
	workspace: WorkspaceCx,
	at: TAddRowAt,
	title: string
): Promise<string | null> {
	const { folder, schema, view, views, group, subGroup = null, run, thisPath = null, onShown } = at;
	const placeLast = (): void => {
		if (view.sorts.length > 0 || views == null) {
			return;
		}
		const others = { ...run, titles: run.titles.filter((t) => t !== title) };
		views.updateView((v) => {
			const placed = others.isToEnd
				? orderAfterDrop(v.order ?? [], others, [title], others.titles.length)
				: null;
			const order = placed ?? v.order?.filter((t) => t !== title).concat(title);
			return order == null ? v : { ...v, order };
		});
	};
	const place = { view, group, subGroup, thisPath };
	const onValues = (values: Record<string, unknown>): void => {
		onShown?.(values);
		placeLast();
	};
	return createRow(workspace, folder, schema, title, place, { onValues }).catch(
		(error: unknown) => {
			tellError("Couldn't add the page", error);
			return null;
		}
	);
}

/** Where `addRowIn` adds a row: the view, the group it was typed in and the rows of that group shown */
export interface TAddRowAt {
	folder: string;
	/** The database, with its properties then the reverse sides */
	schema: TDatabaseSchema;
	view: TView;
	/** The views, whose order keeps the row where it was typed; `null` where it can't change */
	views: TViews | null;
	/** The group it was typed in, by the query's value, `null` outside groups */
	group: { property: string; value: unknown } | null;
	/** The sub-group inside `group` it was typed in, by the query's value; `null` or left out outside one */
	subGroup?: { property: string; value: unknown } | null;
	/** The rows of its group, or of the view outside groups, as they show */
	run: TRowRun;
	/** The page showing the view, which `contains: $this` means */
	thisPath?: string | null;
	onShown?: (values: Record<string, unknown>) => void;
}

/**
 * The rows of `group`, or of its sub-group `sub`, among `page`'s fetched rows, in the order they show, or of the
 * whole view without a group: a grouped query sends its rows group after group, in `page.groups`' order, and each
 * group's sub-group after sub-group
 */
export function groupRun(
	page: RowPage,
	group: RowGroup | null,
	sub: RowGroup | null = null
): TRowRun {
	const end = page.offset + page.rows.length;
	const key = group == null ? null : groupKey(group.value);
	const span =
		key == null || page.groups == null
			? null
			: groupSpans(page.groups).find(
					(s) => groupKey(s.group.value) === key && (sub == null || s.sub?.value === sub.value)
				);
	if (span == null) {
		return {
			titles: page.rows.map((row) => row.title),
			isFromStart: page.offset === 0,
			isToEnd: end >= page.matching
		};
	}
	const rows = page.rows.slice(
		Math.max(0, span.start - page.offset),
		Math.max(0, span.end - page.offset)
	);
	return {
		titles: rows.map((row) => row.title),
		isFromStart: page.offset <= span.start,
		isToEnd: end >= span.end
	};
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
	const template = schema.defaultTemplate;
	// A template titled @Today names its page by the day, as New does
	const picked = template == null ? null : await templateNamed(workspace, folder, template);
	const title = picked?.isToday === true ? null : '';
	if (title === null) {
		workspace.newPageHold.letGo();
	}
	return createRow(workspace, folder, schema, title, null, {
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
export async function newRowValues(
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

export interface TCreateRowOptions {
	/** Called with the new row's properties once they are known, before it is made, such as for a card shown at once */
	onValues?: (properties: Record<string, unknown>) => void;
	/** Opens the new row with the caret in its title, such as in its view's peek; left out, it doesn't open */
	open?: (path: string) => void;
	/** A template's name, `null` for an empty page; the database's default when left out */
	template?: string | null;
	/** The day a template's `{{date:iso}}`, its @Today, means */
	date?: Date;
}

/**
 * Sets one property in a row's frontmatter, changing only its lines; `null` or an empty text removes it. Rust refuses
 * a row whose frontmatter can't be read, and a value an agent or another app changed since the row as shown was
 * read.
 */
export async function setRowValue(
	workspace: WorkspaceCx,
	row: Row,
	name: string,
	value: unknown
): Promise<void> {
	await setRowValues(workspace, row, { [name]: value });
}

/** Sets several properties in a row's frontmatter in one write, as `setRowValue` sets one */
export async function setRowValues(
	workspace: WorkspaceCx,
	row: Row,
	values: Record<string, unknown>
): Promise<void> {
	const change: { set: Record<string, unknown>; remove: string[] } = { set: {}, remove: [] };
	for (const [name, value] of Object.entries(values)) {
		const one = propertyChange(name, value);
		Object.assign(change.set, one.set);
		change.remove.push(...one.remove);
	}
	await workspace.content.setProperties(row.path, change, row.properties);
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
