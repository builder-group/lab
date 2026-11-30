import { isoDay } from '@/components';
import type { PropertyChanges, Row } from '@/environment';
import { templatePath, type WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';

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
		workspace.holdTyping();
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
	const content = await workspace.withProperties('', { set: properties, remove: [] });
	return workspace.createPage(folder, title ?? 'Untitled', content, open ?? false);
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

/** The change that gives property `name` the value a cell or a page's property field picked */
export function propertyChange(
	name: string,
	value: unknown
): { set: Record<string, unknown>; remove: string[] } {
	return value == null || value === ''
		? { set: {}, remove: [name] }
		: { set: { [name]: value }, remove: [] };
}

/**
 * A page's properties as `changes` leave them, for showing a change before Rust writes it: a renamed property and one
 * left with no value keep their place, a new one goes last
 */
export function changedProperties(
	properties: Record<string, unknown>,
	changes: PropertyChanges
): Record<string, unknown> {
	const renames = new Map((changes.rename ?? []).map((r) => [r.from, r.to]));
	const removed = new Set(changes.remove ?? []);
	const set = changes.set ?? {};
	const next = new Map<string, unknown>(
		Object.entries(properties)
			.filter(([name]) => !removed.has(name))
			.map(([name, value]) => [renames.get(name) ?? name, value])
	);
	for (const name of changes.empty ?? []) {
		next.set(name, null);
	}
	for (const [name, value] of Object.entries(set)) {
		next.set(name, value);
	}
	// A `null` in `set` removes the property, as Rust does
	return Object.fromEntries([...next].filter(([name, value]) => value != null || !(name in set)));
}
