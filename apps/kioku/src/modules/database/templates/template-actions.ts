import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { tryOrTell } from '@/components';
import { commands, type Template } from '@/environment';
import { templateFolder, useWorkspace, type WorkspaceCx } from '../../workspace';
import { databaseStore } from '../DatabaseStore';

/*
 * What a database's New menu does with its templates, like Notion's: templates stay pages in the database's
 * `_templates/`, and which is the default and which repeat is `templates:` in database.yaml, by their names.
 */

/**
 * The database's templates as Rust lists them, with their names, paths and titles (`database_templates`), read again
 * when the workspace's files or titles change
 */
export function useTemplates(folder: string): Template[] {
	const workspace = useWorkspace();
	const files = useFeatureState(workspace.tree.$files);
	const titles = useFeatureState(workspace.tree.$fileTitles);
	const [read, setRead] = React.useState<{ folder: string; templates: Template[] } | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		commands.databaseTemplates(workspace.root, folder).then(
			(templates) => isCurrent && setRead({ folder, templates }),
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [workspace, folder, files, titles]);
	return read?.folder === folder ? read.templates : NO_TEMPLATES;
}

const NO_TEMPLATES: Template[] = [];

/** The database's template called `name`, `null` when it has none, as New finds the one it starts from */
export async function templateNamed(
	workspace: WorkspaceCx,
	folder: string,
	name: string
): Promise<Template | null> {
	const templates = await commands.databaseTemplates(workspace.root, folder);
	return templates.find((template) => template.name === name) ?? null;
}

/** Opens a template to edit in a center peek, as Notion does */
export function editTemplate(workspace: WorkspaceCx, path: string): void {
	workspace.peek({ path, rows: [path], mode: 'center_peek' });
}

/** A new, empty template, opened to edit */
export async function newTemplate(workspace: WorkspaceCx, folder: string): Promise<void> {
	await tryOrTell("Couldn't add the template", () =>
		workspace.maker.createPage(templateFolder(folder), '', '', (path) =>
			editTemplate(workspace, path)
		)
	);
}

/** A copy of a template next to it, opened to edit */
export async function duplicateTemplate(workspace: WorkspaceCx, template: Template): Promise<void> {
	await tryOrTell("Couldn't duplicate the template", async () =>
		editTemplate(workspace, await workspace.pages.duplicate(template.path, false))
	);
}

/**
 * Deletes a template and drops it as the default and its repeat, as one step that ⌘Z and the toast's Undo take back
 * together
 */
export async function deleteTemplate(
	workspace: WorkspaceCx,
	folder: string,
	template: Template
): Promise<void> {
	const { name, title } = template;
	await tryOrTell("Couldn't delete the template", async () => {
		const step = await workspace.history.action(async () => {
			const { defaultTemplate, repeats } = await databaseStore(workspace).current(folder);
			await workspace.pages.remove(template.path);
			if (defaultTemplate === name) {
				await workspace.databases.edit(folder, { kind: 'setDefaultTemplate', template: null });
			}
			if (repeats.some((r) => r.template === name)) {
				await workspace.databases.edit(folder, { kind: 'setRepeat', template: name, repeat: null });
				await workspace.repeats.run();
			}
		});
		workspace.history.toast(step, {
			title: `Deleted “${title}”`,
			failure: "Couldn't bring the template back"
		});
	});
}
