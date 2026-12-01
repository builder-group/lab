import type { Row } from '@/environment';
import { isoDay } from '@/lib';
import {
	isTodayTemplate,
	propertyChange,
	templatePath,
	titleOf,
	type WorkspaceCx
} from '../../workspace';
import type { TDatabaseSchema, TProperty } from '../database';

/**
 * Creates a row in `folder` with `properties` and returns its path. The row starts from a template in
 * `Templates/<database name>/`: `template` by name, or the database's default when it is `undefined`, or none when
 * `null` or when its file is gone. Rust makes it from the template, its variables filled in for `date` and the
 * row's title and its presets set, which the given properties override; see `templates::create_from_template` in
 * src-tauri. A `null` title lets the template name the row, as a repeat's or an @Today template's day, else
 * "Untitled".
 */
export async function createRow(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	title: string | null,
	properties: Record<string, unknown>,
	options: TCreateRowOptions = {}
): Promise<string> {
	const { open, date = new Date() } = options;
	if (open != null) {
		// From the click on, before the properties' round trip, so the keys typed next go into the new row's title
		workspace.newPageHold.hold();
	}
	const template = options.template === undefined ? schema.defaultTemplate : options.template;
	if (template != null && workspace.exists(templatePath(folder, template))) {
		const args = {
			database: folder,
			template,
			title: title ?? undefined,
			properties,
			at: isoDay(date)
		};
		return workspace.createFromTemplate(args, open ?? false);
	}
	const content = await workspace.newPageHold.dropOnError(
		workspace.withProperties('', { set: properties, remove: [] })
	);
	return workspace.createPage(folder, title ?? '', content, open ?? false);
}

/**
 * A row of `folder` from its default template, opened in the current tab with the caret in its title, as the
 * sidebar's + on a database makes one, like Notion's. Keys typed from the click on go into its title.
 */
export async function newRowInTab(workspace: WorkspaceCx, folder: string): Promise<string> {
	workspace.newPageHold.hold();
	const schema: TDatabaseSchema = await workspace.newPageHold.dropOnError(
		workspace.readDatabase(folder)
	);
	const template = schema.defaultTemplate;
	// A template titled @Today names its page by the day, as New does
	const title =
		template != null && isTodayTemplate(titleOf(templatePath(folder, template))) ? null : '';
	return createRow(
		workspace,
		folder,
		schema,
		title,
		{},
		{
			open: (path) => workspace.tabs.open(path)
		}
	);
}

export interface TCreateRowOptions {
	/** Opens the new row with the caret in its title, such as in its view's peek; left out, it doesn't open */
	open?: (path: string) => void;
	/** A template's name, `null` for an empty page; the database's default when left out */
	template?: string | null;
	/** The day `{{date}}` and the other variables mean */
	date?: Date;
}

/**
 * Sets one property in a row's frontmatter, changing only its lines; `null` or an empty text removes it. Rust refuses
 * a row whose frontmatter can't be read or that changed outside Kioku, and a value an agent changed since the row as
 * shown was read.
 */
export async function setRowValue(
	workspace: WorkspaceCx,
	row: Row,
	name: string,
	value: unknown
): Promise<void> {
	await workspace.setProperties(row.path, propertyChange(name, value), row.properties);
}

/**
 * The value a new page in the group of `value` gets, as a board's column's New and a grouped table's "New page"
 * give it: `null` in the group without a value, a list for multi-select and relation
 */
export function groupValue(property: TProperty, value: unknown): unknown {
	if (value == null || value === '') {
		return null;
	}
	if (property.type === 'checkbox') {
		return value === true || value === 1;
	}
	return property.type === 'multi_select' || property.type === 'relation' ? [value] : value;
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
