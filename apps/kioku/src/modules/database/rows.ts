import { CommandError } from '@/environment';
import { baseName, instantiateTemplate, templatePath, type WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';

/**
 * Creates a row in `folder` with `properties` and returns its path. The row starts from a template in
 * `Templates/<database name>/`: `template` by name, or the `default_template` in database.yaml when it is
 * `undefined`, or none when `null`. The template's frontmatter presets properties, which the given ones override,
 * its body becomes the row's body, and its variables fill in from `date` and the title.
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
	let preset: Record<string, unknown> = {};
	let body = '';
	if (template != null) {
		const text = await workspace.read(templatePath(folder, template)).catch(() => null);
		if (text != null) {
			({ properties: preset, body } = instantiateTemplate(text, date, title));
		}
	}
	const content = await workspace.withProperties(body, {
		set: { ...preset, ...properties },
		remove: []
	});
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
 * a row whose frontmatter can't be read or that changed outside Kioku, and a value an agent changed since.
 */
export async function setRowValue(
	workspace: WorkspaceCx,
	path: string,
	name: string,
	value: unknown
): Promise<void> {
	await workspace.setProperties(path, propertyChange(name, value));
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
