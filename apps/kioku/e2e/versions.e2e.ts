import type { Page } from '@playwright/test';
import { changesList, editor, expect, showChanges, sidebar, test } from './test';

/** Types at the end of a page's first paragraph, and waits until it is on disk */
async function typeOn(page: Page, title: string, first: string, text: string): Promise<void> {
	await sidebar(page).getByRole('button', { name: title, exact: true }).click();
	await editor(page).getByText(first).click();
	await page.keyboard.press('End');
	await page.keyboard.type(text);
}

/** Shortens the idle break, which the development build reads when it checks for a break, as on focus */
async function setIdle(page: Page, idleMs: number): Promise<void> {
	await page.evaluate((ms) => {
		(window as { kiokuVersionTimers?: { idleMs: number } }).kiokuVersionTimers = { idleMs: ms };
		window.dispatchEvent(new Event('focus'));
	}, idleMs);
}

test.describe('versions', () => {
	test('should make one version of edits on two pages after a pause', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await typeOn(page, 'Welcome', 'one jar of marmalade.', ' And honey.');
		await expect.poll(() => workspace.read('Welcome.md')).toContain('And honey.');
		// Nothing counts down: the edits wait in Changes, which says nothing about when
		const changes = await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await expect(changes.getByText(/min idle/)).toHaveCount(0);
		expect(workspace.versions()).toEqual(['Create workspace']);

		await setIdle(page, 500);
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan and Welcome', 'Create workspace']);
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
	});

	test('should list every change with who made it, above the versions', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');
		await workspace.agent().edit('Welcome.md', 'No marmalade left.\n', 'You ate it');
		await workspace.write('Compost.md', 'Turn it weekly.\n');

		await showChanges(page);
		const row = (title: string) =>
			changesList(page)
				.getByRole('treeitem')
				.filter({ has: page.getByRole('button', { name: title, exact: true }) });
		await expect(row('Welcome').getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await expect(row('Compost').getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(row('Compost').getByLabel('Added')).toBeVisible();
		await expect(row('Garden plan').getByLabel('Modified')).toBeVisible();
		await expect(row('Garden plan').getByRole('img')).toHaveCount(0);
		await expect(changesList(page).getByRole('textbox', { name: 'Version name' })).toBeVisible();
		// No captions: the sections say what they hold by their names
		await expect(sidebar(page).getByText(/until you keep|saved on disk/)).toHaveCount(0);

		const versions = sidebar(page).getByRole('region', { name: 'Versions', exact: true });
		await expect(
			versions.getByRole('list', { name: 'Version graph' }).getByRole('button', {
				name: /Create workspace/
			})
		).toBeVisible();
	});

	test("should version your edits, then an agent's as its own", async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');
		await workspace
			.agent()
			.edit('Welcome.md', 'No marmalade left.\n', 'You ate it', 'Finish the marmalade');
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Finish the marmalade', 'Edited Garden plan', 'Create workspace']);
		expect(workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		expect(workspace.log(1)).not.toContain('Kioku-Agent');
		// The graph credits each to who made it
		const graph = sidebar(page).getByRole('list', { name: 'Version graph' });
		const agentVersion = graph.getByRole('button', { name: /Finish the marmalade/ });
		await expect(agentVersion).toContainText('Claude Code');
		// Its dot on the line is the agent's avatar
		await expect(agentVersion.locator('.agent-avatar')).toHaveText('CC');
	});

	test('should make a named version with ⌘S', async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		const changes = await showChanges(page);
		const name = changes.getByRole('textbox', { name: 'Version name' });
		await expect(name).toHaveAttribute('placeholder', 'Edited Garden plan');
		await name.fill('Before restructuring');
		await page.keyboard.press('Meta+s');

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Before restructuring', 'Create workspace']);
		await expect(name).toBeHidden();
	});

	test('should make no version on its own when only saving by hand', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const changes = await showChanges(page);
		await changes.getByRole('button', { name: 'More actions' }).click();
		await page.getByRole('menuitem', { name: 'Version settings…' }).click();
		const settings = page.getByRole('dialog', { name: 'Version settings' });
		await settings.getByRole('combobox', { name: 'Make versions' }).click();
		await page.getByRole('option', { name: 'Only when I save' }).click();
		await expect(settings.getByRole('combobox', { name: 'After a break of' })).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(settings).toBeHidden();
		await changes.getByRole('button', { name: 'Back to pages' }).click();
		await setIdle(page, 300);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');

		await page.waitForTimeout(3000);
		expect(workspace.versions()).toEqual(['Create workspace']);
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeVisible();
	});

	test('should leave outside changes waiting for review out of a version', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await workspace.write('Welcome.md', 'Rewritten by another app.\n');
		await expect(sidebar(page).getByRole('button', { name: '1 to review' })).toBeVisible();

		await setIdle(page, 500);
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		expect(await workspace.read('Welcome.md')).toBe('Rewritten by another app.\n');
		await expect(sidebar(page).getByRole('button', { name: '1 to review' })).toBeVisible();
	});

	test('should make a version when the workspace closes', async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await sidebar(page)
			.getByRole('button', { name: /kioku-e2e-/ })
			.click();
		await page.getByRole('menuitem', { name: 'Close workspace' }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		expect(await workspace.read('Garden plan.md')).toContain('Beans by the shed.');
	});
});
