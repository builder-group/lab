import { tryOrTell } from '@/components';
import type { FileEntry } from '@/environment';
import {
	baseName,
	parentPath,
	templateFolder,
	templatePath,
	type WorkspaceCx
} from '../../workspace';

/*
 * What a database's New menu does with its templates, like Notion's: templates stay pages in the database's
 * `_templates/`, and which is the default and which repeat is `templates:` in database.yaml, by their file names.
 */

/** File names of the templates in the database's `_templates/`, for the menu next to New, which shows their titles */
export function rowTemplates(files: readonly FileEntry[], folder: string): string[] {
	const templates = templateFolder(folder);
	return files
		.filter((f) => f.kind === 'page' && parentPath(f.path) === templates)
		.map((f) => baseName(f.path))
		.sort((a, b) => a.localeCompare(b));
}

/** A new, empty template, opened to edit */
export async function newTemplate(workspace: WorkspaceCx, folder: string): Promise<void> {
	await tryOrTell("Couldn't add the template", () =>
		workspace.createPage(templateFolder(folder), '')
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
	// Read while its file is there
	const title = workspace.tree.titleOf(templatePath(folder, name));
	await tryOrTell("Couldn't delete the template", async () => {
		const step = await workspace.history.action(async () => {
			const { defaultTemplate, repeats } = await workspace.readDatabase(folder);
			await workspace.remove(templatePath(folder, name));
			if (defaultTemplate === name) {
				await workspace.editDatabase(folder, { kind: 'setDefaultTemplate', template: null });
			}
			if (repeats.some((r) => r.template === name)) {
				await workspace.editDatabase(folder, { kind: 'setRepeat', template: name, repeat: null });
				await workspace.repeats.run();
			}
		});
		workspace.history.toast(step, {
			title: `Deleted “${title}”`,
			failure: "Couldn't bring the template back"
		});
	});
}
