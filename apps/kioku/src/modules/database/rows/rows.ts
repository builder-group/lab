import { commands, type Row } from '@/environment';
import { isoDay } from '@/lib';
import { propertyChange, type WorkspaceCx } from '../../workspace';
import type { TDatabaseSchema, TView } from '../database';
import { templateNamed } from '../templates/template-actions';
import { shownViews, viewRequest } from '../views/view-query';

/**
 * Creates a row in `folder` and returns its path. Added in a view, at `place`, it starts with the values the view's
 * filters ask for and its group's value, the same in every layout (`newRowValues`). The row starts from a template
 * in `Templates/<database name>/`: `template` by name, or the database's default when it is `undefined`, or none
 * when `null` or when its file is gone. Rust makes it from the template, its variables filled in for `date` and the
 * row's title and its presets set, which the view's values override; see `templates::create_from_template` in
 * src-tauri. A `null` title lets the template name the row, as a repeat's or an @Today template's day, else
 * "Untitled". A repeating template's row is the page of the first period from `date`'s on that has none, such as
 * tomorrow's once today's is there.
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
		// A row its template names, such as by its day, opens without the caret in its title, as ⌘J's day does.
		workspace.newPageHold.hold();
	}
	const properties =
		place == null
			? {}
			: await workspace.newPageHold.dropOnError(newRowValues(workspace, folder, schema, place));
	options.onValues?.(properties);
	const template = options.template === undefined ? schema.defaultTemplate : options.template;
	if (template != null && (await templateNamed(workspace, folder, template)) != null) {
		const args = {
			database: folder,
			template,
			title: title ?? undefined,
			properties,
			at: isoDay(date),
			// New always makes a page: a repeating template's for the first period from `date`'s on without one, so
			// once today's is there it prepares tomorrow's
			firstFree: true
		};
		return workspace.maker.createFromTemplate(args, open ?? false);
	}
	const content = await workspace.newPageHold.dropOnError(
		commands.withProperties('', { set: properties, remove: [] })
	);
	return workspace.maker.createPage(folder, title ?? '', content, open ?? false);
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
	/** The page showing the view, which `contains: $this` means */
	thisPath?: string | null;
}

/**
 * The properties a row added at `place` starts with: what the view's filters ask for, and in a group the group's
 * value. Rust works them out from the view's query, see `database::new_row`.
 */
export async function newRowValues(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	place: TNewRowPlace
): Promise<Record<string, unknown>> {
	const thisPath = place.thisPath ?? null;
	const request = viewRequest(folder, schema, { kind: 'shown', view: place.view }, thisPath);
	const [shown] = await shownViews([request]);
	const { filters = [], today } = shown?.query ?? {};
	const { properties } = await commands.newRowValues(workspace.root, {
		database: folder,
		filters,
		...(place.group != null ? { group: place.group } : {}),
		...(thisPath != null ? { this: thisPath } : {}),
		...(today != null ? { today } : {})
	});
	return properties;
}

export interface TCreateRowOptions {
	/** Called with the new row's properties once they are known, before it is made, such as for a card shown at once */
	onValues?: (properties: Record<string, unknown>) => void;
	/** Opens the new row with the caret in its title, such as in its view's peek; left out, it doesn't open */
	open?: (path: string) => void;
	/** A template's name, `null` for an empty page; the database's default when left out */
	template?: string | null;
	/** The day `{{date}}` and the other variables mean */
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
	await workspace.content.setProperties(row.path, propertyChange(name, value), row.properties);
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
