import { isoDay } from '@/components';
import { CommandError, type Row } from '@/environment';
import { baseName, templatePath, type WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';

/**
 * Creates a row in `folder` with `properties` and returns its path. The row starts from a template in
 * `Templates/<database name>/`: `template` by name, or the database's default when it is `undefined`, or none when
 * `null` or when its file is gone. Rust makes it from the template, its variables filled in for `date` and the
 * row's title and its presets set, which the given properties override; see `templates::create_from_template` in
 * src-tauri.
 */
export async function createRow(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	title: string,
	properties: Record<string, unknown>,
	options: TCreateRowOptions = {}
): Promise<string> {
	const { shouldOpen = false, date = new Date() } = options;
	const template = options.template === undefined ? schema.defaultTemplate : options.template;
	if (template != null && workspace.exists(templatePath(folder, template))) {
		const args = { database: folder, template, title, properties, at: isoDay(date) };
		return workspace.createFromTemplate(args, shouldOpen);
	}
	const content = await workspace.withProperties('', { set: properties, remove: [] });
	return workspace.createPage(folder, title, content, shouldOpen);
}

export interface TCreateRowOptions {
	shouldOpen?: boolean;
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
 * Throws when one of `paths` has an outside change waiting for review, before any of them is written, as Rust's
 * `outsideChanged` refusal of one write would
 */
export function refuseOutsideChanges(workspace: WorkspaceCx, paths: readonly string[]): void {
	const wanted = new Set(paths);
	const pending = workspace.versions.$outside.get().find((change) => wanted.has(change.path));
	if (pending != null) {
		throw new CommandError({
			kind: 'outsideChanged',
			message: `${baseName(pending.path)} changed outside Kioku. Review the change first.`
		});
	}
}
