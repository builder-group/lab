import type { TQueryFilter } from '@/environment';
import {
	baseName,
	joinPath,
	parsePageFile,
	renderTemplate,
	serializePageFile,
	TEMPLATE_FOLDER,
	withProperty,
	type WorkspaceCx
} from '../workspace';
import { localDate, type TDatabaseSchema } from './database';
import { withKeyRenamed } from './schema-edit';

/**
 * Creates a row in `folder` with `properties` and returns its path. With a `default_template` in database.yaml,
 * the row starts from `Templates/<database name>/<template>.md`: its frontmatter presets properties, which the
 * given ones override, and its body becomes the row's body.
 */
export async function createRow(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema,
	title: string,
	properties: Record<string, unknown>,
	shouldOpen = false
): Promise<string> {
	let preset: Record<string, unknown> = {};
	let body = '';
	if (schema.defaultTemplate != null) {
		const templatePath = joinPath(
			TEMPLATE_FOLDER,
			baseName(folder),
			`${schema.defaultTemplate}.md`
		);
		const text = await workspace.read(templatePath).catch(() => null);
		if (text != null) {
			const template = parsePageFile(renderTemplate(text, new Date(), title));
			preset = template.properties;
			body = template.body;
		}
	}
	const content = serializePageFile({
		properties: { ...preset, ...properties },
		rawFrontmatter: null,
		body
	});
	return workspace.createPage(folder, title, content, shouldOpen);
}

/** Sets one property in a row's frontmatter; `null` removes it */
export async function setRowValue(
	workspace: WorkspaceCx,
	path: string,
	name: string,
	value: unknown
): Promise<void> {
	const file = parsePageFile(await workspace.read(path));
	await workspace.write(path, serializePageFile(withProperty(file, name, value)));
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
	for (const path of paths) {
		const text = await workspace.read(path);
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
	for (const path of paths) {
		const file = parsePageFile(await workspace.read(path));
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
