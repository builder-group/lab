import { tryOrTell } from '@/components';
import { DATABASE_FILE, type FileEntry } from '@/environment';
import { baseName, joinPath, templateFolder, templatePath, type WorkspaceCx } from '../workspace';
import { withTemplateRemoved } from './template-settings';

/*
 * What a database's New menu does with its templates, like Notion's: templates stay pages in
 * `Templates/<database name>/`, and which is the default and which repeat is `templates:` in database.yaml.
 */

/** Names of the templates in `Templates/<database name>/`, for the menu next to New */
export function rowTemplates(files: readonly FileEntry[], folder: string): string[] {
	const prefix = `${templateFolder(folder)}/`;
	return files
		.filter((f) => !f.isDir && f.path.startsWith(prefix) && f.path.endsWith('.md'))
		.map((f) => f.path.slice(prefix.length, -3))
		.filter((name) => !name.includes('/'))
		.sort((a, b) => a.localeCompare(b));
}

/** A new, empty template, opened to edit */
export async function newTemplate(workspace: WorkspaceCx, folder: string): Promise<void> {
	await tryOrTell("Couldn't add the template", () =>
		workspace.createPage(templateFolder(folder), 'Untitled')
	);
}

/** A copy of a template next to it, opened to edit */
export async function duplicateTemplate(
	workspace: WorkspaceCx,
	folder: string,
	name: string
): Promise<void> {
	await tryOrTell("Couldn't duplicate the template", () =>
		workspace.duplicate(templatePath(folder, name))
	);
}

/**
 * Deletes a template and drops it as the default and its repeat, as one step that ⌘Z and the toast's Undo take back
 * together
 */
export async function deleteTemplate(
	workspace: WorkspaceCx,
	folder: string,
	name: string
): Promise<void> {
	const schemaPath = joinPath(folder, DATABASE_FILE);
	await tryOrTell("Couldn't delete the template", async () => {
		const step = await workspace.history.action(async () => {
			const before = await workspace.read(schemaPath);
			const after = withTemplateRemoved(before, name);
			await workspace.remove(templatePath(folder, name));
			if (after !== before) {
				await workspace.write(schemaPath, after, before);
				await workspace.repeats.run();
			}
		});
		workspace.history.toast(step, {
			title: `Deleted “${baseName(name)}”`,
			failure: "Couldn't bring the template back"
		});
	});
}
