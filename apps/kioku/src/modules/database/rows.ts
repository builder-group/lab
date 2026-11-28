import type { TFileEntry, TQueryFilter } from '@/environment';
import {
	baseName,
	instantiateTemplate,
	parsePageFile,
	serializePageFile,
	templateFolder,
	templatePath,
	UnreadableFrontmatterError,
	withProperty,
	type WorkspaceCx
} from '../workspace';
import { localDate, type TDatabaseSchema } from './database';
import { withKeyRenamed } from './schema-edit';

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
	const content = serializePageFile({
		properties: { ...preset, ...properties },
		rawFrontmatter: null,
		isUnreadable: false,
		body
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

/** Names of the templates in `Templates/<database name>/`, for the menu next to New */
export function rowTemplates(files: readonly TFileEntry[], folder: string): string[] {
	const prefix = `${templateFolder(folder)}/`;
	return files
		.filter((f) => !f.isDir && f.path.startsWith(prefix) && f.path.endsWith('.md'))
		.map((f) => f.path.slice(prefix.length, -3))
		.filter((name) => !name.includes('/'))
		.sort((a, b) => a.localeCompare(b));
}

/**
 * Sets one property in a row's frontmatter; `null` removes it. Refuses a row whose frontmatter can't be read
 * or that changed outside Kioku, since the write would drop or overwrite what is there.
 */
export async function setRowValue(
	workspace: WorkspaceCx,
	path: string,
	name: string,
	value: unknown
): Promise<void> {
	refuseOutsideChanges(workspace, [path]);
	const file = parsePageFile(await workspace.read(path));
	if (file.isUnreadable) {
		throw new UnreadableFrontmatterError(baseName(path));
	}
	await workspace.write(path, serializePageFile(withProperty(file, name, value)));
}

/** Throws when one of `paths` has an outside change waiting for review, with the message Rust gives */
export function refuseOutsideChanges(workspace: WorkspaceCx, paths: readonly string[]): void {
	const wanted = new Set(paths);
	const pending = workspace.versions.$outside.get().find((change) => wanted.has(change.path));
	if (pending != null) {
		throw new Error(`${baseName(pending.path)} changed outside Kioku. Review the change first.`);
	}
}

/** Rows of `folder` matching `filter`, all of them, for edits across a database */
async function matchingRows(
	workspace: WorkspaceCx,
	folder: string,
	filter: TQueryFilter
): Promise<string[]> {
	const page = await workspace.queryRows({
		folder,
		filters: [filter],
		sorts: [],
		groupBy: null,
		limit: 1_000_000,
		this: null,
		today: localDate(new Date())
	});
	return page.rows.map((row) => row.path);
}

/** Moves every row's value from the old property name to the new one, changing only that frontmatter line */
export async function renameKeyInRows(
	workspace: WorkspaceCx,
	folder: string,
	from: string,
	to: string
): Promise<void> {
	const paths = await matchingRows(workspace, folder, {
		property: from,
		op: 'is_not_empty',
		value: null
	});
	// Every row is checked before any is written, so a refused row doesn't leave the rename half done
	refuseOutsideChanges(workspace, paths);
	const texts = await Promise.all(paths.map((path) => workspace.read(path)));
	for (const [i, path] of paths.entries()) {
		const text = texts[i] ?? '';
		const next = withKeyRenamed(text, from, to);
		if (next !== text) {
			await workspace.write(path, next);
		}
	}
}

/** Renames an option in every row that has it, also inside multi-select lists */
export async function renameOptionInRows(
	workspace: WorkspaceCx,
	folder: string,
	property: string,
	from: string,
	to: string | null
): Promise<void> {
	const paths = await matchingRows(workspace, folder, { property, op: 'is', value: from });
	refuseOutsideChanges(workspace, paths);
	const files = await Promise.all(
		paths.map(async (path) => [path, parsePageFile(await workspace.read(path))] as const)
	);
	const unreadable = files.find(([, file]) => file.isUnreadable);
	if (unreadable != null) {
		throw new UnreadableFrontmatterError(baseName(unreadable[0]));
	}
	for (const [path, file] of files) {
		const value = file.properties[property];
		const next = Array.isArray(value)
			? value.flatMap((item: unknown) => (item === from ? (to == null ? [] : [to]) : [item]))
			: value === from
				? to
				: value;
		await workspace.write(
			path,
			serializePageFile(
				withProperty(file, property, Array.isArray(next) && !next.length ? null : next)
			)
		);
	}
}
