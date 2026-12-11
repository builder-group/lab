import { editor, expect, openPage, openPalette, shownPane, sidebar, tableRow, test } from '../test';

/*
 * A workspace a newer Kioku saved, whose files are in a version of the format this one doesn't know: it opens to read,
 * and nothing in it can be changed. See docs/decisions/format-versions.md.
 */

test.describe('a newer workspace', () => {
	test('should show everything and change nothing, saying why', async ({ page, workspace }) => {
		await workspace.write('kioku.yaml', 'format: 2\n');
		workspace.commit();
		const before = await workspace.read('garden-plan.md');
		await workspace.open(page);
		const bar = page.getByRole('status').filter({ hasText: 'A newer Kioku saved this workspace' });
		await expect(bar).toBeVisible();

		// A page shows, and takes no typing in its text or its title
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden plan' });
		await row.click();
		await expect(editor(page)).toHaveAttribute('contenteditable', 'false');
		await expect(
			shownPane(page).getByRole('heading', { name: 'Garden plan', level: 1 })
		).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveCount(0);

		// Its menu keeps what reads, and the sidebar offers no new page
		await row.click({ button: 'right' });
		await expect(page.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
		await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeHidden();
		await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(sidebar(page).getByRole('button', { name: 'New page' })).toHaveCount(0);
		const palette = await openPalette(page, 'New page');
		await expect(palette.getByRole('option', { name: /^New page/ })).toHaveCount(0);
		await page.keyboard.press('Escape');

		// A database shows its rows, without New, and a click on a title opens the row rather than editing it
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(tableRow(page, 'Piranesi')).toBeVisible();
		await expect(shownPane(page).getByRole('button', { name: /^New/ })).toHaveCount(0);

		// An agent gets the tools that read
		const agent = workspace.agent();
		expect(await agent.call('get_guide', {})).toContain('A newer Kioku saved this workspace');
		await expect(agent.edit('garden-plan.md', 'Mine\n', 'Try')).rejects.toThrow();

		expect(await workspace.read('garden-plan.md')).toBe(before);
		expect(workspace.versions()).toHaveLength(2);

		// Back in a version Kioku knows, as once it is updated, it edits again
		await workspace.write('kioku.yaml', 'format: 1\n');
		await expect(bar).toBeHidden();
		await row.click();
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
	});
});

test.describe('a block of a newer Kioku', () => {
	test('should show as its source, saying why, and stay as it is while the rest edits', async ({
		page,
		workspace
	}) => {
		const block = '```kioku.view@2\ndatabase: reading-list\n```\n';
		await workspace.write('newer.md', `# Newer\n\n${block}\nAfter\n`);
		await openPage(page, workspace, 'Newer');
		const source = editor(page).locator('[data-note="This block needs a newer Kioku"]');
		await expect(source).toHaveText(/database: reading-list/);

		await editor(page).getByText('After').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' that');

		await expect.poll(() => workspace.read('newer.md')).toContain(`${block}\nAfter that`);
	});
});
